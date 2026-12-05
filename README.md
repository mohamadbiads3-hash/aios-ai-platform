# AI Operating System

React/Vite application source with an Express backend for model requests.

## Model integrations

- **Manus models:** requested through the server-side Manus gateway in a supported deployment. Server credentials are not exposed to browser code.
- **Ollama:** local models run through the user's local Ollama service without provider usage fees.
- **Personal-key providers:** OpenRouter, Groq and Gemini are routed through fixed server-side provider adapters. Keys are held temporarily in page memory and sent to the app server per request; the server does not persist or log them.

The unused legacy Whacka AI client, its unused knowledge-base client, and the old named-action mechanism have been removed. There are no active model calls to the legacy platform AI endpoint. Cloud vision and image generation are explicitly unavailable in this integration; they do not silently fall back to unrelated services.

## Build and run

Install dependencies with `npm ci`. Run the frontend and backend together with `npm run dev:full`, or build the frontend with `npm run build` and start the server with `npm start`. Server configuration is documented in [`SERVER-SETUP.md`](SERVER-SETUP.md); `.env.server.example` contains placeholders only.

## Remaining platform dependencies

This cleanup is limited to the old **AI/model** integration; it is not a full migration away from the original app platform. Existing sign-in, database, file storage, payments, team, notifications and related features still use platform-specific services and configuration (including the variables shown in `.env.example`). Removing those services without replacing them with a compatible identity provider, database and storage backend would break core application features. Do not deploy the Manus gateway until a supported hosting platform and a verified JWT/JWKS identity contract are configured.

The app's runtime records and uploaded files are not part of this source archive.
