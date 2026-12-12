import type { Judge } from "../../types/judge"
import type { Benchmark } from "../../types/benchmark"
import type { RunCheckpoint } from "../../types/checkpoint"
import type { Provider } from "../../types/provider"
import { CheckpointManager } from "../checkpoint"
import { logger } from "../../utils/logger"
import { ConcurrentExecutor } from "../concurrent"
import { resolveConcurrency } from "../../types/concurrency"
import { calculateRetrievalMetrics } from "./retrieval-eval"
import type { ProtocolContext } from "../protocol"

export async function runEvaluatePhase(
  judge: Judge | null,
  benchmark: Benchmark,
  checkpoint: RunCheckpoint,
  checkpointManager: CheckpointManager,
  questionIds?: string[],
  provider?: Provider,
  protocol?: ProtocolContext | null
): Promise<void> {
  const questions = benchmark.getQuestions()
  const targetQuestions = questionIds
    ? questions.filter((q) => questionIds.includes(q.questionId))
    : questions

  const pendingQuestions = targetQuestions.filter((q) => {
    const status = checkpointManager.getPhaseStatus(checkpoint, q.questionId, "evaluate")
    const answerStatus = checkpointManager.getPhaseStatus(checkpoint, q.questionId, "answer")
    const hypothesis = checkpoint.questions[q.questionId]?.phases.answer.hypothesis
    // Under a protocol an empty answer is judged like any other
    return (
      status !== "completed" &&
      answerStatus === "completed" &&
      (protocol ? hypothesis !== undefined : hypothesis)
    )
  })

  if (pendingQuestions.length === 0) {
    logger.info("No questions pending evaluation")
    return
  }

  const concurrency = resolveConcurrency("evaluate", checkpoint.concurrency, provider?.concurrency)

  logger.info(
    `Evaluating ${pendingQuestions.length} questions with ${judge?.name ?? "the benchmark's own judge"} (concurrency: ${concurrency})...`
  )

  await ConcurrentExecutor.execute(
    pendingQuestions,
    concurrency,
    checkpoint.runId,
    "evaluate",
    async ({ item: question, index, total }) => {
      const hypothesis = checkpoint.questions[question.questionId].phases.answer.hypothesis!

      const startTime = Date.now()
      checkpointManager.beginPhase(checkpoint, question.questionId, "evaluate")

      try {
        if (protocol || !judge) {
          // The authors' judge and metric; its calls go into the question's trace
          const judged = await protocol!.judge(question.questionId)
          const label = judged.score === 1 ? "correct" : "incorrect"
          checkpointManager.updatePhase(checkpoint, question.questionId, "evaluate", {
            status: "completed",
            score: judged.score,
            label,
            explanation: typeof judged.label === "string" ? judged.label : "",
            completedAt: new Date().toISOString(),
            durationMs: judged.durationMs,
          })
          logger.progress(index + 1, total, `Evaluated ${question.questionId}: ${judged.score}`)
          return { questionId: question.questionId, durationMs: judged.durationMs, label }
        }

        const searchResults = checkpoint.questions[question.questionId].phases.search.results || []

        // A corrected gold answer (--gold-file) replaces the benchmark's
        const groundTruth = checkpoint.goldOverrides?.[question.questionId] ?? question.groundTruth
        const judgeQuestion =
          groundTruth === question.groundTruth ? question : { ...question, groundTruth }
        const judgeOnce = () =>
          judge.evaluate({
            question: question.question,
            questionType: question.questionType,
            groundTruth,
            hypothesis,
            providerPrompts: provider?.prompts,
            promptOverride: benchmark.buildJudgePrompt?.({ question: judgeQuestion, hypothesis }),
          })
        // --judge-votes: judge several times (one after another) and keep the majority
        const judgeMajority = async () => {
          const votes = checkpoint.judgeVotes ?? 1
          if (votes <= 1) return judgeOnce()
          const results = []
          for (let v = 0; v < votes; v++) results.push(await judgeOnce())
          const yes = results.filter((r) => r.score === 1).length
          const winner = results.find((r) => (r.score === 1) === yes * 2 > votes)!
          return { ...winner, explanation: `[votes ${yes}/${votes} correct] ${winner.explanation}` }
        }

        const [result, retrievalMetrics] = await Promise.all([
          judgeMajority(),
          calculateRetrievalMetrics(
            judge.getModel(),
            question.question,
            question.groundTruth,
            searchResults
          ),
        ])

        const durationMs = Date.now() - startTime
        checkpointManager.updatePhase(checkpoint, question.questionId, "evaluate", {
          status: "completed",
          score: result.score,
          label: result.label,
          explanation: result.explanation,
          retrievalMetrics,
          completedAt: new Date().toISOString(),
          durationMs,
        })

        const retrievalInfo = retrievalMetrics
          ? ` | Hit@${retrievalMetrics.k}=${retrievalMetrics.hitAtK}, MRR=${retrievalMetrics.mrr.toFixed(2)}`
          : ""
        logger.progress(
          index + 1,
          total,
          `Evaluated ${question.questionId}: ${result.label}${retrievalInfo} (${durationMs}ms)`
        )

        return { questionId: question.questionId, durationMs, label: result.label }
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e)
        checkpointManager.updatePhase(checkpoint, question.questionId, "evaluate", {
          status: "failed",
          error,
        })
        logger.error(`Failed to evaluate ${question.questionId}: ${error}`)
        throw new Error(
          `Evaluate failed at ${question.questionId}: ${error}. Fix the issue and resume with the same run ID.`,
          { cause: e }
        )
      }
    }
  )

  logger.success("Evaluate phase complete")
}
