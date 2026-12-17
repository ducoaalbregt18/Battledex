// Battleground - runs one fight from one browser request.
// Rate limit → input checks → Claude verdict (winner, explanation, one move per
// fighter) + one OpenAI image per fighter, all running in parallel and returned
// as one combined response.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { SYSTEM_PROMPT, buildUserMessage } from './_lib/system-prompt.js';

// Claude Sonnet 5.5, at low effort (see judgeFight) to keep verdicts quick.
const MODEL = 'claude-sonnet-5-5';

const MAX_NAME_LENGTH = 40; // same limit as the form in public/app.js
const MAX_EXPLANATION_LENGTH = 600; // fits 2–4 sentences
const MAX_MOVE_NAME_LENGTH = 24; // at most 3 short words
const MAX_MOVE_DESCRIPTION_LENGTH = 80; // one short funny sentence (8–12 words)

// Image model: the fast one. Square, at the smallest size the docs allow for
// custom sizes (both sides a multiple of 16, at least 655,360 pixels total).
// If OpenAI ever rejects this size, 1024x1024 is the standard fallback.
const IMAGE_MODEL = 'gpt-image-2.6-flare';
const IMAGE_SIZE = '816x816';
const IMAGE_QUALITY = 'low';
const IMAGE_FORMAT = 'webp'; // far smaller than png, so the response stays light
const IMAGE_COMPRESSION = 85;
const IMAGE_TIMEOUT_MS = 120_000;

// The shared art style. Every image the app creates includes this, so the
// whole BattleDex looks like one set of cards.
const ART_STYLE =
  'Collectible trading card character art in a modern video game style. ' +
  'Bold clean shapes, thick dark outlines, rich saturated colors, heroic dynamic action pose, dramatic rim lighting. ' +
  'Centered, filling most of the frame, isolated on a plain solid warm gold background with no scenery. ' +
  'Absolutely no text, words, letters, numbers, logos, watermarks, UI elements, borders, or frames of any kind. ' +
  'Illustration only, nothing else on canvas.';

const RATE_LIMIT = 5; // fights...
const RATE_WINDOW_MS = 60_000; // ...per minute, per IP

// The verdict shape, enforced by the API's structured output.
// One signature move per fighter comes back in the same call as the verdict.
const MoveSchema = z.object({
  name: z.string(),
  description: z.string(),
});

const VerdictSchema = z.object({
  winner: z.enum(['A', 'B']),
  explanation: z.string(),
  moveA: MoveSchema,
  moveB: MoveSchema,
});

// Log whether the keys are visible, never the keys themselves.
console.log('[fight] ANTHROPIC_API_KEY set:', Boolean(process.env.ANTHROPIC_API_KEY));
console.log('[fight] OPENAI_API_KEY set:', Boolean(process.env.OPENAI_API_KEY));

const anthropic = process.env.ANTHROPIC_API_KEY
  ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  : null;

// ---------- Rate limiting ----------

// IP → timestamps of recent fights, kept in a small JSON file in the system
// temp folder. Not in memory: `vercel dev` loads this module fresh for every
// request, so an in-memory counter would reset each time.
// Local only: a deployed app runs many separate instances that don't share
// files, so it needs a shared store (e.g. Upstash Redis) instead.
const RATE_FILE = path.join(os.tmpdir(), 'battleground-rate-limit.json');

function readRecentFights() {
  try {
    return JSON.parse(fs.readFileSync(RATE_FILE, 'utf8'));
  } catch {
    return {}; // missing or unreadable file: start fresh
  }
}

function writeRecentFights(data) {
  try {
    fs.writeFileSync(RATE_FILE, JSON.stringify(data));
  } catch (err) {
    console.error('[fight] could not save rate limit data:', err.code ?? err.name);
  }
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim();
  return req.socket?.remoteAddress ?? 'unknown';
}

/** Record one fight for this IP. Returns false if the IP is over the limit. */
function allowFight(ip) {
  const now = Date.now();
  const all = readRecentFights();

  // Drop timestamps older than the window, for every IP, so the file stays small.
  for (const key of Object.keys(all)) {
    const kept = Array.isArray(all[key]) ? all[key].filter((t) => now - t < RATE_WINDOW_MS) : [];
    if (kept.length > 0) all[key] = kept;
    else delete all[key];
  }

  const recent = all[ip] ?? [];
  const allowed = recent.length < RATE_LIMIT;
  if (allowed) all[ip] = [...recent, now];

  writeRecentFights(all);
  return allowed;
}

// ---------- Input checks ----------

/** Returns an error message, or null if the name is fine. */
function checkName(value, label) {
  if (typeof value !== 'string') return `${label} needs a real name, not whatever that was!`;
  const name = value.trim();
  if (name === '') return `${label} is stepping into the ring with no name! Give them one.`;
  if (name.length > MAX_NAME_LENGTH) return `${label}'s name is too long for the announcer! Keep it under ${MAX_NAME_LENGTH} characters.`;
  return null;
}

// ---------- Verdict ----------

class VerdictError extends Error {}

/** Ask Claude who wins. Returns { winner, explanation, moveA, moveB } or throws. */
async function judgeFight(fighterA, fighterB) {
  // Missing key: only the verdict fails, the art can still come back.
  if (!anthropic) throw new VerdictError('ANTHROPIC_API_KEY is not set');

  const response = await anthropic.messages.parse({
    model: MODEL,
    max_tokens: 4096,
    output_config: {
      effort: 'low',
      format: zodOutputFormat(VerdictSchema),
    },
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: buildUserMessage(fighterA, fighterB) }],
  });

  if (response.stop_reason !== 'end_turn') {
    throw new VerdictError(`unexpected stop_reason: ${response.stop_reason}`);
  }

  return checkVerdict(response.parsed_output);
}

/**
 * Server-side check of Claude's output, so off-script output never reaches
 * the page: exactly the expected fields, a valid slot, and a non-empty
 * explanation under the length cap. Those are the only things that can fail
 * the verdict. Each fighter's move is checked on its own (see checkMove) and
 * is shortened or dropped instead of failing the fight.
 */
function checkVerdict(output) {
  if (!output || typeof output !== 'object') throw new VerdictError('no parsed output');

  const keys = Object.keys(output).sort().join(',');
  if (keys !== 'explanation,moveA,moveB,winner') throw new VerdictError(`unexpected fields: ${keys}`);

  const { winner, explanation } = output;
  if (winner !== 'A' && winner !== 'B') throw new VerdictError('invalid winner');
  if (typeof explanation !== 'string') throw new VerdictError('explanation is not a string');

  const text = explanation.trim();
  if (text === '') throw new VerdictError('empty explanation');
  if (text.length > MAX_EXPLANATION_LENGTH) throw new VerdictError('explanation too long');

  return {
    winner,
    explanation: text,
    moveA: checkMove(output.moveA, 'moveA'),
    moveB: checkMove(output.moveB, 'moveB'),
  };
}

/**
 * One move: exactly { name, description }, both non-empty strings. A move that
 * is too long is shortened at the last whole word with "…", never rejected. A
 * move that is missing or malformed becomes null (the card shows "No move this
 * time"). A bad move never fails the verdict: only the winner and the
 * explanation can do that.
 */
function checkMove(move, label) {
  if (!move || typeof move !== 'object' || typeof move.name !== 'string' || typeof move.description !== 'string') {
    console.error(`[fight] ${label} dropped: missing or not made of strings`);
    return null;
  }

  const name = shorten(move.name.trim(), MAX_MOVE_NAME_LENGTH);
  const description = shorten(move.description.trim(), MAX_MOVE_DESCRIPTION_LENGTH);
  if (name === '' || description === '') {
    console.error(`[fight] ${label} dropped: empty`);
    return null;
  }

  if (name !== move.name.trim() || description !== move.description.trim()) {
    console.log(`[fight] ${label} was too long, shortened`);
  }
  return { name, description };
}

/**
 * Keep text within max characters. Too long: cut at the last whole word and
 * add "…" (the result, ellipsis included, is never longer than max). A single
 * word with no space to cut at is cut at the limit.
 */
function shorten(text, max) {
  if (text.length <= max) return text;
  const room = text.slice(0, max - 1); // leave one character for the ellipsis
  const lastSpace = room.lastIndexOf(' ');
  const cut = lastSpace > 0 ? room.slice(0, lastSpace) : room;
  return cut.replace(/[\s,;:.\-–—]+$/, '') + '…';
}

// ---------- Art (OpenAI) ----------

/** A failed image. code is "refused" (moderation blocked) or "failed" (anything else). */
class ArtError extends Error {
  constructor(code, detail) {
    super(detail);
    this.code = code;
  }
}

/**
 * Build the image prompt. The name only ever goes inside this fixed template,
 * never as the whole prompt. Quotes, angle brackets and line breaks are
 * removed so a name can't break out of its slot in the sentence.
 * A group ("10 cows") still gets exactly one image of the whole group.
 */
function buildArtPrompt(name) {
  const safeName = name.replace(/["<>\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  return (
    `Character art of an original fighter named: "${safeName}". ` +
    'Draw exactly what the name describes and nothing else. An animal stays a real animal in its natural animal form, a creature or monster stays that creature, an object stays that object, and only a name that describes a person is drawn as a person. ' +
    'Never turn an animal, creature or object into a human, a human-like character, or someone wearing armor or a costume of it. ' +
    'It is a single image of one fighter. If the name describes a group, show the whole group together in that one single image. ' +
    ART_STYLE
  );
}

/** Generate one image for one fighter. Returns a base64 data URL or throws ArtError. */
async function generateArt(name) {
  if (!process.env.OPENAI_API_KEY) throw new ArtError('failed', 'OPENAI_API_KEY is not set');

  let response;
  try {
    response = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: IMAGE_MODEL,
        prompt: buildArtPrompt(name),
        n: 1,
        size: IMAGE_SIZE,
        background: 'opaque',
        quality: IMAGE_QUALITY,
        output_format: IMAGE_FORMAT,
        output_compression: IMAGE_COMPRESSION,
      }),
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    });
  } catch (err) {
    throw new ArtError('failed', `request error: ${err?.name ?? 'unknown'}`);
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const code = data?.error?.code ?? 'no code';
    // A moderation block is its own case. Every other problem is a plain failure.
    if (code === 'moderation_blocked') throw new ArtError('refused', `moderation_blocked (${response.status})`);
    throw new ArtError('failed', `OpenAI error ${response.status} ${code}`);
  }

  const b64 = data?.data?.[0]?.b64_json;
  if (typeof b64 !== 'string' || b64 === '') throw new ArtError('failed', 'no image in response');
  return `data:image/${IMAGE_FORMAT};base64,${b64}`;
}

/** Turn one settled image result into its part of the response. */
function artPart(label, settled) {
  if (settled.status === 'fulfilled') return { image: settled.value };
  const code = settled.reason instanceof ArtError ? settled.reason.code : 'failed';
  console.error(`[fight] art ${label} ${code}:`, settled.reason?.message ?? settled.reason);
  return { error: code };
}

// ---------- Handler ----------

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'This arena only takes fights by POST. Nice try!' });
  }

  // Rate limit first, before anything that costs money.
  if (!allowFight(getClientIp(req))) {
    return res.status(429).json({ error: 'Whoa, champ! The crowd needs a breather after all those fights. Come back in a minute.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const nameError = checkName(body.fighterA, 'fighterA') ?? checkName(body.fighterB, 'fighterB');
  if (nameError) return res.status(400).json({ error: nameError });

  const fighterA = body.fighterA.trim();
  const fighterB = body.fighterB.trim();

  // Start all three at once. allSettled, so one failure never cancels the others.
  const [verdictResult, artA, artB] = await Promise.allSettled([
    judgeFight(fighterA, fighterB),
    generateArt(fighterA),
    generateArt(fighterB),
  ]);

  // Log details on the server only. The browser gets generic messages.
  let verdict;
  if (verdictResult.status === 'fulfilled') {
    verdict = verdictResult.value;
  } else {
    const err = verdictResult.reason;
    if (err instanceof VerdictError) console.error('[fight] bad verdict:', err.message);
    else if (err instanceof Anthropic.APIError) console.error('[fight] Claude API error:', err.status ?? 'no status', err.name);
    else console.error('[fight] unexpected verdict error:', err?.name ?? err);
    verdict = { error: 'The judge dropped the scorecard! No ruling on this one.' };
  }

  const fighterAPart = artPart('A', artA);
  const fighterBPart = artPart('B', artB);

  // Every part failed: that is a whole-request failure, not a partial one.
  if (verdict.error && fighterAPart.error && fighterBPart.error) {
    return res.status(502).json({ error: 'The whole arena just short-circuited! Please try again in a moment.' });
  }

  return res.status(200).json({ verdict, fighterA: fighterAPart, fighterB: fighterBPart });
}
