# PRD: Where Agent Memory Breaks After Retrieval

**A failure analysis and context-engineering study of Supermemory on LongMemEval-S, built on MemoryBench**

Owner: Mitish Raina
Status: Draft v1
Timebox: 7–10 days
Purpose: Portfolio research project for the Supermemory Founding Research Engineer application (blog post + repo + cold email)

---

## 0. How to use this file (for Claude Code)

- This is the source of truth for the project. Read it fully before writing code.
- Before changing anything in the MemoryBench fork, read its `README.md`, `framework.md`, `src/README.md`, `src/benchmarks/README.md`, `src/providers/README.md` and `src/judges/README.md`. Anything in this PRD marked **[VERIFY]** is an assumption about the repo or dataset and must be confirmed in the code before relying on it.
- Never commit API keys. Keys live only in `.env.local` (already gitignored upstream; double-check).
- Never edit the benchmark dataset files. All changes are to code, prompts or analysis.
- Every run must be reproducible: record the run ID, git commit, provider, benchmark, answer model, judge model, question limit/subset and context variant in `experiments/runs.md`.
- Prefer small, reviewable changes. Keep upstream code paths working; add new behavior behind a flag.
- Spend money carefully: always test on `-l 5` before larger runs (see §9).

---

## 1. TL;DR

Supermemory reports ~97% Recall@20 on LongMemEval-S, so retrieval is close to solved. But its own report shows answer accuracy dropping to roughly 85% when the answering model changes from gpt-4o to gpt-5 or gemini-3-pro, with the biggest drops in **preference, knowledge-update, temporal-reasoning and multi-session** questions.

That gap suggests the remaining failures happen **after retrieval**: the right memories are in context, but the model misuses them (picks a stale fact, misreads dates, miscounts across sessions).

This project:
1. Reproduces Supermemory's LongMemEval-S results on a subset using MemoryBench.
2. Classifies every failure as a **retrieval miss** or an **answer miss**, by category.
3. Tests 2–3 **context-engineering interventions** that change how retrieved memories are presented to the answering model (no change to Supermemory itself).
4. Publishes the results as a repo and a blog post.

Why it fits the role: the JD asks for transformers knowledge plus "context and harness engineering". This project is exactly that, run on their product, with their benchmark harness.

---

## 2. Background

### 2.1 Supermemory
A memory and context engine for AI agents: memory graph, user profiles, hybrid search, connectors. Docs: https://supermemory.ai/docs. Research: https://supermemory.ai/research.

From their LongMemEval-S report (https://supermemory.ai/research/longmembench):
- Sessions are ingested whole. Large sessions are split into semantic blocks, and "atomic memories" are generated per block. The original chunk stays attached as evidence.
- Memories carry a `documentDate` (when it was written) and an `eventDate` (when it happened).
- Memories are linked by `updates`, `extends` and `derives` relations.
- Each retrieved result given to the answering model includes the memory, its source chunks, temporal context and profile data when available.

Reported numbers (LongMemEval-S, 500 questions):

| Answer model | SSU | SSA | SSP | KU | TR | MS | Overall |
|---|---|---|---|---|---|---|---|
| gpt-4o (Recall@20 / judge) | 97 | 100 | 95 | 100 | 95 | 96 | 97 |
| gpt-5 (judge) | 97.1 | 100 | 76.7 | 87.2 | 81.2 | 75.2 | 84.6 |
| gemini-3-pro (judge) | 98.6 | 98.2 | 70 | 89.7 | 82.0 | 76.7 | 85.2 |

Categories: SSU = single-session user, SSA = single-session assistant, SSP = single-session preference, KU = knowledge update, TR = temporal reasoning, MS = multi-session.

**The interesting gap:** recall is high everywhere, but SSP/KU/TR/MS answer accuracy drops 10–25 points with other answer models. This project investigates that gap.

### 2.2 LongMemEval-S
- Paper: Wu et al., 2024, "LongMemEval: Benchmarking Chat Assistants on Long-Term Interactive Memory" (https://arxiv.org/abs/2410.10813).
- 500 questions. Each comes with a long chat history (~115K tokens) where the evidence is spread across sessions, mixed with noise, updates and contradictions.
- Dataset: `longmemeval_s_cleaned.json` on HuggingFace.
- **[VERIFY]** Expected per-question fields: `question_id`, `question_type`, `question`, `answer`, `question_date`, `haystack_sessions`, `haystack_session_ids`, `haystack_dates`, `answer_session_ids` (gold evidence sessions). Abstention questions have `_abs` in their `question_id`. Confirm against the actual file.

### 2.3 MemoryBench
Repo: https://github.com/supermemoryai/memorybench (MIT). Pluggable benchmarking framework for memory and context systems. Runtime: **Bun**.

Pipeline (`run` command): **INGEST → INDEX → SEARCH → ANSWER → EVALUATE → REPORT**. Each phase checkpoints, and re-running with the same run ID resumes.

Key commands:
```bash
bun install
cp .env.example .env.local   # add keys

bun run src/index.ts run -p supermemory -b longmemeval -l 10 -r smoke-test
bun run src/index.ts run -p supermemory -b longmemeval -m <answer-model> -j <judge-model> -r <run-id>
bun run src/index.ts status -r <run-id>
bun run src/index.ts show-failures -r <run-id>
bun run src/index.ts test -r <run-id> -q <question-id>
bun run src/index.ts list-questions -b longmemeval
bun run src/index.ts help models
bun run src/index.ts serve        # web UI
```

Options: `-p` provider (supermemory, mem0, zep), `-b` benchmark (locomo, longmemeval, convomem), `-m` answering model (default gpt-4o), `-j` judge, `-l` limit, `-r` run ID, `-q` question ID, `--force` restarts from scratch.

Output: `data/runs/{runId}/` with `checkpoint.json`, `results/` (search results per question) and `report.json` (includes MemScore components: accuracy %, avg search latency ms, avg context tokens).

Env vars: `SUPERMEMORY_API_KEY` (provider), plus at least one judge key: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` or `GOOGLE_API_KEY`.

**[VERIFY]** Where the ANSWER stage builds its prompt and formats retrieved context. This is the main place interventions plug in.

---

## 3. Research questions

- **RQ1 (Reproduce):** On a fixed subset, does Supermemory + MemoryBench reproduce the reported per-category pattern (high with gpt-4o, lower with a different answer model)?
- **RQ2 (Diagnose):** For each wrong answer, was the gold evidence retrieved? What share of failures are **retrieval misses** vs **answer misses**, per category?
- **RQ3 (Fix):** Can changing only how retrieved context is presented (ordering, marking superseded facts, explicit dates) recover accuracy on KU/TR/MS/SSP without hurting other categories or adding much context?

### Hypotheses
- **H1:** Most failures with stronger answer models are answer misses, not retrieval misses.
- **H2:** KU failures come mostly from the model choosing an outdated fact when both old and new versions are retrieved.
- **H3:** TR failures come mostly from the model misreading or ignoring dates relative to `question_date`.
- **H4:** MS (counting/aggregation) failures come from the model missing instances that were retrieved but spread across many results.

---

## 4. Scope

### In scope
- Fork of MemoryBench, provider = Supermemory, benchmark = LongMemEval-S.
- A fixed, stratified question subset (see §6.1).
- Failure classification scripts.
- 2–3 context-engineering variants in the ANSWER stage behind a flag.
- Repo README, results tables/charts, blog post.

### Out of scope
- Changing Supermemory's ingestion or retrieval (it's a hosted API).
- Training or fine-tuning models.
- Comparing against Mem0/Zep (optional stretch, §12).
- Running the full 500 questions on every variant (cost).

---

## 5. Success criteria

- [x] Baseline reproduced on the subset, with per-category accuracy, and documented.
- [x] Every failed question labeled (retrieval miss / answer miss + sub-reason).
- [x] At least one intervention evaluated against baseline on the same questions, same models, same judge. *(G1 and J1.)*
- [x] Honest results: improvement, no change or regression, all reported with numbers.
- [x] Public repo + blog post (1,000–1,800 words) published. *(https://github.com/mitishraina/memorybench and https://mitishraina.github.io/memorybench/; longer than planned because the README doubles as the blog.)*
- [ ] Link included in the application and cold email.

A negative result with a clean analysis still counts as success.

---

## 6. Experiment design

### 6.1 Question subset
- Stratified sample: **~20 questions per category × 6 categories = ~120 questions**, plus all abstention questions in that sample counted separately. Start smaller if cost requires (10 per category = 60).
- Fixed random seed. Save the list of question IDs to `experiments/subset.json` and use it for **every** run.
- **[VERIFY]** How to run MemoryBench on a specific list of question IDs rather than `-l N`. If unsupported, add a `--questions-file` option (small, flag-gated change).

### 6.2 Runs

| Run ID | Answer model | Context variant | Purpose |
|---|---|---|---|
| `base-4o` | gpt-4o | default | Reproduce reported results |
| `base-alt` | one of gpt-5 / gemini / claude (whatever MemoryBench supports and budget allows) | default | Reproduce the gap |
| `v1-alt` | same as base-alt | V1 | Intervention 1 |
| `v2-alt` | same as base-alt | V2 | Intervention 2 |
| `v3-alt` (optional) | same as base-alt | V1+V2 or V3 | Combined |

Keep the **judge model fixed** across all runs (e.g. gpt-4o, to match their report).

**Important cost trick:** ingestion and search are the same for all variants. If MemoryBench lets you reuse the search results from `base-alt` and rerun only ANSWER + EVALUATE, do that. **[VERIFY]** checkpoint/resume behavior. If not supported, add a way to copy a run's search results into a new run ID and resume from ANSWER.

### 6.3 Failure classification (RQ2)
For each wrong answer in `base-4o` and `base-alt`:
1. **Retrieval check:** did any retrieved result come from a gold evidence session (`answer_session_ids`)? **[VERIFY]** whether search results carry session IDs or metadata that map back to sessions. If not, fall back to text matching between retrieved chunks and gold session content, or label manually.
2. Label:
   - `RETRIEVAL_MISS`: gold evidence not retrieved.
   - `ANSWER_MISS/stale_fact`: newer and older facts both retrieved, model used the older one.
   - `ANSWER_MISS/temporal`: wrong date arithmetic or ignored `question_date`.
   - `ANSWER_MISS/aggregation`: undercounted or missed items across sessions.
   - `ANSWER_MISS/preference`: ignored or misapplied a user preference.
   - `ANSWER_MISS/abstention`: answered when it should have abstained, or the reverse.
   - `JUDGE_ERROR`: the answer was actually correct and the judge was wrong.
   - `DATASET_ERROR`: the gold answer itself is wrong or ambiguous given the evidence. *(Added in Phase 2.)*
   - `OTHER`.
3. Automate what you can (retrieval check), then **manually review every failure** in a spreadsheet/markdown table. The manual review is the most valuable part of the project; don't skip it.

### 6.4 Interventions (RQ3)
All are changes to how retrieved results are formatted in the answer prompt. Implement behind `--context-variant <name>` (or an env var) so the default path is unchanged.

- **V1: Chronological + explicit dates.** Sort retrieved memories by `eventDate` (fallback `documentDate`). Prefix each with an absolute date and its relative offset from `question_date` ("2023-05-14, 46 days before the question"). Targets TR and KU.
- **V2: Supersession marking.** When retrieved memories have an `updates` relation, or the same subject has several versions, label them `[CURRENT]` and `[OUTDATED, replaced on <date>]`. **[VERIFY]** whether relation info is exposed in the search response. If not, approximate it with same-subject grouping + dates. Targets KU.
- **V3: Answer-time scaffold.** Add a short instruction block to the answer prompt: for counting questions, list every matching item with its date before giving a number; for "current/latest" questions, use the most recent fact; for "initially/originally" questions, use the earliest. Targets MS and KU. Keep it short.

For every variant, report **accuracy and average context tokens**. A fix that doubles the tokens is a worse fix.

### 6.5 Metrics
- Judge accuracy per category and overall (from `report.json`).
- Failure-type breakdown (counts and %) per category.
- Average context tokens and search latency (MemScore components).
- Per-question diff between baseline and each variant: fixed / broken / unchanged. Report the "broken" ones too.

---

## 7. Repo layout (the fork)

```
memorybench/                  # fork of supermemoryai/memorybench
├── src/                      # upstream code; minimal, flag-gated changes only
├── data/runs/                # MemoryBench outputs (gitignore large raw files)
├── experiments/
│   ├── subset.json           # fixed question IDs
│   ├── runs.md               # log of every run: id, commit, models, variant, date, cost
│   └── configs/              # any per-run config
├── analysis/
│   ├── classify_failures.ts  # retrieval-vs-answer classification
│   ├── compare_runs.ts       # per-question diff between two runs
│   ├── summarize.ts          # tables per category
│   └── failures_review.md    # manual labels + notes for every failure
├── results/
│   ├── tables/               # markdown/CSV tables
│   └── charts/               # PNG/SVG charts for the blog
├── blog/
│   └── post.md               # blog draft
├── PRD.md                    # this file
└── CLAUDE.md                 # short pointer: "Read PRD.md first"
```

Write analysis scripts in TypeScript with Bun (matches the repo and Supermemory's stack). Python is fine for charts if faster.

---

## 8. Phases and tasks

### Phase 0: Setup (day 1, ~2 h) ✅ Done 2026-12-11
- [x] Fork `supermemoryai/memorybench`, clone, `bun install`.
- [x] Get a Supermemory API key (https://supermemory.ai) and an OpenAI key (judge + gpt-4o answers). Add an alternate answer-model key if used.
  - *Note:* the OpenAI key has no credit, so answers and judging use a free Gemini key (`GOOGLE_API_KEY`) instead. `gemini-2.5-flash` is retired for new keys; use `gemini-3.5-flash-lite` / `gemini-3.5-flash`.
- [x] Check Supermemory pricing / free-tier limits and set a budget (§9).
  - *Note:* free plan = $5/month of credit. Ingesting one question costs about $0.55, so the subset is cut to **8 questions** (`experiments/subset.json`). The smoke run used $3.08, leaving $1.92.
- [x] Download `longmemeval_s_cleaned.json` from HuggingFace and put it where MemoryBench expects it. **[VERIFY]** path in `src/benchmarks/README.md`.
  - *Note:* downloaded automatically on first run to `data/benchmarks/longmemeval/datasets/`.
- [x] Read `framework.md` and every `src/**/README.md`. Write a short `notes/architecture.md`: where INGEST, SEARCH and ANSWER live, what a search result looks like, where the answer prompt is built.
- [x] Smoke test: `bun run src/index.ts run -p supermemory -b longmemeval -l 5 -r smoke`.
  - *Note:* the answers in `smoke` failed (OpenAI out of credit). Reran answer and judge as `smoke-gemini` (copied with `scripts/copy-run.ts`, $0 Supermemory cost): **5/5 correct**. See `experiments/runs.md`.

**Done when:** a 5-question run completes and you can open `report.json` and the per-question search results.

### Phase 1: Baseline (days 2–3) ✅ Done 2026-12-11
- [x] Build `experiments/subset.json` (stratified, seeded).
  - *Note:* 7 questions covering all 6 categories (5 from the smoke run plus 2 picked with seed 42). An 8th (`4d6b87c8`, KU) is deferred until the 2027-01-11 credit reset.
  - *Added:* `experiments/subset_failed.json`: 6 questions taken from Supermemory's own published misses (`experiments/supermemory_published_misses.json`), 2 each for KU/TR/MS, ingested on a second account.
- [x] Add question-subset support if needed.
  - *Note:* added flag-gated `--questions-file`, `--reuse-ingest-from` (no re-ingesting), `--temperature` / `--seed` / `--judge-temperature`, and `scripts/copy-run.ts` (rerun answer + judge with $0 Supermemory cost).
- [x] Run `base-4o` on the subset. Log it in `runs.md`.
  - *Note:* no OpenAI credit, so the baseline answer model is `gemini-3.5-flash-lite` (temp 0.7, judge temp 0), 3 seeds. Original 7: 6/7, 7/7, 7/7. Failed 6: 1/6, 0/6, 1/6. 5 of the failed 6 fail on every seed.
- [x] Run `base-alt` on the same subset, reusing ingestion/search if possible.
  - *Note:* `gemini-3.5-flash` on the same saved searches, 3 seeds, $0 on Supermemory. Original 7: 6/7 ×3. Failed 6: 0/6 ×3.
- [x] Produce a per-category accuracy table for both and compare with the reported numbers.
  - *Note:* `results/tables/baseline.md`. Main finding: the stronger model is worse on multi-session (0/9 vs 4/9; it overcounts), the same direction as the report's MS drop.

**Done when:** you have two baseline tables and a short note on how close they are to the reported results (and why if not).

### Phase 2: Failure analysis (days 3–4)
- [x] `classify_failures.ts`: automatic retrieval check for every failure.
- [x] Manually review every failure, label it (§6.3) and write one line on why it failed. *Labels and reasons live in `analysis/classify_failures.ts` (`LABELS`); run it to print them. No separate review file.*
- [x] Breakdown table: category × failure type.
- [x] Pick 4–6 representative examples for the blog (question, retrieved evidence, model answer, gold answer, failure type). *All 7 reviewed failures go in, grouped by finding: **F1 crowding** (7405e8b1, a3838d2b); **F2 old fact lost** (07741c44); **F3 benchmark is wrong** (370a8ff4, a2f3aa27, gpt4_2f8be40d); **F4 inconsistent judge** (7024f17c). Blog frame: H1–H4 = what we expected, F1–F4 = what we found.*

*Result (2026-12-12):* 7 questions failed in at least one run, across both models (gemini-3.5-flash-lite, gemini-3.5-flash) and 3 seeds each. Both models got the same search results, so retrieval labels hold for both.

| Label | KU | MS | TR | Total |
|---|---|---|---|---|
| RETRIEVAL_MISS | 1 | 1 | 1 | 3 |
| DATASET_ERROR | 1 | 1 | 1 | 3 |
| JUDGE_ERROR | 0 | 1 | 0 | 1 |
| ANSWER_MISS | 0 | 0 | 0 | **0** |

- **H1 (mostly answer misses): rejected.** 0 of 7 are answer misses. 3 are retrieval misses; 4 are benchmark or judge problems.
- **H2 (KU = stale fact): not supported.** 07741c44 is the reverse: it asks for the *old* fact, which was never retrieved. a2f3aa27 is a vague gold answer, not a stale fact.
- **H3 (TR = date errors): not supported.** The models did the date math right; 370a8ff4's gold is wrong (81 days ≈ 11.6 weeks, not 15). a3838d2b is a retrieval miss.
- **H4 (MS = missed items): partly.** Items were missed, but by retrieval (crowding), not by the model. flash over-counts weddings by including one the gold leaves out.
- **New:** crowding. When the question names one entity (UberEats, "Run for the Cure"), its session fills all 10 result slots (7405e8b1, a3838d2b).
- **New:** the judge is inconsistent at temperature 0. The same answer to 7024f17c passed twice and failed once.

**Done when:** H1–H4 can each be answered with numbers.

### Phase 3: Interventions (days 5–7)
- [x] Pick the 1–2 interventions that target the biggest failure type from Phase 2. Don't build all three by default. *(G1, J1; R1 planned.)*
- [x] Implement behind a flag. Unit-check the formatter on 2–3 real search results before spending on runs. *(`--gold-file`, `--judge-votes`; no formatter needed.)*
- [x] Run each variant on the same subset with the same answer model and judge.
- [x] `compare_runs.ts`: fixed / broken / unchanged per question, plus per-category deltas and token deltas. *(Done as a one-off comparison, results in the notes below; no script, and no token deltas since answers were reused.)*

*Change of plan (2026-12-12):* Phase 2 found 0 answer misses, so V1–V3 (prompt formatting) target nothing. Phase 3 instead tests fixes for what Phase 2 found: **G1** corrected gold answers, **J1** judge majority vote (3 votes, temp 1), and later **R1** retrieval (needs Supermemory credit). Run with `bash scripts/rejudge.sh g1|j1`: it re-judges the saved answers of all 12 runs, with no new search or answer calls.

*G1 result (2026-12-12),* 39 answers per model (13 questions × 3 seeds). Problem → fix → result:

| Question | What's wrong in the benchmark | Fix (`experiments/gold_corrections.json`) | Answers flipped ✗→✓ |
|---|---|---|---|
| 370a8ff4 | Gold says 15 weeks; Jan 19 → Apr 10 is 81 days ≈ 11.6 weeks | Gold → about 11–12 weeks | 6/6 (both models, all seeds) |
| a2f3aa27 | Gold says 1300; the user only said "close to 1300" (last exact count 1250) | Accept "about / close to 1300" | 6/6 |
| gpt4_2f8be40d | Gold counts 3 weddings; session 24 mentions a 4th (sister's) | Accept 3, or 4 with the sister's | 4/4 (flash's 3 answers of "4" + one flash-lite judge error) |

| Model | Before | G1-strict (370a8ff4 only) | G1-full (all 3) |
|---|---|---|---|
| flash-lite | 22/39 | 25/39 | 29/39 |
| flash | 18/39 | 21/39 | 27/39 |

No answer went ✓→✗. Only 370a8ff4 is an objective error; the other two corrections were written after seeing the model answers, so the blog headlines **G1-strict** and presents the other two as ambiguous gold with the evidence shown.

*J1 result (2026-12-12):* no change. flash-lite 22/39 → 22/39, flash 18/39 → 18/39, 0 flips. Votes were unanimous on all but 3 answers (gpt4_2f8be40d lite-s1 1/3, lite-s3 2/3; 7024f17c fail-alt-s3 1/3). So the judge is not random on a given answer: on 7024f17c it gives the same verdict to the same text every time, and only the *wording* decides (answers that state "0 hours of yoga" pass; ones that say "not specified" or don't sum fail, 0/3). F4 is wording-sensitivity, not noise, and majority voting can't fix it.

**Done when:** each intervention has a results table with accuracy and token cost vs baseline.

### Phase 4: Write-up (days 8–9)
- [x] Charts: per-category accuracy (baseline vs variants), failure-type breakdown. *Done as tables in the README (baseline, failure breakdown, G1/J1 results); no image charts.*
- [x] Repo README: what, why, how to reproduce, results, limitations. *The README is the full study, written as one story; the original MemoryBench README moved to `docs/MEMORYBENCH.md`.*
- [x] Blog post (§10). *Same text as the README, published with GitHub Pages from `docs/` (https://mitishraina.github.io/memorybench/). `docs/index.md` is generated from the README by `bun run scripts/build-blog.ts`.*
- [x] Get one person to read the blog before publishing. *(Feedback applied 2026-12-12: k=10 vs 30 caveat, claims scaled to the sample, model-mismatch note, hook reframed.)*

### Phase 5: Ship (day 10)
- [x] Publish the repo and blog. *(2026-12-12. Also raised the two new dataset problems on LongMemEval: [#66](https://github.com/xiaowu0162/LongMemEval/issues/66), [#67](https://github.com/xiaowu0162/LongMemEval/issues/67).)*
- [ ] Add the resume line and the application's culture answer link.
- [ ] Submit the application.
- [ ] Send the cold email (§11).

*Open follow-up:* R1, rerun search with 30 results for the 3 retrieval misses (07741c44, 7405e8b1, a3838d2b). Needs credit on Supermemory account 2, which holds these questions.

---

## 9. Budget and cost control

- Every new code path: test on `-l 5` first.
- Ingestion is the expensive, slow part (each question has ~115K tokens of history). Ingest the subset **once** and reuse.
- Answer + judge calls cost roughly (subset size × variants × 2 calls). With 120 questions and 4–5 runs that's around 1,000–1,200 LLM calls. Estimate the cost before running.
- Log the approximate cost of every run in `runs.md`.
- If the budget is tight, drop to 10 questions per category. The analysis matters more than the sample size; just say so in the limitations section.

---

## 10. Blog post outline

**Working title:** "Retrieval Is Solved, Reading Isn't: Where Agent Memory Fails on LongMemEval"

1. **Hook (1 paragraph):** Supermemory hits ~97% recall on LongMemEval-S, yet accuracy drops with other answer models. Where do the remaining failures come from?
2. **Setup:** LongMemEval-S, MemoryBench, subset, models, judge. Short and reproducible.
3. **Baseline:** per-category table vs reported numbers.
4. **Failure anatomy:** retrieval vs answer misses, breakdown by type, 3–4 real examples.
5. **Interventions:** what each changes, why, and results (accuracy + tokens). Include what didn't work.
6. **What this suggests:** for memory systems, the format of retrieved context is part of the system, not an afterthought. Ideas for next steps (e.g. exposing supersession explicitly in search results, temporal normalization at retrieval time).
7. **Limitations:** subset size, single judge, judge errors, cost.
8. **Reproduce it:** repo link and commands.

Tone: plain, specific, honest. Use numbers, not adjectives.

---

## 11. Application assets

**Resume line (Projects):**
> Memory Failure Analysis on LongMemEval-S (TypeScript, Bun, Supermemory API): Reproduced Supermemory's results with MemoryBench and classified every failure as a retrieval or answer miss; a [V1/V2] context-formatting change improved [category] accuracy by [X] points at [+Y%] context tokens.

**Application line:**
> Before applying, I ran MemoryBench on LongMemEval-S and dug into where Supermemory's answers still fail after retrieval. Write-up: [link]

**Cold email (to the founder, short):**
> Subject: Where Supermemory still fails on LongMemEval (a small study)
>
> Hi Dhravya,
>
> I applied for the Founding Research Engineer role. Before applying, I used MemoryBench to run Supermemory on a LongMemEval-S subset and looked at every wrong answer. [One-sentence key finding, e.g. "Most failures with gpt-5 weren't retrieval misses: the right memory was in context, but the model picked an outdated version."] A small change to how retrieved memories are formatted [result].
>
> Write-up and code: [link]
>
> At FastCode AI I build agents that rely on memory of past attempts, which is how I got into this problem. Would love to talk.
>
> Mitish

---

## 12. Stretch goals (only if ahead of schedule)

- Run the same subset with Mem0 or Zep via `-p` and compare failure types, not just scores.
- Add a `JUDGE_ERROR` audit: hand-check 30 judged answers to estimate judge accuracy.
- Open a small, clean PR to MemoryBench (e.g. question-subset support or a failure-type report), if it's generally useful. A merged PR is a strong signal.
  - *Decision 2026-12-12:* no upstream PRs for now. Work goes only to the fork (`mitishraina/memorybench`). Issues found (e.g. silent Hit@10/MRR zeros) are talking points if Supermemory replies.

---

## 13. Risks

| Risk | Mitigation |
|---|---|
| API cost or rate limits | Small subset, ingest once, reuse search results, `-l 5` tests |
| Search results lack session IDs or relation info | Fall back to text matching / manual labels; approximate V2 |
| Can't reproduce reported numbers | Report the gap honestly; check dataset revision and models; this is itself a finding |
| Interventions don't help | Publish the negative result with the failure analysis; that's still the main value |
| Project runs long | Hard stop at day 10: ship what exists, apply, send the write-up later |

---

## 14. Reference links

- Supermemory docs: https://supermemory.ai/docs
- Supermemory research: https://supermemory.ai/research
- LongMemEval-S report: https://supermemory.ai/research/longmembench
- MemoryBench: https://github.com/supermemoryai/memorybench
- MemScore docs: https://supermemory.ai/docs/memorybench/memscore
- LongMemEval paper: https://arxiv.org/abs/2410.10813
- LongMemEval repo: https://github.com/xiaowu0162/LongMemEval