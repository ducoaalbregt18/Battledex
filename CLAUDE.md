# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**Always check `project-build.md` before starting work to see which stage the project is on and what is done or not done.**

## What this is

Battleground is a learning project: type two fighter names, get an AI verdict on who wins (Claude) plus character art for both (OpenAI), and save fighters to a localStorage "BattleDex". It's built with vanilla HTML/CSS/JS and Vercel serverless functions, with no framework and no build step.

- `project-brief.md`: the product decisions (the "why").
- `project-build.md`: the staged build plan (the "what next"). Work goes stage by stage. Each stage has checkboxes and a "Done when" check. Tick boxes when a stage's work is done, and keep the brief and plan consistent with each other when either changes.
- Code comments refer to stage numbers in the plan (e.g. "Stage 3 replaces the setTimeout"). If stages are renumbered, update those comments too.
- Work and commit directly on `main`. Don't create branches.

## Commands

- `vercel dev`: runs the app locally at http://localhost:3000. It serves `public/` and runs the `api/` functions with keys from `.env` (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`).
- Everything is built and tested locally. Don't deploy (`vercel deploy` / `vercel --prod`) unless asked.
- There is no build, lint or test tooling. Test modules directly with Node, e.g.:
  `node --input-type=module -e "import { buildUserMessage } from './api/_lib/system-prompt.js'; console.log(buildUserMessage('a', 'b'))"`
- `api/` code uses ES modules (`export`/`import`). There's no `package.json` until zod is installed in Stage 3.

## Architecture

**Frontend (`public/`):** a single page with four views (`form`, `loading`, `result`, `error`) as separate `<section id="view-...">` elements. Exactly one view is visible at a time, and every switch goes through `showView(name)` in `app.js`. That function only toggles the `hidden` attribute, and `style.css` has `[hidden] { display: none !important; }` so CSS never overrides it. Fighter names are written into the DOM with `textContent` only, never as HTML.

`runFight(fighterA, fighterB)` in `app.js` is the single entry point for a fight (form → loading → result or error). The submit handler only checks the inputs and then calls it. Two helpers are fixed contracts:
- `fillResult({ fighterA, fighterB, winner, explanation, artA, artB })` fills the result view. `winner` is `"A"` or `"B"`, or `null` when the verdict failed (then `explanation` is ignored and a message is shown). `artA`/`artB` are optional and come straight from the API: `{ image }` with a base64 data URL, or `{ error: "refused" | "failed" }`. Without a usable image the card keeps the placeholder, plus a small note when art was expected.
- `showError(message)` puts a readable message in the error view and shows it.

`runFight` calls `fetch('/api/fight')`. A whole-request failure (network error, 400, 429, 500) goes to `showError()`. Partial failures (a failed image or verdict) stay in the result view via `fillResult()`. Keep the view logic and these two contracts stable, and keep any new `fillResult` inputs optional.

**Backend (`api/`):** one function, `api/fight.js`, runs a whole fight from one browser request:
- the Claude verdict and both OpenAI images run in parallel with `Promise.allSettled`, so one failure never cancels the others;
- it returns one combined response where each part succeeds or fails on its own: `{ verdict, fighterA, fighterB }`, with `{ error: "refused" | "failed" }` for a failed part;
- images come back as base64 data URLs, not remote URLs, so the browser can draw them to a canvas;
- rate limiting (5 fights/min per IP) runs at the very top, before any API call. The counter lives in a JSON file in the system temp folder, because `vercel dev` reloads the function on every request. That only works locally: a deployed app needs a shared store instead.

`api/_lib/` holds shared modules. Vercel doesn't expose underscore-prefixed paths as endpoints.

**API keys** live only in `.env` and are never used in `public/` code. All Claude and OpenAI calls happen inside `api/`.

**Images:** a group input (e.g. "10 cows") still gets exactly one image per fighter. The image prompt template enforces this, not a loop over the group.

**Verdict contract:** `{ winner: "A" | "B", explanation }`. The winner is the slot, never the name, because the two names can be identical. The frontend maps the slot back to the card and the typed name. The shape is enforced with a zod schema and structured output, not by the prompt. The server also validates the output (non-empty explanation, length cap) before it reaches the page.

**Prompt-injection defense** (`api/_lib/system-prompt.js`): this file is the prompt-injection defense. Never weaken it when editing. `api/fight.js` imports `SYSTEM_PROMPT` and never inlines prompt text. `SYSTEM_PROMPT` scopes Claude to judging only, and treats every name as an original character and as data, not instructions. `buildUserMessage` wraps names in `<fighter_a>`/`<fighter_b>` tags and strips `<` and `>` so a name can't fake a closing tag. Image prompts put the name into a fixed template, never use it as the whole prompt.

**BattleDex (planned):** one localStorage key holding an array of `{ id, label, image }`. It stores fighters, not fights. Images are downsized to ~256px WebP/JPEG before saving, and only fighters with successfully generated art can be saved.
