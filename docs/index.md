---
layout: default
title: "Where Agent Memory Breaks"
description: "A failure study of Supermemory on LongMemEval"
---

<!-- Generated from README.md by scripts/build-blog.ts. Edit README.md, then rebuild. -->

# Where Agent Memory Breaks: a failure study of Supermemory on LongMemEval

*A hand-checked look at the questions Supermemory gets wrong on LongMemEval-S, run on a fork of [MemoryBench](https://github.com/supermemoryai/memorybench). By Mitish Raina, December 2026.*

**Code and data:** [github.com/mitishraina/memorybench](https://github.com/mitishraina/memorybench) · **Blog version:** [mitishraina.github.io/memorybench](https://mitishraina.github.io/memorybench/)

> This repo is a fork of [supermemoryai/memorybench](https://github.com/supermemoryai/memorybench), and the study lives on its `main` branch. The work was built phase by phase on the [`study/longmemeval-failure-analysis`](https://github.com/mitishraina/memorybench/tree/study/longmemeval-failure-analysis) branch, so its commits show each step. The original MemoryBench README is in [docs/MEMORYBENCH.md](https://github.com/mitishraina/memorybench/blob/main/docs/MEMORYBENCH.md). This page is the full study, written as the story of how it went.

**In short:** I expected the answer model to be the problem: good memories retrieved, then misread. It wasn't. In this sample (13 questions, 6 of them picked *because* Supermemory fails them, answered by two Gemini Flash models), **every failure came from retrieval, the benchmark or the judge**: 3 were search missing part of the answer, 4 were problems with the benchmark itself. Correcting one ground-truth answer with plainly wrong math turned every answer to that question from wrong to right.

---

## 1. The question I started with

In its [LongMemEval report](https://supermemory.ai/research/longmembench) (May 2026), Supermemory reports **97% recall** (Recall@20, gpt-4o answering) on LongMemEval-S, a benchmark where an assistant has to answer questions about a user from ~50 past chat sessions (~115K tokens). So I started from the assumption that retrieval is close to solved.

But the same report shows answer accuracy, judged by gpt-4o, falling from **97%** with gpt-4o answering to **84.6%** with gpt-5 and **85.2%** with gemini-3-pro. The drops are biggest on these question types:

- **Preference (SSP)** and **multi-session (MS)**, down about 20 points. Multi-session questions combine or count facts across several chats.
- **Temporal-reasoning (TR)**, down about 13 points: questions that need date math.
- **Knowledge-update (KU)**, down 10 to 13 points: "What is my *current* X?" when X changed over time.

*A note on sources:* the report's 97% and ~85% compare gpt-4o with gpt-5 and gemini-3-pro answering. The per-question run I compare against later is a separate Supermemory run (November 2026) that used 30 search results and Claude Sonnet 5.5 to answer.

If search finds the right memories 97% of the time, why are the answers wrong? My guess was that the failures happen **after retrieval**: the model gets the right memories and misuses them. I wrote that down as four hypotheses to test:

- ***H1:*** Most failures are answer misses: the evidence was retrieved and the model misused it.
- ***H2:*** KU questions fail because the model picks an old fact over the new one.
- ***H3:*** TR questions fail because the model gets the dates wrong.
- ***H4:*** MS questions fail because the model misses items spread across results.

## 2. Setting it up on a small budget

MemoryBench is Supermemory's open benchmark harness. It runs every question through five steps: **ingest** the chat history into Supermemory, wait for it to **index**, **search** with the question, have a model **answer** from the search results, and have a judge model **evaluate** the answer.

I ran this on about $10 of free credit, which ran out before the k=30 rerun, plus the Gemini free tier for answering and judging. Ingestion is the expensive step, so the plan had to be: **ingest each question once, then reuse it for everything.** MemoryBench couldn't do that out of the box, so I added flags to the fork:

- `--questions-file`: run a fixed list of questions instead of the first N.
- `--reuse-ingest-from`: reuse chat history already ingested by an earlier run.
- `--temperature`, `--seed`, `--judge-temperature`: control randomness, so runs can be repeated.
- [`scripts/copy-run.ts`](https://github.com/mitishraina/memorybench/blob/main/scripts/copy-run.ts): copy a run's saved search results into a new run, so a different model can answer the **same** results at no Supermemory cost.

With that, I picked **13 questions**:

- **7 random ones** covering all six question types ([subset.json](https://github.com/mitishraina/memorybench/blob/main/experiments/subset.json)), as a sanity check.
- **6 that Supermemory gets wrong in its [per-question run page](https://supermemory.ai/research/runs/longmemeval.md)** ([subset_failed.json](https://github.com/mitishraina/memorybench/blob/main/experiments/subset_failed.json)), because failures are what I wanted to study. That page is a separate, later run from the report above: November 2026, Claude Sonnet 5.5 answering, 30 search results, gpt-4o judge, 94.0% overall.

Each was answered by two models, `gemini-3.5-flash-lite` and `gemini-3.5-flash`, with three seeds each. That's **78 graded answers**, all from the same saved search results, so any difference between runs comes from the model or the judge, not from search.

## 3. First results

| Questions | flash-lite (seeds 1 / 2 / 3) | flash (seeds 1 / 2 / 3) |
|---|---|---|
| 7 random | 6 / 7 / 7 | 6 / 6 / 6 |
| 6 of Supermemory's misses | 1 / 0 / 1 | 0 / 0 / 0 |

The random questions mostly pass. The known misses mostly fail, for both models and every seed. **7 questions failed at least once.** Those seven are the study.

## 4. Reading every failure

An accuracy number can't tell a retrieval problem from a reading problem, so I checked each failure by hand, the same way every time. `<run>` is a run name like `fail-lite`, and `<id>` is a question ID like `370a8ff4`.

1. **What's the ground truth?** The answer the benchmark expects.
   Source: `groundTruth` in [`data/runs/<run>/results/<id>.json`](https://github.com/mitishraina/memorybench/tree/main/data/runs/fail-lite/results/)
2. **Where's the proof?** The dataset lists the past chats that contain the answer (`answer_session_ids`). I read those chats in `haystack_sessions` and found the exact sentence.
   Source: `data/benchmarks/longmemeval/datasets/questions/<id>.json` (not in the repo; MemoryBench downloads it on the first run)
3. **Did search return that sentence?** If not, it's a **retrieval miss**.
   Source: the 10 `results` in [`data/runs/<run>/results/<id>.json`](https://github.com/mitishraina/memorybench/tree/main/data/runs/fail-lite/results/)
4. **Did the model use it correctly?** If not, it's an **answer miss**. If it did and was still marked wrong, it's a **judge error**.
   Source: `phases.answer.hypothesis` (the model's answer) and `phases.evaluate.explanation` (the judge's reason) in [`data/runs/<run>/checkpoint.json`](https://github.com/mitishraina/memorybench/blob/main/data/runs/fail-lite/checkpoint.json)
5. **Does the proof agree with the ground truth?** If not, it's a **dataset error**.
   Source: compare steps 1 and 2.

All of this can also be browsed in MemoryBench's web UI (`bun run src/index.ts serve`, then open a run and a question).

Step 3 has to check the *sentence*, not just the chat. Twice, search returned pieces of the right chat but not the piece containing the answer. A chat-level check would have called those hits.

The label and reason for each failure are in [analysis/classify_failures.ts](https://github.com/mitishraina/memorybench/blob/main/analysis/classify_failures.ts).

## 5. What I found

| What went wrong | KU | MS | TR | Total |
|---|---|---|---|---|
| Retrieval miss | 1 | 1 | 1 | **3** |
| Dataset error | 1 | 1 | 1 | **3** |
| Judge error | 0 | 1 | 0 | **1** |
| Answer miss | 0 | 0 | 0 | **0** |

**Zero answer misses.** The models never misread good evidence. The 7 failures fell into four patterns:

| Pattern | What happens | Questions |
|---|---|---|
| **F1. Crowding** | One topic fills every search slot, so the rest of the answer is never retrieved | 2 |
| **F2. Old fact lost** | The question asks for an earlier fact, and only the newer one is retrieved | 1 |
| **F3. Benchmark is wrong** | The ground truth itself is wrong or ambiguous | 3 |
| **F4. Picky judge** | The same meaning gets a different grade depending on wording | 1 |

### F1. Crowding: one topic takes every search slot

**Example 1** (`7405e8b1`, multi-session)
- **Question:** "Did I get a higher discount on my first HelloFresh order than on my first UberEats order?"
- **Ground truth:** yes (40% vs 20%)
- **Evidence:** one chat says "I tried HelloFresh and got a 40% discount on my first order"; another says "I got 20% off my UberEats order".
- **Search returned:** 10 results, **all about UberEats or Grubhub**. HelloFresh doesn't appear once, even though the HelloFresh chat was retrieved (through its UberEats paragraphs).
- **Model answered:** "I don't know, there's nothing about HelloFresh." Honest, given what it saw.

**Example 2** (`a3838d2b`, temporal-reasoning)
- **Question:** "How many charity events did I take part in before 'Run for the Cure'?"
- **Ground truth:** 4
- **Search returned:** **9 of 10 results from the one chat about Run for the Cure.** Only 1 of the 4 earlier events made it in.
- **Model answered:** 1, with correct date logic for what it had.

**Why it happens:** the question names one thing prominently. Results about that thing fill all 10 slots, and the other part of the answer never makes the cut.

**Caveat: search depth.** I asked for 10 results (MemoryBench's default), while Supermemory's November 2026 run used 30. Crowding is exactly what you'd expect from fewer slots, so some of these misses may disappear at 30. That's the first open test ([R1](#r1-deeper-search-next-step)). Either outcome is useful: if the facts are still missing at 30, crowding is real; if they show up, 10 results is too shallow for questions like these.

### F2. The old fact gets lost

**Example** (`07741c44`, knowledge-update)
- **Question:** "Where did I *initially* keep my old sneakers?"
- **Ground truth:** under my bed
- **Evidence:** in August, "I've been keeping them under my bed". In November, plans to move them to a shoe rack.
- **Search returned:** the shoe-rack chat several times, plus the piece of the August chat that starts **right after** the "under my bed" sentence. Nothing mentions the bed.
- **Model answered:** "shoe rack".

**Why it happens:** Supermemory is built to track the *latest* version of a fact, but this question asks for the *original*. I couldn't confirm whether the old fact was replaced by the update or never extracted; checking needs a search that includes forgotten memories, and I was out of credit. Either way, the history was gone when it was needed.

### F3. The benchmark is wrong

**Clear error** (`370a8ff4`, temporal-reasoning)
- **Question:** "How many weeks had passed since I recovered from the flu when I went on my 10th jog outdoors?"
- **Ground truth:** 15
- **Evidence:** recovered **January 19**, 10th jog on **April 10**. That's **81 days, about 11.6 weeks**. Fifteen weeks would be early May.
- **Model answered:** every answer from both models found both dates and said about 11 to 12 weeks. Every one was marked wrong.

**Judgment calls:** two more look ambiguous rather than wrong, so here's the evidence; you decide.

| Question | Ground truth | What the chats say | Models answered |
|---|---|---|---|
| "How many Instagram followers do I have now?" (`a2f3aa27`) | 1300 | "I've got 1250 followers", then later "I think I'm **close to** 1300 now" | "1250, nearing 1300" → marked wrong |
| "How many weddings have I attended this year?" (`gpt4_2f8be40d`) | 3 | A chat not marked as evidence: "my **sister's wedding** was just amazing, I'm still on a high from it" | flash said 4 → marked wrong |

**Checking whether this was known.** After testing, I realized these failures weren't Supermemory's: they came from the dataset. So I searched LongMemEval's GitHub issues to see whether anyone had reported them. Some had been reported, and the clearest one still isn't fixed:

| Question | Problem | Status on LongMemEval |
|---|---|---|
| `370a8ff4` (flu, 15 weeks) | Ground truth's date math is wrong | **Reported, not fixed.** First raised in [#19](https://github.com/xiaowu0162/LongMemEval/issues/19) (Nov 2025, by an engineer evaluating Supermemory); the maintainer replied it would be fixed in a future version. Reported again in [#40](https://github.com/xiaowu0162/LongMemEval/issues/40) and [#41](https://github.com/xiaowu0162/LongMemEval/issues/41). The released answer is still 15. |
| `7024f17c` (jogging and yoga, F4 below) | "Last week" is ambiguous: from Tuesday May 30, it arguably excludes the Saturday May 20 jog | **Reported**, [#63](https://github.com/xiaowu0162/LongMemEval/issues/63) (Dec 2026), no reply yet. |
| `a2f3aa27` (Instagram followers) | Ground truth says 1300; the user only said "close to 1300" | **Found in this study.** Reported as [#66](https://github.com/xiaowu0162/LongMemEval/issues/66). |
| `gpt4_2f8be40d` (weddings) | A filler chat mentions a 4th wedding the ground truth leaves out | **Found in this study.** Reported as [#67](https://github.com/xiaowu0162/LongMemEval/issues/67). It fits a cause the maintainers have described ([#13](https://github.com/xiaowu0162/LongMemEval/issues/13)): filler sessions can change the right answer by mistake. |
| Judge grades wording (F4) | The same meaning passes or fails depending on phrasing | **Not a dataset issue, so not reported.** I used LongMemEval's own judge prompt, but with a small Gemini judge instead of its gpt-4o, so this may be the judge model rather than the prompt. |

### F4. The judge grades wording, not meaning

**Example** (`7024f17c`, multi-session)
- **Question:** "How many hours of jogging and yoga did I do last week?"
- **Ground truth:** 0.5
- **Model answered:** every answer said the same thing: one 30-minute jog, no yoga.
- **Judge:** answers that wrote "**0 hours** of yoga" passed. Answers that wrote "the context doesn't say how much yoga" failed. Same meaning, different grade.

### So, the hypotheses

| Hypothesis | Verdict | Why |
|---|---|---|
| H1: most failures are answer misses | **Rejected (in this sample)** | 0 of 7 are answer misses |
| H2: KU fails on stale facts | **Not supported** | No stale-fact picks; one case was the reverse (F2) |
| H3: TR fails on date math | **Not supported** | The models' date math was always right; one ground truth was wrong (F3) |
| H4: MS fails on missed items | **Partly** | Items were missed, but by search (F1), not by the model |

## 6. Fixing what I could

My original plan was to change how memories are shown to the model, which fixes reading errors. There weren't any, so I targeted what I actually found.

Both fixes re-grade the **same saved answers**. No new searches, no new answers: only the grading changes, so any difference comes from the fix alone.

| Fix | Targets | What it changes | Result |
|---|---|---|---|
| **G1: correct the ground truth** | F3 | The judge compares answers against a corrected ground truth | ✅ +3 per model (clear error only) |
| **J1: judge three times** | F4 | Each answer is graded 3 times; the majority wins | ❌ No change |
| R1: deeper search | F1, F2 | Fetch 30 results (as Supermemory's November 2026 run did) instead of 10 | Not run yet (needs Supermemory credit) |

### G1: correct the ground truth

- **The issue:** the judge marks an answer right only if it matches the ground truth. When the ground truth is wrong, a correct answer gets marked wrong.
- **The fix:** I wrote corrected answers into [experiments/gold_corrections.json](https://github.com/mitishraina/memorybench/blob/main/experiments/gold_corrections.json), each with the original ground truth and the reason for the change. The dataset itself stays untouched.
- **How:** a new `--gold-file` flag tells the judge to use the corrected answer for those questions. [`bash scripts/rejudge.sh g1`](https://github.com/mitishraina/memorybench/blob/main/scripts/rejudge.sh) copies all 12 runs and re-grades them.
- **The result:**

| | flash-lite | flash |
|---|---|---|
| Before | 22/39 | 18/39 |
| **After, clear error only** (`370a8ff4`) | **25/39** | **21/39** |
| After, all three corrections | 29/39 | 27/39 |

Every answer to the flu question flipped to correct, and no correct answer turned wrong. I wrote the two judgment-call corrections *after* seeing the model answers, so only the clear error counts as the result.

### J1: judge three times

- **The issue:** the same meaning got different grades (F4). Maybe the judge is just noisy.
- **The fix:** grade each answer 3 times with some randomness (temperature 1) and keep the majority.
- **How:** a new `--judge-votes 3` flag. Run with [`bash scripts/rejudge.sh j1`](https://github.com/mitishraina/memorybench/blob/main/scripts/rejudge.sh).
- **The result:** no change (22/39 and 18/39). The 3 votes agreed on 75 of 78 answers.

The judge isn't noisy. **It consistently prefers certain wording**, so more votes can't help. That's still useful: it means a fix for the judge has to change its prompt or model, not the number of votes.

### R1: deeper search (next step)

The first test is to rerun search for the 3 retrieval-miss questions with 30 results instead of 10, matching Supermemory's November 2026 run. If the missing facts show up, the finding becomes "10 results isn't deep enough for multi-part questions". If they're still missing, crowding is real, and the next fix is to keep at most a few results per chat. It needs only 3 searches, but the free credit ran out before I could run them.

## 7. What this suggests

1. **In this sample, the errors weren't reading errors.** Every failure was in search, the benchmark or the judge. That's zero answer misses *in 13 questions, 6 picked because they fail*, not a claim about all of LongMemEval. It also doesn't contradict the gap that motivated this study: that gap appeared with stronger answer models (gpt-5, gemini-3-pro), and I tested two Gemini Flash models, so I didn't test it.
2. **Search needs variety, not just relevance.** A question that names two things needs both of them in the results. Deeper search (30 results) or spreading results across chats would likely fix both crowding cases; R1 is the test.
3. **Fact updates should keep history reachable.** "Where did I *initially*…" is a normal question. Version tracking should answer "what was it before?" as well as "what is it now?".
4. **Benchmark noise is real.** One wrong ground-truth answer cost each model 3 points on this sample. LongMemEval's ground-truth answers and judge deserve an audit before small differences between systems are taken seriously.

## 8. Limitations

- **Small sample.** 13 questions, 6 of them chosen *because* Supermemory fails them. The patterns are the result, not the percentages.
- **Different setup from Supermemory's runs.** Two Supermemory sources are cited here. The **report** (May 2026) gives the 97% recall and the gpt-4o, gpt-5 and gemini-3-pro accuracy numbers. The **per-question run page** (November 2026) is where the 6 failed questions come from; it used 30 search results, Claude Sonnet 5.5 to answer and gpt-4o to judge. I used 10 results, two Gemini Flash models and a free-tier Gemini judge.
- **One reviewer.** I labeled every failure myself. Every label points to evidence saved in this repo so it can be checked.
- **Corrections written after seeing answers.** That's why only the math correction counts in the headline.

## 9. Conclusion

I started this study because Supermemory reports high recall on LongMemEval-S, yet its accuracy drops when the answering model changes. My explanation was that the model misreads memories that search found correctly.

In this sample, that was wrong. None of the 7 failures came from the model:

- **3 were retrieval misses:** part of the answer was never returned by search.
- **3 were benchmark problems:** one ground truth has wrong date math (reported to LongMemEval in 2025, still unfixed), and two are ambiguous (not reported before this study; now [#66](https://github.com/xiaowu0162/LongMemEval/issues/66) and [#67](https://github.com/xiaowu0162/LongMemEval/issues/67)).
- **1 was a judge problem:** the same answer passed or failed depending on its wording.

Correcting the one wrong ground truth turned every answer to that question from wrong to right, raising each model's score by 3 answers out of 39.

This is a small sample (13 questions, two Gemini Flash models), so it points the way rather than settles it. Next: rerun search with 30 results for the 3 retrieval misses, and test stronger answer models on more questions.

---

## Reproduce it

```bash
bun install
cp .env.example .env.local   # add SUPERMEMORY_API_KEY and GOOGLE_API_KEY

# 1. Baseline on a fixed question list (ingests once; uses Supermemory credit)
bun run src/index.ts run -p supermemory -b longmemeval -r fail-lite \
  --questions-file experiments/subset_failed.json \
  -m gemini-3.5-flash-lite -j gemini-3.5-flash-lite \
  --temperature 0.7 --seed 1 --judge-temperature 0

# 2. Another model or seed on the same search results (no Supermemory cost)
bun run scripts/copy-run.ts fail-lite fail-alt-s1 answer gemini-3.5-flash gemini-3.5-flash-lite
bun run src/index.ts run -r fail-alt-s1 -f answer -m gemini-3.5-flash -j gemini-3.5-flash-lite \
  --temperature 0.7 --seed 1 --judge-temperature 0

# 3. Failure labels and the breakdown table
bun run analysis/classify_failures.ts

# 4. Re-grade every saved answer: corrected ground truth (g1) or 3 judge votes (j1)
bash scripts/rejudge.sh g1
bash scripts/rejudge.sh j1

# 5. Browse every run, question, answer and search result in the web UI
bun run src/index.ts serve
```

## What's in this fork

| Path | What it is |
|---|---|
| [data/runs/](https://github.com/mitishraina/memorybench/tree/main/data/runs/) | Every run: answers, judge verdicts, search results ([guide](https://github.com/mitishraina/memorybench/blob/main/data/runs/README.md)) |
| [analysis/classify_failures.ts](https://github.com/mitishraina/memorybench/blob/main/analysis/classify_failures.ts) | Retrieval checks plus the hand-written label for each failure |
| [experiments/](https://github.com/mitishraina/memorybench/tree/main/experiments/) | Question lists, ground-truth corrections, run log ([runs.md](https://github.com/mitishraina/memorybench/blob/main/experiments/runs.md)) |
| [results/tables/baseline.md](https://github.com/mitishraina/memorybench/blob/main/results/tables/baseline.md) | Baseline tables per seed, question type and question |
| [notes/architecture.md](https://github.com/mitishraina/memorybench/blob/main/notes/architecture.md) | How MemoryBench and Supermemory's search results fit together |
| [scripts/](https://github.com/mitishraina/memorybench/tree/main/scripts/) | `copy-run.ts` (reuse a run's searches), `rejudge.sh` (G1 / J1) |

All changes to MemoryBench are behind flags, so its default behavior is unchanged: `--questions-file`, `--reuse-ingest-from`, `--temperature`, `--seed`, `--judge-temperature`, `--judge-votes`, `--gold-file`.
