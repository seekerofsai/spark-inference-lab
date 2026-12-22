# DGX Spark results and reservation decision

**Keep prefix caching enabled for stable histories. Test FP8 on representative work before reserving.** The small-first rule lost accuracy and throughput relative to directly running the larger model. Both 1.7B precision modes missed every inventory arithmetic question. Cost parity alone cannot justify replacing the API.

[Raw run](evidence/20261222T020257Z) · [Scored metrics](evidence/metrics.json) · [Cost model outputs](evidence/costs.json) · [Protocol and equations](README.md)

## Measured on GB10

The run began at 02:02:57 UTC on December 22, 2026. NVIDIA's vLLM 26.07 container reported vLLM 0.24.0+092c4842.dev, FlashAttention 2 and the CUTLASS online FP8 kernel. The GPU remained shared with other services. GPU samples include all processes. No service was shut down for isolation.

### Retaining the prefix across turns

| Replay | Cached input / total tokens | Requests with a hit | Requests/s | Exact match |
|---|---:|---:|---:|---:|
| Reset every turn | 0 / 407,520 | 0% | 1.842 | 25% |
| Reset at session start | 304,896 / 407,520 | 75% | 6.224 | 25% |

The average prompt had 8,490 tokens. The **74.82% token hit rate** includes cold first turns. Reuse increased throughput **3.38×** on this workload. Four sessions fit in the same KV cache. Eviction, edited history or a different replica could lower reuse. Only 12 of 48 replayed answers matched in each arm.

### Precision and routing on 64 distinct tasks

| Policy | Correct / 192 | Exact match | Requests/s | Range across 3 runs | Output tokens/s |
|---|---:|---:|---:|---:|---:|
| 1.7B BF16 | 84 | 43.75% | 61.89 | 59.15–64.35 | 193.41 |
| 1.7B FP8 | 84 | 43.75% | 71.77 | 71.63–72.01 | 251.21 |
| 0.6B BF16 | 21 | 10.94% | 262.57 | 253.03–271.81 | 598.99 |
| Small first, then 1.7B | 66 | 34.38% | 51.76 | 49.95–53.10 | 251.00 |

FP8 handled 15.97% more requests/s with the same overall score. Output lengths varied. Three BF16 prompts produced different strings across repeats. No final response hit the 128-token limit. These are paired observations on a small task set, with no claim of quantization equivalence outside that set.

Routing escalated 138/192 requests (71.88%). It recovered most lookup errors but accepted well-formed wrong tool names. The cascade required 3.709 seconds of sequential generation versus 3.102 seconds for BF16 alone. Both stages contribute to output tokens/s. Requests/s is the better comparison here.

### Run selection

The [pilot](pilot/evidence/metrics.json) truncated 67 BF16 answers at 16 tokens. A second development run raised the cap and clarified the format but had one repeated dispatch prompt. The final run used unique order identifiers for all dispatch prompts and repeated all arms. The prior run showed a 49% FP8 gain. The difference illustrates sensitivity to task wording, response length, batch scheduling and the shared environment. The workbook uses only the final run. During Python interpreter shutdown the small-model log recorded a PyTorch cleanup UnicodeDecodeError after completing all responses. All processes exited with status zero and all trace checks passed.

## Modeled cost thresholds

For **one reserved GB10** using 1.7B BF16 on both workloads, the table gives parity as a share of all paid time and the first whole monthly request count with positive savings. Rates are rounded here. The workbook uses the unrounded values.

| Traffic | Ceiling | Astra parity | First cheaper count | Sol parity | First cheaper count |
|---|---:|---:|---:|---:|---:|
| Steady | 80.00% | 0.2303% | 197,756 | 0.9217% | 791,315 |
| Bursty | 13.33% | 0.2299% | 121,518 | 0.9198% | 486,249 |
| Batch | 47.50% | 0.4803% | 183,409 | 1.9226% | 734,198 |

[Sayob's dedicated GB10](https://www.sayob.com/pricing/) lists €350 per month before tax. Assumed conversion at $1.10 per euro plus $300 of monthly support gives $685 fixed. Each busy GPU hour adds an illustrative $0.05. [OpenAI prices](https://developers.openai.com/api/docs/pricing) cover GPT-6.3 Astra and GPT-6.2 Sol, with half-price Batch and 30-minute cache writes. No API was called. The model uses the same token counts as the BF16 replay, including about three output tokens per request. Real reasoning token bills may differ substantially.

All three profiles assume 10% long agent turns and 90% short tasks. Steady retains all local session prefixes and assumes API reads on 70% of agent input. Bursty retains half locally, assumes 35% reads and reserves for 6× peaks. Fewer API hits explain the lower bursty break-even volume. Batch assumes independent jobs in half the month with no cache reuse. The remaining assumptions are in [pricing.json](pricing.json).

At one million monthly requests, the modeled GB10 costs $685–686. Sol costs about $866 steady, $1,409 bursty or $934 batch. This narrow steady savings margin could disappear with extra support time or retries. Full batches at low arrival rates may require queuing. Validate observed batch fill, acceptable latency, effective API token charges and task success before treating any threshold as actionable.
