# Run log

Budget: Supermemory free plan, $5/month (decided 2026-12-11). Answer/judge models via the Gemini free tier.

| Run ID | Date | Commit | Provider / benchmark | Questions | Answer model | Judge | Variant | Supermemory cost | Result |
|---|---|---|---|---|---|---|---|---|---|
| smoke | 2026-12-11 | 5d50af4 | supermemory / longmemeval | 5 (`-l 5`) | gpt-4o (failed: OpenAI out of credit) | gpt-4o | default | $3.08 (ingest 235 sessions + 5 searches) | ingest/index/search done; answers failed |
| smoke-gemini | 2026-12-11 | 5d50af4 | copy of smoke, from `answer` | 5 | gemini-3.5-flash-lite | gemini-3.5-flash-lite | default | $0 | **5/5 correct**; ~1.2–1.9K context tokens per question; gold sessions retrieved for 5/5 (after index mapping) |
| reuse-test | 2026-12-11 | 5d50af4+wip | supermemory / longmemeval, `--reuse-ingest-from smoke` | 5 (explicit IDs) | gemini-3.5-flash-lite | gemini-3.5-flash-lite | default | ~$0 (5 searches, no ingest) | 4/5 correct (vs 5/5 in smoke-gemini on the same searches → answer-model nondeterminism: gemini-3* runs at temperature 1) |
| base-lite | 2026-12-11 | 5d50af4+wip | supermemory / longmemeval, `--questions-file experiments/subset.json --reuse-ingest-from smoke` | 7 | gemini-3.5-flash-lite (temp 1, pre-flag) | gemini-3.5-flash-lite | default | ~$1.28 est. (ingest 2 new questions, 98 sessions) — check dashboard | **7/7 correct**; gold sessions retrieved 7/7; ~1.2–1.9K context tokens |
| lite-s1 | 2026-12-11 | 5d50af4+wip | copy of base-lite, from `answer` | 7 | gemini-3.5-flash-lite, temp 0.7, seed 1 | gemini-3.5-flash-lite, temp 0 | default | $0 | 6/7 correct |
| fail-lite | 2026-12-11 | 5d50af4+wip | supermemory / longmemeval (account 2), `--questions-file experiments/subset_failed.json` | 6 | gemini-3.5-flash-lite, temp 0.7, seed 1 | gemini-3.5-flash-lite, temp 0 | default | ~$3.70 est. (ingest 282 sessions) — check dashboard | 1/6 correct; gold fully retrieved for 5/6 (a3838d2b: 2/6) |
| lite-s2 | 2026-12-11 | 5d50af4+wip | copy of base-lite, from `answer` | 7 | gemini-3.5-flash-lite, temp 0.7, seed 2 | gemini-3.5-flash-lite, temp 0 | default | $0 | 7/7 |
| lite-s3 | 2026-12-11 | 5d50af4+wip | copy of base-lite, from `answer` | 7 | gemini-3.5-flash-lite, temp 0.7, seed 3 | gemini-3.5-flash-lite, temp 0 | default | $0 | 7/7 |
| fail-lite-s2 | 2026-12-11 | 5d50af4+wip | copy of fail-lite, from `answer` | 6 | gemini-3.5-flash-lite, temp 0.7, seed 2 | gemini-3.5-flash-lite, temp 0 | default | $0 | 0/6 |
| fail-lite-s3 | 2026-12-11 | 5d50af4+wip | copy of fail-lite, from `answer` | 6 | gemini-3.5-flash-lite, temp 0.7, seed 3 | gemini-3.5-flash-lite, temp 0 | default | $0 | 1/6 |
| alt-s1..s3 | 2026-12-11 | 5d50af4+wip | copies of base-lite, from `answer` | 7 | **gemini-3.5-flash**, temp 0.7, seeds 1–3 | gemini-3.5-flash-lite, temp 0 | default | $0 | 6/7, 6/7, 6/7 (free-tier rate limits; finished with a retry loop) |
| fail-alt-s1..s3 | 2026-12-11 | 5d50af4+wip | copies of fail-lite, from `answer` | 6 | **gemini-3.5-flash**, temp 0.7, seeds 1–3 | gemini-3.5-flash-lite, temp 0 | default | $0 | 0/6, 0/6, 0/6 |
| *-g1 (12 runs) | 2026-12-12 | 0b6863b+wip | copies of the 12 runs above, from `evaluate` (`bash scripts/rejudge.sh g1`) | 6–7 | same saved answers | gemini-3.5-flash-lite, temp 0, `--gold-file experiments/gold_corrections.json` | default | $0 | flash-lite 29/39 (was 22), flash 27/39 (was 18); math fix alone: 25 and 21 |
| *-j1 (12 runs) | 2026-12-12 | 0b6863b+wip | copies of the 12 runs above, from `evaluate` (`bash scripts/rejudge.sh j1`) | 6–7 | same saved answers | gemini-3.5-flash-lite, temp 1, `--judge-votes 3` | default | $0 | no change: 22/39 and 18/39 |
