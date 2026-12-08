# AIOS Cloud Video (Kaggle GPU T4) — Wan2.1 text-to-video when the local PC is overloaded.
# Run: kaggle kernels push -p kaggle/wan-cloud  (machine_shape NvidiaTeslaT4, internet ON)
import os, subprocess, sys, time

t_start = time.time()

def log(*a):
    print(f'[{round(time.time()-t_start)}s]', *a, flush=True)

try:
    import diffusers, transformers, accelerate  # noqa
    log('diffusers already available:', diffusers.__version__)
except ImportError:
    log('installing diffusers stack...')
    subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', 'diffusers', 'transformers', 'accelerate', 'imageio[ffmpeg]'], check=True)

import torch
log('torch', torch.__version__, 'cuda:', torch.cuda.is_available())
if torch.cuda.is_available():
    log('GPU:', torch.cuda.get_device_name(0), 'VRAM GB:', round(torch.cuda.get_device_properties(0).total_memory / 1e9, 1))

from diffusers import WanPipeline
from diffusers.utils import export_to_video

MODEL_ID = 'Wan-AI/Wan2.1-T2V-1.3B-Diffusers'
PROMPT = ('A young anime girl in a school uniform happily runs through a blooming cherry blossom park, '
          'pink petals floating in the air around her, tracking camera follows her from the side, '
          'vibrant Japanese anime style, cel shading, joyful dynamic motion, hair flowing with movement')
NEGATIVE = ('Overexposure, static, blurred details, subtitles, paintings, pictures, still, overall gray, '
            'worst quality, low quality, JPEG compression residue, ugly, mutilated, redundant fingers, '
            'poorly painted hands, poorly painted faces, deformed, disfigured, deformed limbs, fused fingers, '
            'cluttered background, three legs, a lot of people in the background, upside down, watermark, text')

log('downloading/loading Wan2.1-1.3B...')
t_load = time.time()
pipe = WanPipeline.from_pretrained(MODEL_ID, torch_dtype=torch.float16, low_cpu_mem_usage=True)
# لا ننقل النموذج كله إلى GPU: على T4 ‏(16GB) ‏pipe.to('cuda') يسبب CUDA OOM قبل أي توليد.
# التفريغ التدريجي ينقل كل مكوّن للكرت عند الحاجة فقط.
pipe.enable_model_cpu_offload()
torch.cuda.empty_cache()
log('loaded in', round(time.time() - t_load, 1), 's')

log('generating video (384x640, 49 frames, 20 steps)...')
t_gen = time.time()
frames = pipe(
    prompt=PROMPT,
    negative_prompt=NEGATIVE,
    height=384, width=640, num_frames=49, num_inference_steps=20,
    guidance_scale=5.0,
    generator=torch.Generator('cuda').manual_seed(1234),
).frames[0]
gen_seconds = round(time.time() - t_gen, 1)
log('generated in', gen_seconds, 's, frames:', len(frames))

out_path = '/kaggle/working/wan-cloud-anime.mp4'
export_to_video(frames, out_path, fps=16)
size_mb = round(os.path.getsize(out_path) / 1048576, 2)
log(f'SAVED {out_path} ({size_mb} MB)')
print(f'AIOS cloud Wan video DONE in {gen_seconds}s, file={out_path}, sizeMB={size_mb}')
