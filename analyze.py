"""Audit paired prompt identities, score exactly and pool service time."""
import hashlib
import json
from pathlib import Path
import sys
from statistics import mean

from suite import escalate, tasks, turns
from bench import WIDTH, REPEATS
from fetch import MODELS


def summarize(folder):
    if not (folder / "complete").exists():
        raise ValueError("Incomplete run")
    for line in (folder / "files.sha256").read_text().splitlines():
        digest, name = line.split()
        if name in ("suite.py", "bench.py", "fetch.py", "run.sh"):
            if hashlib.sha256(Path(__file__).with_name(name).read_bytes()).hexdigest() != digest:
                raise ValueError(f"{name} differs from benchmark")
    data = {}
    for arm in ["small", "base", "fp8"]:
        m = json.loads((folder / f"{arm}.json").read_text())
        if m["revision"] != MODELS[m["config"]["model"].split("/")[-1]]:
            raise ValueError("Revision mismatch")
        for line in (folder / f"{arm}.jsonl").read_text().splitlines():
            row = json.loads(line)
            key = arm, row["test"], row["repeat"], row["batch"]
            if key in data or row["seconds"] <= 0:
                raise ValueError(key)
            data[key] = row

    bank = tasks()
    truth = {x["id"]: x["gold"] for x in bank}
    truth.update({f"{i}-{t}": gold for i in range(4) for t, (_, gold) in enumerate(turns(i))})
    hashes, scores = {}, {}

    def take(arm, test, r, b, keys):
        row = data.pop((arm, test, r, b))
        if [s["id"] for s in row["samples"]] != keys:
            raise ValueError("Wrong sample order")
        for s in row["samples"]:
            if hashes.setdefault(s["id"], s["prompt_hash"]) != s["prompt_hash"]:
                raise ValueError(f"Different prompt for {s['id']}")
            if not 0 <= s["cached"] <= s["tokens"]:
                raise ValueError("Invalid token counters")
        return row

    for r in range(REPEATS):
        for b in range(0, len(bank), WIDTH):
            keys = [x["id"] for x in bank[b:b+WIDTH]]
            arms = {a: take(a, "suite", r, b, keys) for a in ("base", "fp8", "small")}
            sm = arms["small"]
            pick = [s["id"] for s in sm["samples"] if escalate(s["id"].split("-")[0], s["answer"])]
            fb = take("base", "fallback", r, b, pick) if pick else dict(samples=[], seconds=0)
            overrides = {s["id"]: s for s in fb["samples"]}
            arms["route"] = dict(repeat=r, seconds=sm["seconds"]+fb["seconds"],
                                 samples=[overrides.get(s["id"], s) for s in sm["samples"]],
                                 work=sm["samples"]+fb["samples"], escalated=len(pick))
            for a, row in arms.items():
                scores.setdefault(a, []).append(row)
        for test in ("cold", "reuse"):
            for t in range(4):
                row = take("base", test, r, t, [f"{i}-{t}" for i in range(4)])
                scores.setdefault(test, []).append(row)
    if data:
        raise ValueError("Unexpected records")

    out = {}
    for name, batches in scores.items():
        samples = [s for row in batches for s in row["samples"]]
        work = [s for row in batches for s in row.get("work", row["samples"])]
        n = len(samples)
        seconds = sum(row["seconds"] for row in batches)
        totals = {k: sum(s[k] for s in work) for k in ("tokens", "generated", "cached")}
        ids = {s["id"] for s in samples}
        correct = [s["answer"] == truth[s["id"]] for s in samples]
        out[name] = dict(n=n, unique=len({s["prompt_hash"] for s in samples}), seconds=seconds, **totals,
                         correct=sum(correct), accuracy=mean(correct),
                         hit=totals["cached"]/totals["tokens"],
                         request_hit=mean(s["cached"] > 0 for s in work),
                         escalated=sum(row.get("escalated", 0) for row in batches),
                         truncated=sum(s["reason"] == "length" for s in samples),
                         unstable=sum(len({s["answer"] for s in samples if s["id"] == key}) > 1 for key in ids),
                         requests_s=n/seconds, output_s=totals["generated"]/seconds,
                         by_repeat_rps=[sum(len(row["samples"]) for row in batches if row["repeat"] == i)
                                        / sum(row["seconds"] for row in batches if row["repeat"] == i)
                                        for i in range(REPEATS)],
                         by_task={kind: mean(ok for ok, s in zip(correct, samples)
                                             if s["id"].startswith(kind+"-"))
                                  for kind in sorted({x["kind"] for x in bank})} if name not in ("cold","reuse") else {})
    return out


if __name__ == "__main__":
    print(json.dumps(summarize(Path(sys.argv[1])), indent=2))
