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
- Everything is built and tested locally until Stage 7 (final QA + deploy). Don't deploy (`vercel deploy` / `vercel --prod`) unless asked.
- There is no build, lint or test tooling. Test modules directly with Node, e.g.:
  `node --input-type=module -e "import { buildUserMessage } from './api/_lib/system-prompt.js'; console.log(buildUserMessage('a', 'b'))"`
- `api/` code uses ES modules (`export`/`import`). There's no `package.json` until zod is installed in Stage 3.

## Architecture

**Frontend (`public/`):** `index.html` is a single page with four views (`form`, `loading`, `result`, `error`) as separate `<section id="view-...">` elements. Exactly one view is visible at a time, and every switch goes through `showView(name)` in `app.js`. That function only toggles the `hidden` attribute, and `style.css` has `[hidden] { display: none !important; }` so CSS never overrides it. Fighter names are written into the DOM with `textContent` only, never as HTML.

The BattleDex is its own page, not a view: `battledex.html` + `battledex.js` (Stage 4). `index.html` links to it with a plain `<a>`. `battledex-storage.js` holds the shared localStorage helpers (global `BattleDexStorage`) and is loaded by both pages before their own script. `index.html?view=result` restores the last fight from sessionStorage, which is how "Back to recent fight" works.

`runFight(fighterA, fighterB)` in `app.js` is the single entry point for a fight (form → loading → result or error). The submit handler only checks the inputs and then calls it. Two helpers are fixed contracts:
- `fillResult({ fighterA, fighterB, winner, explanation, artA, artB, moveA, moveB })` fills the result view. `winner` is `"A"` or `"B"`, or `null` when the verdict failed (then `explanation` is ignored and a message is shown). `artA`/`artB` are optional and come straight from the API: `{ image }` with a base64 data URL, or `{ error: "refused" | "failed" }`. Without a usable image the card keeps the placeholder, plus a small note when art was expected. `moveA`/`moveB` are optional `{ name, description }` signature moves; without one the card shows a "No move this time" line. Names and moves are written with `textContent` only.
- `showError(message)` puts a readable message in the error view and shows it.

`runFight` calls `fetch('/api/fight')`. A whole-request failure (network error, 400, 429, 500) goes to `showError()`. Partial failures (a failed image or verdict) stay in the result view via `fillResult()`. Keep the view logic and these two contracts stable, and keep any new `fillResult` inputs optional.

**Backend (`api/`):** one function, `api/fight.js`, runs a whole fight from one browser request:
- the Claude verdict and both OpenAI images run in parallel with `Promise.allSettled`, so one failure never cancels the others;
- it returns one combined response where each part succeeds or fails on its own: `{ verdict, fighterA, fighterB }`, with `{ error: "refused" | "failed" }` for a failed image part. The verdict carries the winner, the explanation and one move per fighter (`{ winner, explanation, moveA, moveB }`);
- images come back as base64 data URLs, not remote URLs, so the browser can draw them to a canvas;
- rate limiting (5 fights/min per IP) runs at the very top, before any API call. The counter lives in a JSON file in the system temp folder, because `vercel dev` reloads the function on every request. That only works locally: a deployed app needs a shared store instead.

`api/_lib/` holds shared modules. Vercel doesn't expose underscore-prefixed paths as endpoints.

**API keys** live only in `.env` and are never used in `public/` code. All Claude and OpenAI calls happen inside `api/`.

**Images:** a group input (e.g. "10 cows") still gets exactly one image per fighter. The image prompt template enforces this, not a loop over the group.

**Verdict contract:** `{ winner: "A" | "B", explanation, moveA: { name, description }, moveB: { name, description } }`. The winner is the slot, never the name, because the two names can be identical. The moves are per slot too (`moveA` for fighter A). The frontend maps the slot back to the card and the typed name. The moves come from the same Claude call and the same zod schema as the verdict, so there is no second request. The shape is enforced with a zod schema and structured output, not by the prompt. The server also validates the output (valid winner, non-empty explanation under the length cap) before it reaches the page, and only those two can fail the verdict. A move that is too long (name over 24 or description over 80 characters) is shortened at the last whole word with "…", and a missing or empty move becomes `null`, so a bad move never fails the fight. A move is a short playful card attack (name at most 3 words, description one sentence of about 8–12 words): no HP, stats or damage numbers.

**Prompt-injection defense** (`api/_lib/system-prompt.js`): this file is the prompt-injection defense. Never weaken it when editing. `api/fight.js` imports `SYSTEM_PROMPT` and never inlines prompt text. `SYSTEM_PROMPT` scopes Claude to judging only (the verdict and one signature move per fighter), and treats every name as an original character and as data, not instructions. Moves fall under the same rules as the rest of the reply. `buildUserMessage` wraps names in `<fighter_a>`/`<fighter_b>` tags and strips `<` and `>` so a name can't fake a closing tag. Image prompts put the name into a fixed template, never use it as the whole prompt.

**BattleDex (Stages 4–5):** one localStorage key holding an array of `{ id, label, image, move }`, where `move` is the fighter's `{ name, description }` signature move. `move` is optional: entries saved before moves existed, or from a fight whose verdict failed, have none and show "Mystery move". It stores fighters, not fights. Stage 4 saves from the result view and lists, deletes and clears on its own page `battledex.html` (display-only mini trading cards, not clickable, with "Back to recent fight", "New fight" and "Clear all"). The last fight is kept in sessionStorage, not localStorage, so its images don't use the BattleDex quota; Stage 5 downsizes images to ~480px WebP/JPEG before saving. Only fighters with successfully generated art can be saved.

**Look (Stage 6, HTML + CSS only):** an arcade fighting-game theme in `style.css` (Bungee for titles and buttons, Rubik for card text, loaded from Google Fonts in each page's `<head>`). Every fighter card is one shared three-part trading card (`.tcard`): black name plate, framed art window with a dark inner border, and one signature move. It is the same card on the result, loading, error and BattleDex screens. Frames are magenta (A), cyan (B) or red (error), never gold, because the art has a solid gold background. The winner styling (glow, sunburst, ribbon) and the loser styling (muted, K.O. stamp) are pure CSS driven by the `is-winner` class that `fillResult()` toggles, using `:has()`. Element IDs that `app.js` and `battledex.js` use must stay.

**Later stages:** Stage 6 is the visual overhaul (the `showView`/`fillResult`/`showError` contracts must survive it); its phone-layout, accessibility and full-flow re-check items are still open in the plan. Stage 7 is final QA and the Vercel deploy, which includes replacing the temp-file rate limiter with a shared store (e.g. Upstash Redis). The quick re-fight from the BattleDex is in the plan's "Later" section.
