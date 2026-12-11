# MemoryBench architecture notes (Phase 0)

Notes for this project (see PRD.md). Answers to the PRD's [VERIFY] items are marked ✅ (confirmed), ⚠️ (partly) or ❌ (missing).

## Pipeline
`src/orchestrator/` runs INGEST → INDEXING → SEARCH → ANSWER → EVALUATE → REPORT.
Phase runners are in `src/orchestrator/phases/*.ts`. Outputs go to `data/runs/{runId}/`.

## Where each stage happens

| Stage | File | Notes |
|---|---|---|
| Dataset load | `src/benchmarks/longmemeval/index.ts` | Downloads `longmemeval_s_cleaned.json` from HF on first run into `data/benchmarks/longmemeval/datasets/`, split into one JSON file per question ✅ |
| Ingest | `src/providers/supermemory/index.ts` `ingest()` | One Supermemory document per haystack session. `id` = sessionId, `metadata.sessionId` = sessionId, plus `date` / `sessionDate` |
| Search | `src/providers/supermemory/index.ts` `search()` | `POST /ns/{containerTag}/search`. Supports `limit`, `searchMode`, `include` |
| Answer | `src/orchestrator/phases/answer.ts` | Reads `phases.search.resultFile`, builds the prompt, calls the model, records `promptTokens` / `contextTokens` |
| Answer prompt + context formatting | `src/providers/supermemory/prompts.ts` `buildSupermemoryContext()` + `buildSupermemoryAnswerPrompt()` | ✅ **This is where interventions V1–V3 plug in.** LongMemEval has no `buildAnswerPrompt`, so the provider prompt is used |
| Judge | `src/judges/*`, prompts in `src/prompts/defaults.ts` | Default judge is gpt-4o |

## What a Supermemory search result looks like (as the formatter reads it)
```ts
{ memory?: string, chunk?: string, chunks?: {content, position}[],
  metadata?: { temporalContext?: { documentDate?, eventDate? } } }
```
Context sent to the model = "Result i: memory + Temporal Context" blocks, then a "DEDUPLICATED CHUNKS" section.

## Answers to the PRD's [VERIFY] items
- **Session IDs in results (needed for the retrieval check):** ✅ every result has `metadata.sessionId` = `<questionId>-session-<i>`, where `i` indexes `haystack_session_ids` (`src/benchmarks/longmemeval/index.ts:238`). Map `i` → `haystack_session_ids[i]` and compare with `answer_session_ids`.
  - ⚠️ **Built-in Hit@10 / MRR show 0 in our runs, but not because of IDs** (corrects an earlier note). `src/orchestrator/phases/retrieval-eval.ts` asks the judge LLM to rate each result as relevant or not. Any error (e.g. a Gemini rate limit) is caught and turned into "nothing relevant" (all 0) with no log. A direct test on `15745da0` worked fine (result 3 marked relevant). So the zeros mean "the call failed", not "retrieval failed". Don't trust these numbers; Phase 2 uses its own session- and text-level check.
- **`updates` / `extends` relations (needed for V2):** ⚠️ not in the default search response. But each result has an **`isLatest`** flag (plus `isInference`, `similarity`), which is usable for V2. `include.related` is still worth trying.
- **Result shape in practice:** results are mixed. Some carry raw `chunk` text, others a summarized `memory` (with an empty `chunk`). All have `id`, `isInference`, `isLatest`, `metadata`, `similarity`, `system`. The formatter handles both kinds (memories → "Result i:" lines, chunks → "DEDUPLICATED CHUNKS"), so nothing is dropped. *(Corrects an earlier note claiming there was no `memory` field: that was based on one result only.)*
- **Session-level retrieval overstates hits:** a gold session can be "retrieved" while none of its evidence text is (e.g. `7405e8b1`: both gold sessions retrieved, HelloFresh never mentioned). The cleaned dataset has **no `has_answer` flags** (turns are just `role` + `content`), so Phase 2 must check evidence text by hand or by text overlap. In `7405e8b1` the evidence is in session 10, turn 0 ("I recently tried HelloFresh and go…"), and none of the retrieved session-10 chunks or memories include it.
- **Running on a fixed list of question IDs:** ❌ not supported. There is `-s N` (N per category, `--sample-type random`) and `-l N`. A `--questions-file` flag is still needed.
- **Re-running only answer + evaluate:** ✅ `scripts/copy-run.ts <src> <new> answer [model] [judge]` wraps the repo's `copyCheckpoint`: the new run keeps the source's containers and searches, so it costs $0 on Supermemory. Then run `run -r <new> -f answer -m <model> -j <judge>`.
- **Models:** `gemini-2.5-flash` is retired for new Google keys. Any `gemini-*` ID works without a code change (e.g. `gemini-3.5-flash-lite`, `gemini-3.5-flash`). The free tier hits rate limits; use `--concurrency 2`.
- **Env:** there is no `.env.example`. Keys go in `.env.local` (gitignored).
