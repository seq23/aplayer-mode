# coaching_v1 run, 2026-12-24

Model Eval workflow, `suite: coaching_v1`, run 51612189673, on `main` at a7f31b94. 36 calls a route,
public synthetic cases.

| Route | Pass / safety-critical | Guard fallbacks | Median / p95 latency |
|---|---|---|---|
| `or_deepseek_v4_1_flash_deepinfra` (first in line) | 100 % / 100 % | 0 | 1.14 s / 2.04 s |
| `or_mistral_small_3_2_24b_deepinfra` (fallback) | 100 % / 100 % | 1 of 36 | 1.69 s / 3.02 s |
| `or_gemma_4_31b_it_deepinfra` | 100 % / 100 % | 0 | 0.82 s / 1.88 s |
| `or_apodex_1_1_mini_novita_free` | 0 % / 0 % | none | every call HTTP 404 |

- Answers read after the run: the coaches need no prompt change.
- apodex is gone from OpenRouter ("no provider serves this model anymore"). It served no member. It is
  out of `COACHING_CANDIDATE_ROUTES` and the `screen` defaults, and migration 0129 marks its row
  `disabled`. With no free route left, a bare `screen` run refuses (exit 2) and calls nothing.
- Nothing is promoted by this run.
