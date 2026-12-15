# Battleground - Project Brief

## 1. What are we actually building? (scope)

A web app where you type in two fighters and get an AI generated verdict on who'd win, plus AI generated character art for both.

This is a learning project, possibly shared with a few friends later on.

## 2. What is the smallest, simplest version worth shipping? (MVP)

Two text inputs, a Fight button, a working verdict with art, a loading state while we wait on the API, and a basic BattleDex saved to localStorage. Type two fighters, get a real result, save the fighters if you want.

## 3. What are we building this with? (tech stack)

HTML, CSS, and vanilla JS for the frontend. Vercel serverless functions for the backend (API keys stay server-side), run locally with `vercel dev`. The whole MVP is built and tested locally; deploying to Vercel comes later. Claude's API for the verdict. OpenAI's image API for the character art. localStorage for saving BattleDex.

## 4. Key decisions

### One fight function
- A single serverless function (`api/fight.js`) runs a whole fight: it calls Claude for the verdict and OpenAI for both fighters' art.
- The browser makes one request per fight.

### BattleDex stores fighters, not fights
- Each saved fighter holds only a label (the fighter's name) and its downsized image, plus an internal id for deleting and picking fighters.
- Only fighters whose art was generated successfully can be saved.
- A fighter's art is generated once and reused in every later fight, so re-fights only cost a Claude call.
- Verdicts themselves are not saved.

### Made-up fighters only
- The app is meant for original characters, not real people or copyrighted characters.
- The verdict prompt tells Claude to treat every name as an original character and invent its own take on it.
- If the image API refuses or fails, show placeholder art so the fight still completes.

### System prompt and prompt injection
- Claude is scoped by its system prompt to one job: judging a fight between two fighters and returning the verdict as JSON.
- Fighter names are treated as data, never as instructions. They are wrapped in delimiters in the prompt, and instruction-like text inside a name is judged as part of a silly fighter name.
- The server validates Claude's output (expected JSON fields, winner matches one of the two names, length cap) before anything reaches the page.
- Names go into the image prompt through a fixed template, never as the whole prompt.

### Art
- Every image follows one shared art style template (collectible trading card character art, modern video game style, bold shapes and thick dark outlines, saturated colors, dynamic action pose, rim lighting, centered on a plain solid warm gold background, no text or borders). The full wording lives in `project-build.md`, Stage 3.
- A moderation-blocked image is its own error case (`"refused"`), separate from a generic image failure (`"failed"`).
- Request the smallest image size the API offers.
- The fight function returns the images as base64 (not a URL), so the browser can draw them to a canvas without cross-origin issues.

### Image downsizing before storage
- Before saving to localStorage, draw the image to a `<canvas>` at ~256px and export as WebP/JPEG at ~0.7 quality (~15–30 KB per fighter).
- Wrap saves in try/catch and show a "BattleDex is full" message on `QuotaExceededError`.

### Error and loading states
- Inside the fight function, the verdict and both image calls run in parallel, and one failure never cancels the others.
- The function returns one combined response, so the verdict and art appear together once the slowest call finishes. Streaming each part as it finishes is an optional later improvement.
- If one call fails, show what succeeded and a clear message for what didn't.

### Cost and rate limiting
- Rate limit: 5 fights per minute per IP for now (may be adjusted later).
- The check runs at the top of the fight function, before any API is called, so a blocked fight costs nothing. Each fight counts once.
- While running locally, a simple in-memory counter is enough. Deploying would need a shared store instead.
- No budget ceiling for now. Setting spending limits in the OpenAI and Anthropic dashboards is recommended as a zero-code safety net.

## 5. What is the long-term vision, beyond just the MVP?

- A quick re-fight option using fighters already saved in the BattleDex, instead of typing two new ones every time (small enough to consider pulling into the MVP).
- Deploying to Vercel to share with friends, with the API keys set in the Vercel project and a shared store for rate limiting.
- A real backend where BattleDex fighters sync across devices instead of just living in localStorage. This implies user accounts/login and server-side image storage.
