# DGX Spark inference economics

This repository pairs a controlled vLLM replay on NVIDIA GB10 with an [editable Excel model](outputs/01a29b64-9f9e-70f0-a0c4-f6b4fb20a010/inference-economics.xlsx). Use [the run report](REPORT.md) for measured outcomes and limitations. No paid API calls or reservations are needed. API quality and latency remain untested.

## Reproduce the experiment

On a DGX Spark with Docker, NVIDIA Container Toolkit, curl, Python 3.10+ and access to the NVIDIA image, run the following from this directory. The pinned image was already present on the test host. If absent, first run `docker pull nvcr.io/nvidia/vllm:26.07-py3`.

```sh
python3 fetch.py
bash run.sh
# Use the directory printed by run.sh, for example
python3 analyze.py runs/20261222T020257Z > metrics.json
python3 economics.py metrics.json > costs.json
```

The download uses two public [Qwen3-0.6B](https://huggingface.co/Qwen/Qwen3-0.6B) and [Qwen3-1.7B](https://huggingface.co/Qwen/Qwen3-1.7B) revisions and verifies the LFS digests. Allow about 6 GB for weights in addition to the image. Only the benchmark container is started. It has no network access, mounts the code and weights read-only, and writes to its own run directory. The script samples device utilization, board power, temperature and SM clock every two seconds. Run on an otherwise idle GPU for confirmation. Check the local image ID against the run manifest before comparing across hosts.

To audit the included run without a GPU, use the following.

```sh
python3 analyze.py evidence/20261222T020257Z
python3 economics.py evidence/metrics.json
python3 -m unittest -v
```

Raw traces contain batch time, prompt ID, token hash, input, generated and cached token counts, stop reason and exact decoded answer. The pinned code regenerates prompts and labels. Analysis checks the completion marker, source checksums, revisions, batch membership, prompt identity across arms and fallback selection. Archive code alongside results whenever changing the workload. Keep the published evidence intact when generating a new run.

## Controls and interpretation

- **Engine.** One vLLM process at a time in small, BF16 and FP8 order. Greedy decoding with seed 311, thinking disabled, up to 128 output tokens, eager mode, 6 GiB KV cache, 12,288 context limit and 8,192 batched tokens. Each engine warms up on one batch of each prompt shape. Wall time surrounds synchronous `generate` on token IDs. Loading, tokenization, cache resets, networking and queue delays are outside the timer. Throughput divides total requests or generated tokens by total elapsed batch time. It is an offline capacity estimate at these batch sizes.
- **Cache.** Four synthetic warehouse sessions each replay four turns about a 400-row inventory tool export. Each turn runs as a batch of four. Both arms use identical token sequences and fixed prior assistant messages. Cold clears KV before every turn. Warm clears only before turn one. Arm order alternates across three repetitions. Token hit rate is total cached input divided by all input, including the first turn. Request hit rate counts calls with any reuse. Shared system tokens within short batches can produce hits even after a reset.
- **Quantization.** One revision of Qwen3-1.7B, same eight-wide batches, same KV precision and identical prompts. FP8 uses vLLM online quantization. Check the kernel in `fp8.log`. A deterministic generator creates 16 items each for ledger lookup, tool selection, inventory arithmetic and conditional sums. Exact, case-sensitive equality after outer whitespace trimming gives credit. No reasoning or partial credit. The three repetitions test stability and timing, not 192 independent questions. A deterministic suite can still have differing GPU outputs. Compare exact matches, request throughput, generated tokens/s and finish reasons together.
- **Routing.** Send all short requests to Qwen3-0.6B first. Escalate all arithmetic tasks or malformed lookup/tool outputs to BF16 1.7B. A well-formed but incorrect answer can pass. The policy never sees labels. For each original batch the engine runs the actual selected subset, then analysis replaces only those answers and adds both generation times. This estimates sequential service demand assuming resident models. It omits switching, dispatch and network overhead. It is not a live two-model latency measurement.
- **Scope.** All policies keep long requests on BF16 1.7B. Small synthetic prompts test specific behaviors. Results cannot establish equivalence to a frontier model. Benchmark the actual traffic mix, production concurrency and required success rate before committing spend.

## Spreadsheet and calculation

Open **Summary** for BF16 parity and the first strictly cheaper whole-request count. Edit yellow cells on **Inputs**. **Economics** computes the workload blends. **Policies** compares the alternative short-task engines at fixed API token demand. **Evidence** carries raw denominators and quality results. All workloads represent alternative uses of the same reservation. Do not sum them.

The model uses [Sayob's monthly Spark Single rental](https://www.sayob.com/pricing/) excluding VAT, an illustrative USD/EUR conversion, and [OpenAI's short-context standard and batch tariffs](https://developers.openai.com/api/docs/pricing). Rate vectors in `pricing.json` are ordinary input, cached read, 30-minute write and output per million tokens. Rates and discounts can change. API token multipliers, cache reads and writes are assumptions. The API uses the BF16 trace for token lengths across policies. Count extra reasoning or tokenizer differences when replacing those estimates with billing data.

For a fixed fleet, let F be monthly rental plus operations, s be seconds per request, H be paid GPU hours across the fleet, v be variable dollars per busy hour and p be API dollars per request.

```text
s = agent_share × (retention × warm_seconds + (1 − retention) × cold_seconds)
    + (1 − agent_share) × short_seconds
full capacity C = 3600 × H / s
service ceiling L = window × (1 − headroom) / peak_to_mean
local variable cost q = v × s / 3600
monthly build cost = F + N × q
monthly buy cost  = N × p
equality N* = F / (p − q)
utilization at equality = N* / C
first cheaper volume = floor(N*) + 1, provided it fits within floor(C × L)
```

For p ≤ q, no volume beats the API. At the ceiling a tie still yields no strictly cheaper volume. Over-capacity demand needs more reservations or a new overflow policy. The model does not silently add GPUs. Peak ratio is within the service window. Utilization is productive batch time divided by paid time, independent of hardware SM occupancy. The profiles approximate demand and batchability analytically. They are not production arrival traces. Equal API caching and batch fill should be verified experimentally. A larger peak alone reduces feasibility without changing the unconstrained equality.

## Refresh the output

The packaged XLSX works in Excel without any code. For a new run, update the measurements on Evidence or regenerate with Node.js and `@oai/artifact-tool` available from the Codex spreadsheet runtime. Use the same JSON keys and ordering. The optional `SKILL` environment variable points to the spreadsheet skill folder for native formatting and validation. The independent verifier assumes the supplied baseline pricing for its boundary tests.

```sh
node workbook.mjs evidence/metrics.json report.xlsx
bash format.sh report.xlsx
node verify.mjs report.xlsx evidence/metrics.json
```

Use `python3 economics.py` for a standard-library calculation independent of the workbook. The verifier compares all 24 policy and API combinations and tests missing costs, zero demand, a zero batch rate, cost increases, invalid cache shares and an infeasible peak. The published run and a preliminary 16-token pilot are separate. Pilot results never enter the distributed spreadsheet.
