# AI Operating System (AIOS)

An Arabic/English AI platform in a single workspace: smart chat with live web
research, an AI app builder, an education center with interactive exams, PC
control through a local bridge, a 20-tool local toolkit, and support for local
(Ollama/ComfyUI) and cloud models.

Live demo: https://mohamad-aios-platform-gamma.vercel.app/
Repository: https://github.com/mohamadbiads3-hash/aios-ai-platform

Maintainer: Mohamadbiadsy

## Features

- **Chat & web research** — multi-source live answers (time, weather,
  currency, news, Wikipedia, academic sources) and reading real content from
  pasted URLs through a guarded server proxy.
- **App Builder** — generate multi-file web apps with a sandboxed live
  preview, quality gate and extended audit, snapshots/undo, ZIP and
  deploy-bundle export, and build-from-reference-URL support.
- **Education** — interactive quizzes and printable/downloadable exams
  (math/geometry with drawn labeled shapes, up to 100 questions), flashcards
  with spaced repetition, slides with presenter notes, mind maps, charts,
  timelines, reports — and AI video generation (generated scenes with
  cinematic camera motion recorded locally to WebM, no key required).
- **PC Control** — mouse-first screen control through a local bridge
  (screenshots, UIA clicks, window management, macros, emergency stop).
- **Local models** — device-aware Ollama/ComfyUI integration that fits models
  to your RAM/VRAM/CPU and frees memory before large models load.
- **Platform** — command palette, shortcuts, backup/restore, PIN lock, PWA,
  hidden owner console, and a browser-local toolkit (passwords, SHA, JSON/CSV
  tools, regex, diff, colors/WCAG, converters, calculators, and more).

## Quick start

```bash
npm ci
npm run dev:full   # Vite on http://127.0.0.1:5173 + Express API on http://127.0.0.1:8787
```

Production build:

```bash
npm run build
npm start          # serves dist/ and the API on PORT (default 8787)
```

Configuration uses placeholder examples only: `.env.example` (client-safe
values) and `.env.server.example` (server-only secrets). Never commit real
keys; provider/server secrets belong in server environment variables, never
in browser code.

## Model integrations

- **Ollama (local):** models run on your machine without provider fees;
  optional local image generation through ComfyUI on port 8188.
- **Cloud models:** routed through the app server; credentials stay
  server-side. Personal provider keys are held in page memory and sent per
  request; the server does not persist or log them.
- **PC bridge (local only):** the optional control bridge runs on the user's
  own machine with a per-session token; it is never hosted in the cloud.

## Deployment

- **Vercel:** the project deploys as a Vite build plus serverless functions
  under `api/` (see `vercel.json`).
- **Docker:** a ready-made bundle lives in `deploy/` (multi-stage Dockerfile,
  docker-compose, Arabic hosting guide). One container serves the built
  frontend and the Express API on a single port.

## License

MIT — see [LICENSE](LICENSE).
