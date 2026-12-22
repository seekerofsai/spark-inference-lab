"""One isolated offline engine per process. Time vLLM.generate including scheduling."""
import argparse
import hashlib
import json
from pathlib import Path
import time

from fetch import MODELS
from suite import tasks, turns, escalate

REPEATS = 3
WIDTH = 8


def main():
    import torch
    import vllm
    p = argparse.ArgumentParser()
    p.add_argument("arm", choices=["small", "base", "fp8"])
    p.add_argument("directory", type=Path)
    args = p.parse_args()
    arm, folder = args.arm, args.directory
    model = "Qwen3-0.6B" if arm == "small" else "Qwen3-1.7B"
    config = dict(model="models/" + model, dtype="bfloat16", seed=311, gpu_memory_utilization=0.15,
                  quantization="fp8" if arm == "fp8" else None,
                  max_model_len=12288, max_num_seqs=WIDTH, max_num_batched_tokens=8192,
                  kv_cache_memory_bytes=6 * 1024**3, enable_prefix_caching=True,
                  enforce_eager=True, generation_config="vllm")
    llm = vllm.LLM(**config)
    tk = llm.get_tokenizer()
    meta = dict(config=config, revision=MODELS[model], vllm=vllm.__version__,
                torch=torch.__version__, gpu=torch.cuda.get_device_name(0), repeats=REPEATS)
    (folder / f"{arm}.json").write_text(json.dumps(meta, indent=2))
    params = vllm.SamplingParams(temperature=0, max_tokens=128, seed=311)

    def encode(messages):
        text = tk.apply_chat_template(messages, tokenize=False, enable_thinking=False,
                                      add_generation_prompt=True)
        return dict(prompt_token_ids=tk.encode(text, add_special_tokens=False))

    bank = tasks()
    prompts = {x["id"]: encode([dict(role="system", content="You are an automated tool. The response must be exactly one integer or one tool name, with no other text."),
                                dict(role="user", content=x["question"] + (" Reply with just one tool name." if x["kind"] == "dispatch" else " Output only the final integer. Do not show any calculations."))]) for x in bank}
    agents = [list(turns(i)) for i in range(4)]
    replay = [[encode(seq[t][0]) for seq in agents] for t in range(4)]
    assert 8000 <= len(replay[0][0]["prompt_token_ids"]) < 12000, len(replay[0][0]["prompt_token_ids"])
    for group in [list(prompts.values())[:WIDTH], replay[0]]:
        llm.generate(group, params, use_tqdm=False)
    stream = (folder / f"{arm}.jsonl").open("w")

    def run(group, ids, test, iteration, batch, reset=True):
        if reset:
            llm.reset_prefix_cache()
        start = time.perf_counter()
        out = llm.generate(group, params, use_tqdm=False)
        elapsed = time.perf_counter() - start
        samples = []
        for key, resp in zip(ids, out, strict=True):
            pred = resp.outputs[0]
            ids_in = resp.prompt_token_ids
            samples.append(dict(id=key, answer=pred.text.strip(), reason=pred.finish_reason,
                                prompt_hash=hashlib.sha256(str(ids_in).encode()).hexdigest(),
                                tokens=len(ids_in), cached=resp.num_cached_tokens,
                                generated=len(pred.token_ids)))
        if reset and test in {"cold", "reuse"}:
            assert all(s["cached"] == 0 for s in samples), samples
        print(json.dumps(dict(test=test, repeat=iteration, batch=batch, seconds=elapsed,
                              samples=samples)), file=stream, flush=True)

    if arm == "base":
        small = [json.loads(line) for line in (folder / "small.jsonl").read_text().splitlines()]
    for r in range(REPEATS):
        for b in range(0, len(bank), WIDTH):
            keys = [x["id"] for x in bank[b:b+WIDTH]]
            run([prompts[k] for k in keys], keys, "suite", r, b)
            if arm == "base":
                first = next(rec["samples"] for rec in small if rec["batch"] == b and rec["repeat"] == r)
                selected = [s["id"] for s in first if escalate(s["id"].split("-")[0], s["answer"])]
                if selected:
                    run([prompts[k] for k in selected], selected, "fallback", r, b)
        print(arm, "suite", r, flush=True)
        if arm == "base":
            for test in (["cold", "reuse"] if r % 2 == 0 else ["reuse", "cold"]):
                for t in range(4):
                    run(replay[t], [f"{i}-{t}" for i in range(4)], test, r, t,
                        test == "cold" or t == 0)
                print(arm, test, r, flush=True)
    stream.close()


if __name__ == "__main__":
    main()
