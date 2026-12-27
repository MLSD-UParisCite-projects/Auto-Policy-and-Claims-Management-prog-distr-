# AutoInsure frontend

React + TypeScript single-page app for customers, adjusters and admins.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on http://localhost:5173, `/api` proxied to the gateway (`VITE_API_PROXY`, default `http://localhost:8000`) |
| `VITE_MOCK=1 npm run dev` | Same, with every API call answered by the generated MSW mocks (no backend needed) |
| `npm run api` | Regenerates `src/api/generated/` (hooks, Zod schemas, MSW mocks) from `../api-gateway/openapi.json` |
| `npm test` | Unit and page tests (Vitest + MSW) |
| `npm run typecheck` / `npx oxlint` | Type check and lint |
| `docker build -t autoinsure/frontend .` | Production image: nginx (non-root, port 8080) serving `dist/` |

Design tokens live in `src/styles/tokens.css`; translations in `src/i18n/` (French by default, English).
