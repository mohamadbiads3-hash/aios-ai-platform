"""AIOS cloud models on Modal.

Two verification endpoints (cheapest T4 vs strongest H100) plus a real
inference endpoint running Qwen2.5-3B-Instruct on a T4 GPU.
Deploy:  modal deploy modal_app/app.py
Call:    modal run modal_app/app.py::gpu_info
         modal run modal_app/app.py::infer --prompt "Explain photosynthesis in one sentence"
"""

import modal

app = modal.App("aios-models")

image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("torch", "transformers", "accelerate", "fastapi[standard]")
)

MODEL_ID = "Qwen/Qwen2.5-3B-Instruct"


def _gpu_report():
    import torch

    props = torch.cuda.get_device_properties(0)
    x = torch.randn(4096, 4096, device="cuda")
    y = x @ x
    torch.cuda.synchronize()
    return {
        "gpu": props.name,
        "vram_gb": round(props.total_memory / 1e9, 1),
        "torch": torch.__version__,
        "cuda_available": torch.cuda.is_available(),
        "matmul_ok": bool(torch.isfinite(y).all()),
        "device_index": torch.cuda.current_device(),
    }


@app.function(image=image, gpu="T4", timeout=300)
@modal.fastapi_endpoint(method="GET")
def gpu_info():
    """Cheapest GPU check (T4 16GB)."""
    return _gpu_report()


@app.function(image=image, gpu="H100", timeout=300)
@modal.fastapi_endpoint(method="GET")
def gpu_info_h100():
    """Strongest GPU check (H100) — billed per second while running."""
    return _gpu_report()


@app.function(image=image, gpu="T4", timeout=900)
@modal.fastapi_endpoint(method="POST")
def infer(payload: dict):
    """Run Qwen2.5-3B-Instruct inference. Body: {"prompt": "...", "max_new_tokens": 80}"""
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer

    prompt = str((payload or {}).get("prompt") or "Explain photosynthesis in one sentence.")
    max_new_tokens = int((payload or {}).get("max_new_tokens") or 80)

    tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
    model = AutoModelForCausalLM.from_pretrained(
        MODEL_ID, torch_dtype=torch.float16, device_map="cuda"
    )
    messages = [{"role": "user", "content": prompt}]
    text = tokenizer.apply_chat_template(
        messages, tokenize=False, add_generation_prompt=True
    )
    inputs = tokenizer(text, return_tensors="pt").to("cuda")
    with torch.no_grad():
        output = model.generate(
            **inputs, max_new_tokens=max_new_tokens, do_sample=False, pad_token_id=tokenizer.eos_token_id
        )
    answer = tokenizer.decode(
        output[0][inputs["input_ids"].shape[1]:], skip_special_tokens=True
    ).strip()
    return {
        "model": MODEL_ID,
        "gpu": torch.cuda.get_device_name(0),
        "prompt": prompt,
        "answer": answer,
    }
