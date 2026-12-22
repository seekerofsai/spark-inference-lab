"""Download public, pinned weights into a private project directory."""
import hashlib
import json
import pathlib
import subprocess
import urllib.request

MODELS = {"Qwen3-0.6B": "c1899de289a04d12100db370d81485cdf75e47ca",
          "Qwen3-1.7B": "70d244cc86ccca08cf5af4e1e306ecf908b1ad5e"}


def fetch():
    for name, revision in MODELS.items():
        root = pathlib.Path("models", name)
        root.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(f"https://huggingface.co/api/models/Qwen/{name}/revision/{revision}?blobs=true") as f:
            spec = json.load(f)
        assert spec["sha"] == revision
        for item in spec["siblings"]:
            key = item["rfilename"]
            if "/" in key or not key.endswith((".json", ".safetensors", ".txt", "LICENSE")):
                continue
            path = root / key
            tmp = path.with_suffix(".part")
            if not path.exists() or path.stat().st_size != item["size"]:
                subprocess.run(["curl", "-fsSL", "--retry", "4", "-o", str(tmp),
                                f"https://huggingface.co/Qwen/{name}/resolve/{revision}/{key}"], check=True)
                if tmp.stat().st_size != item["size"]:
                    raise ValueError(key)
                tmp.replace(path)
            if "lfs" in item:
                digest = hashlib.sha256()
                with path.open("rb") as src:
                    for chunk in iter(lambda: src.read(2**20), b""):
                        digest.update(chunk)
                if digest.hexdigest() != item["lfs"]["sha256"]:
                    raise ValueError(f"Weight checksum failed for {path}")
            print(path, path.stat().st_size, flush=True)


if __name__ == "__main__":
    fetch()
