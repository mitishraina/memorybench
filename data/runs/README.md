# Run outputs

Raw outputs of every MemoryBench run in this study (Supermemory + LongMemEval-S). What each run is, with models, seeds and cost: [`experiments/runs.md`](../../experiments/runs.md). Summary tables: [`results/tables/baseline.md`](../../results/tables/baseline.md).

Each run folder has:

| File | Contents |
|---|---|
| `checkpoint.json` | Per question: `question`, `groundTruth`, `questionType`, `questionDate`; `phases.answer.hypothesis` (model answer) and token counts; `phases.evaluate.label` / `explanation` (judge verdict); run settings (`answeringModel`, `judge`, `temperature`, `seed`, `judgeTemperature`) |
| `report.json` | Accuracy (overall and by question type), latency, context tokens |
| `results/<questionId>.json` | Exact Supermemory search results the answer model saw (10 per question: `chunk` or `memory`, `similarity`, `isLatest`, `isInference`, `metadata.sessionId`, dates) |

Session IDs look like `<questionId>-session-<i>`, where `i` indexes the question's `haystack_session_ids` in `longmemeval_s_cleaned.json`.

The `retrievalMetrics` (Hit@10, MRR, …) in `checkpoint.json` are **not reliable**: they come from an LLM relevance call that records all zeros when the call fails, which happened constantly under Gemini free-tier rate limits. See `notes/architecture.md`.

## Using them with the CLI

They are already where MemoryBench expects them:

```bash
bun run src/index.ts show-failures -r fail-lite
bun run src/index.ts status -r fail-alt-s1
```

`smoke` has no answers (the OpenAI key had no credit); `smoke-gemini` reran its answers. `reuse-test` was a test of `--reuse-ingest-from`.
