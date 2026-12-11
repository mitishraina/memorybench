import type { ProviderPrompts } from "./prompts"

export interface JudgeConfig {
  apiKey: string
  model?: string
  /** Overrides the model's default temperature (where the model takes one) */
  temperature?: number
}

export interface JudgeInput {
  question: string
  /** Raw question type from benchmark (e.g., "1", "single-session-user", "user_evidence") */
  questionType: string
  groundTruth: string
  hypothesis: string
  context?: string
  /** Optional provider-specific judge prompts */
  providerPrompts?: ProviderPrompts
  /** Complete judge prompt supplied by the benchmark; used as-is when present */
  promptOverride?: string
}

export interface JudgeResult {
  score: number
  label: "correct" | "incorrect"
  explanation: string
}

export interface Judge {
  name: string
  initialize(config: JudgeConfig): Promise<void>
  evaluate(input: JudgeInput): Promise<JudgeResult>
  getPromptForQuestionType(questionType: string, providerPrompts?: ProviderPrompts): string
  getModel(): import("ai").LanguageModel
}

export type JudgeName = "openai" | "anthropic" | "google"
