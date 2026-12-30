# MCP Agent Lab — Web UI

English LTR product UI (interview-facing). Hebrew RTL was rejected for the
product surface: MCP tooling, traces and error text are English, and mixing
directions inside dense technical tables hurts readability. The owner still
gets Hebrew explanations in chat for every PR.

## Why Next.js, not Vite
Suites must run server-side: stdio spawning, auth headers and cost caps
cannot live in the browser. Next.js gives API routes in the same app, which
deploys to Vercel as one unit; Supabase joins later only if run history and
accounts need it. Vite would need a second backend service from day one.

## Design system (UI-1, design A)
Owner chose design A of four options on 2026-12-31: Linear/Vercel dark
precision — sidebar, command bar (⌘K), score cards with progress bars,
runs table. Minimal on-screen text, small clear buttons, no explanatory
copy. Dark only for now; a light theme is a later PR, not a media query
accident. Visible focus, reduced-motion honored. Motion for entrance only,
NumberFlow for scores — from the local UI-library shelf, installed from
npm, never copied from reference clones.

## Run
`npm install && npm run dev` in this folder. `npm run verify` builds the
root suites, typechecks, tests, and builds. Local stdio/private targets:
`LAB_ALLOW_STDIO=1 LAB_ALLOW_PRIVATE=1 npm run dev`.

Live runs: security + reliability stream check-by-check from `/api/run`.
Behavior needs a model key and stays disabled until that PR. History is
localStorage only — Supabase joins if accounts/shared history become real.

## Deploy (Vercel)
1. Import the repo, Root Directory `apps/web`, framework Next.js
   (`vercel.json` pins install/build; the build compiles root `dist` first).
2. Set `LAB_ACCESS_TOKEN` in project env. Without it (or explicit
   `LAB_ALLOW_PUBLIC=1`) production runs fail closed with 503.
3. Deploy. stdio and private targets stay blocked in production by design.

Not yet deployed — owner approval gates the first production deploy.
