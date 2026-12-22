#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
image=nvcr.io/nvidia/vllm:26.07-py3
out=runs/$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p runs
mkdir "$out"
echo "$out"
docker image inspect --format '{{.Id}}' "$image" > "$out/image.txt"
sha256sum bench.py suite.py fetch.py run.sh > "$out/files.sha256"
nvidia-smi --query-gpu=timestamp,name,driver_version,utilization.gpu,power.draw,temperature.gpu,clocks.sm --format=csv -l 2 > "$out/gpu.csv" &
monitor=$!
trap 'kill "$monitor" || true' EXIT
for arm in small base fp8; do
    docker run --rm --network none --gpus all --shm-size=2g --user "$(id -u):$(id -g)" \
        -e HOME=/tmp -e HF_HUB_OFFLINE=1 -e VLLM_NO_USAGE_STATS=1 -e OMP_NUM_THREADS=4 \
        -v "$PWD:/lab:ro" -v "$PWD/$out:/results" -w /lab --entrypoint python "$image" \
        -u bench.py "$arm" /results > "$out/$arm.log" 2>&1 || { tail -60 "$out/$arm.log"; exit 1; }
    echo "$arm complete"
done
touch "$out/complete"
