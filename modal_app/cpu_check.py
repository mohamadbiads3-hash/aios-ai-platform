"""CPU-only cloud check for AIOS (deploys without a payment method on file)."""

import os
import platform

import modal

app = modal.App("aios-cpu-check")

image = modal.Image.debian_slim(python_version="3.12").pip_install("fastapi[standard]")


@app.function(image=image, timeout=120)
@modal.fastapi_endpoint(method="GET")
def cpu_info():
    mem_kb = 0
    try:
        with open("/proc/meminfo") as fh:
            for line in fh:
                if line.startswith("MemTotal:"):
                    mem_kb = int(line.split()[1])
                    break
    except OSError:
        pass
    # Small real workload on the cloud CPU.
    total = sum(i * i for i in range(2_000_000))
    return {
        "status": "cloud cpu container running",
        "machine": platform.machine(),
        "python": platform.python_version(),
        "cpu_count": os.cpu_count(),
        "ram_gb": round(mem_kb / 1024 / 1024, 2),
        "workload_checksum": total,
    }
