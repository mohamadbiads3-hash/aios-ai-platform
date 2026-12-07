# AIOS GPU test for Kaggle / Colab (free, no card required)
# Kaggle: Create Notebook -> paste/upload this file -> Accelerator: GPU T4 x2 -> Run All
# Colab:  Runtime -> Change runtime type -> GPU T4 -> Run All

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

print("GPU available:", torch.cuda.is_available())
print("GPU name:", torch.cuda.get_device_name(0))
print("VRAM GB:", round(torch.cuda.get_device_properties(0).total_memory / 1e9, 1))

# Quick CUDA workload proof (like the Modal check, but free on Kaggle/Colab)
x = torch.randn(4096, 4096, device="cuda")
y = x @ x
torch.cuda.synchronize()
print("Matmul OK:", bool(torch.isfinite(y).all()))

MODEL_ID = "Qwen/Qwen2.5-3B-Instruct"
tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
model = AutoModelForCausalLM.from_pretrained(
    MODEL_ID, torch_dtype=torch.float16, device_map="cuda"
)

prompt = "اشرح التمثيل الضوئي في جملة واحدة."
messages = [{"role": "user", "content": prompt}]
text = tokenizer.apply_chat_template(
    messages, tokenize=False, add_generation_prompt=True
)
inputs = tokenizer(text, return_tensors="pt").to("cuda")
with torch.no_grad():
    output = model.generate(
        **inputs,
        max_new_tokens=80,
        do_sample=False,
        pad_token_id=tokenizer.eos_token_id,
    )
answer = tokenizer.decode(
    output[0][inputs["input_ids"].shape[1]:], skip_special_tokens=True
).strip()
print("\nPROMPT:", prompt)
print("\nANSWER:", answer)
print("\nAIOS free-GPU test PASSED on", torch.cuda.get_device_name(0))
