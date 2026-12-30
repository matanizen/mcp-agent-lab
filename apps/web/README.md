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
`npm install && npm run dev` in this folder. `npm run verify` typechecks,
tests target validation, and builds.

UI-1 is a shell: mock data is labeled MOCK DATA, no server is contacted.
