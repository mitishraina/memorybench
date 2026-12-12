// Phase 2: collect every failed question across the study's runs and check retrieval for each.
//
//   bun run analysis/classify_failures.ts
//
// Reads data/runs/<run>/checkpoint.json + results/, and the LongMemEval question files under
// data/benchmarks/longmemeval/datasets/questions/ (downloaded on the first MemoryBench run).
// Prints failed questions with retrieval checks, manual labels, and a type × label breakdown (writes no files).

import { existsSync, readFileSync } from "fs"

const RUNS = [
  { model: "flash-lite", subset: "original", runs: ["lite-s1", "lite-s2", "lite-s3"] },
  { model: "flash", subset: "original", runs: ["alt-s1", "alt-s2", "alt-s3"] },
  { model: "flash-lite", subset: "failed", runs: ["fail-lite", "fail-lite-s2", "fail-lite-s3"] },
  { model: "flash", subset: "failed", runs: ["fail-alt-s1", "fail-alt-s2", "fail-alt-s3"] },
]
const QUESTIONS_DIR = "data/benchmarks/longmemeval/datasets/questions"

type Turn = { role: string; content: string }
type Dataset = {
  question_id: string
  question: string
  question_type: string
  question_date: string
  answer: string | number
  answer_session_ids: string[]
  haystack_session_ids: string[]
  haystack_dates: string[]
  haystack_sessions: Turn[][]
}
type Result = {
  chunk?: string
  memory?: string
  similarity?: number
  isLatest?: boolean
  isInference?: boolean
  metadata?: { sessionId?: string }
}

const readJson = (p: string) => JSON.parse(readFileSync(p, "utf8"))
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.\s]/g, " ").replace(/\s+/g, " ").trim()
const short = (s: string, n: number) => {
  const flat = s.replace(/\s+/g, " ").trim()
  return flat.length > n ? flat.slice(0, n - 1) + "…" : flat
}
const sessionIndex = (r: Result) => Number(r.metadata?.sessionId?.split("-session-")[1] ?? -1)
const resultText = (r: Result) => (r.memory || "") + " " + (r.chunk || "")

/** The part of a model answer after its last "Answer:", or the whole thing. */
function finalAnswer(h: string): string {
  const i = h.lastIndexOf("Answer:")
  return (i >= 0 ? h.slice(i + 7) : h).trim()
}

/** Words from the gold answer worth searching for (drops numbers-only and filler). */
const STOP = new Set("the a an of in on at to and or is are was were i my me you your it this that for with".split(" "))
function answerPhrase(answer: string): string | null {
  const a = norm(String(answer))
  const words = a.split(" ").filter((w) => !STOP.has(w))
  // A bare number or one short word can't be checked by text match
  if (words.length < 2 && !/[a-z]{5,}/.test(a)) return null
  return a.length <= 60 ? a : null
}

// 1. Gather per-question outcomes across all runs
type Outcome = { run: string; model: string; seed: number; correct: boolean; answer: string; judge: string }
const byQuestion = new Map<string, { subset: string; type: string; outcomes: Outcome[]; resultFile: string }>()
for (const group of RUNS) {
  for (const run of group.runs) {
    const cpPath = `data/runs/${run}/checkpoint.json`
    if (!existsSync(cpPath)) throw new Error(`missing run ${run}`)
    const cp = readJson(cpPath)
    for (const [qid, q] of Object.entries<any>(cp.questions)) {
      const entry = byQuestion.get(qid) ?? {
        subset: group.subset,
        type: q.questionType,
        outcomes: [],
        resultFile: `data/runs/${run}/results/${qid}.json`,
      }
      entry.outcomes.push({
        run,
        model: group.model,
        seed: cp.seed,
        correct: q.phases.evaluate.score === 1,
        answer: finalAnswer(q.phases.answer.hypothesis || ""),
        judge: q.phases.evaluate.explanation || "",
      })
      byQuestion.set(qid, entry)
    }
  }
}

// 2. For each question with at least one failure: retrieval checks
const failed = [...byQuestion.entries()].filter(([, e]) => e.outcomes.some((o) => !o.correct))
const summary: any[] = []

// 3. Manual labels, from reviewing every failure by hand (taxonomy: PRD §6.3)
const LABELS: Record<string, { label: string; why: string }> = {
  "07741c44": { label: "RETRIEVAL_MISS", why: "'under my bed' line never retrieved (chunk after it was); no memory for it either" },
  "7405e8b1": { label: "RETRIEVAL_MISS", why: "HelloFresh 40% never retrieved; UberEats filled all 10 slots (crowding)" },
  "a3838d2b": { label: "RETRIEVAL_MISS", why: "9/10 results from the Run for the Cure session; 3 of 4 earlier events missing (crowding)" },
  "a2f3aa27": { label: "DATASET_ERROR", why: "user only said 'close to 1300'; model gave 1250 + nearing 1300, judge wanted a flat 1300" },
  "7024f17c": { label: "JUDGE_ERROR", why: "same answer (0.5h jog + 0h yoga) passed and failed by wording; gold's 'last week' also shaky" },
  "370a8ff4": { label: "DATASET_ERROR", why: "Jan 19 → Apr 10 is 81 days ≈ 11.6 weeks; gold says 15" },
  "gpt4_2f8be40d": { label: "DATASET_ERROR", why: "flash counts sister's wedding (session 24, not gold) → 4; flash-lite seed 1 said 3 and was failed (judge error)" },
}

for (const [qid, e] of failed) {
  const d: Dataset = readJson(`${QUESTIONS_DIR}/${qid}.json`)
  const results: Result[] = readJson(e.resultFile).results ?? []
  const gold = new Set(d.answer_session_ids)
  const goldIdx = d.haystack_session_ids.flatMap((s, i) => (gold.has(s) ? [i] : []))
  const retrievedIdx = new Set(results.map(sessionIndex))
  const goldHit = goldIdx.filter((i) => retrievedIdx.has(i))
  const phrase = answerPhrase(String(d.answer))
  const allText = norm(results.map(resultText).join(" "))
  const textCheck = phrase === null ? "manual" : allText.includes(phrase) ? "found" : "not found"

  const lite = e.outcomes.filter((o) => o.model === "flash-lite").map((o) => (o.correct ? "✓" : "✗")).join("")
  const flash = e.outcomes.filter((o) => o.model === "flash").map((o) => (o.correct ? "✓" : "✗")).join("")
  const row = {
    questionId: qid,
    type: e.type,
    subset: e.subset,
    flashLite: lite,
    flash,
    failsEverySeed: e.outcomes.every((o) => !o.correct),
    goldSessions: goldIdx.length,
    goldSessionsRetrieved: goldHit.length,
    answerTextInResults: textCheck,
  }
  summary.push({ ...row, label: LABELS[qid]?.label ?? "UNLABELED" })
}

console.log(`Questions in runs: ${byQuestion.size}, with a failure: ${failed.length}\n`)
console.table(summary)

// 4. Breakdown: question type × label
const types = [...new Set(summary.map((r) => r.type))].sort()
const labels = [...new Set(summary.map((r) => r.label))].sort()
const breakdown = labels.map((label) => {
  const row: Record<string, string | number> = { label }
  for (const t of types) row[t] = summary.filter((r) => r.type === t && r.label === label).length
  row.total = summary.filter((r) => r.label === label).length
  return row
})
console.log("\nWhy each failed:")
for (const r of summary) console.log(`  ${r.questionId}  ${r.label.padEnd(15)} ${LABELS[r.questionId]?.why ?? ""}`)
console.log("\nBreakdown (question type × label):")
console.table(breakdown)
