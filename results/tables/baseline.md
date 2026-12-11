# Phase 1 baselines

Setup: Supermemory search (10 results, default settings), LongMemEval-S. Answer temp 0.7, 3 seeds each. Judge `gemini-3.5-flash-lite` at temp 0 for every run. Both models read the **same saved search results**, so only the answer model differs.

- **Original 7:** `experiments/subset.json` (random picks, all 6 categories)
- **Failed 6:** `experiments/subset_failed.json` (taken from Supermemory's own published misses)

## Accuracy per seed

| Subset | flash-lite (s1 / s2 / s3) | flash (s1 / s2 / s3) |
|---|---|---|
| Original 7 | 6 / 7 / 7 (95%) | 6 / 6 / 6 (86%) |
| Failed 6 | 1 / 0 / 1 (11%) | 0 / 0 / 0 (0%) |

## Per category (correct / attempts, 3 seeds, both subsets pooled)

| Model | SSU | SSA | SSP | KU | TR | MS |
|---|---|---|---|---|---|---|
| gemini-3.5-flash-lite | 3/3 | 3/3 | 3/3 | 3/9 | 6/12 | 4/9 |
| gemini-3.5-flash | 3/3 | 3/3 | 3/3 | 3/9 | 6/12 | **0/9** |
| *Supermemory report, gpt-4o* | 97 | 100 | 95 | 100 | 95 | 96 |
| *Supermemory report, gpt-5* | 97.1 | 100 | 76.7 | 87.2 | 81.2 | 75.2 |

Our category numbers are **not comparable in level** to the report: 1–3 questions per category, and 6 of the 13 were chosen *because* Supermemory fails them. Compare the pattern, not the percentages.

## Per question (✓/✗ per seed)

| Question | Type | flash-lite | flash |
|---|---|---|---|
| d24813b1 | SSP | ✓✓✓ | ✓✓✓ |
| 15745da0 | SSU | ✓✓✓ | ✓✓✓ |
| gpt4_2f8be40d | MS | ✗✓✓ | ✗✗✗ |
| gpt4_483dd43c | TR | ✓✓✓ | ✓✓✓ |
| c7dc5443 | KU | ✓✓✓ | ✓✓✓ |
| b46e15ed | TR | ✓✓✓ | ✓✓✓ |
| 5809eb10 | SSA | ✓✓✓ | ✓✓✓ |
| 7024f17c | MS | ✓✗✓ | ✗✗✗ |
| a2f3aa27 | KU | ✗✗✗ | ✗✗✗ |
| a3838d2b | TR | ✗✗✗ | ✗✗✗ |
| 07741c44 | KU | ✗✗✗ | ✗✗✗ |
| 7405e8b1 | MS | ✗✗✗ | ✗✗✗ |
| 370a8ff4 | TR | ✗✗✗ | ✗✗✗ |

## Notes

- **The stronger model is worse on multi-session (0/9 vs 4/9).** On `gpt4_2f8be40d` ("how many weddings this year?", gold 3), `flash` answers **4** on every seed, adding an extra wedding, while `flash-lite` gets 3 on two seeds. This matches the report's pattern: MS drops the most when the answer model changes (96 → 75).
- **The 5 failed questions that fail on every seed for both models** (`a2f3aa27`, `a3838d2b`, `07741c44`, `7405e8b1`, `370a8ff4`) are the core cases for Phase 2.
- **The `flash-lite` "passes" on `7024f17c` are likely judge errors** (to check in Phase 2).
