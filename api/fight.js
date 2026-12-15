// Battleground - runs one fight from one browser request.
// Stage 3 (verdict half): rate limit → input checks → Claude verdict.
// The OpenAI art is added later in Stage 3, next to the verdict call.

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

const RATE_LIMIT = 5; // fights...
const RATE_WINDOW_MS = 60_000; // ...per minute, per IP

// The verdict shape, enforced by the API's structured output.
const VerdictSchema = z.object({
  winner: z.enum(['A', 'B']),
  explanation: z.string(),
});

// Log whether the key is visible, never the key itself.
console.log('[fight] ANTHROPIC_API_KEY set:', Boolean(process.env.ANTHROPIC_API_KEY));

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
  if (typeof value !== 'string') return `${label} must be a string.`;
  const name = value.trim();
  if (name === '') return `${label} is missing.`;
  if (name.length > MAX_NAME_LENGTH) return `${label} is too long (max ${MAX_NAME_LENGTH} characters).`;
  return null;
}

// ---------- Verdict ----------

class VerdictError extends Error {}

/** Ask Claude who wins. Returns { winner, explanation } or throws. */
async function judgeFight(fighterA, fighterB) {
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
 * explanation under the length cap.
 */
function checkVerdict(output) {
  if (!output || typeof output !== 'object') throw new VerdictError('no parsed output');

  const keys = Object.keys(output).sort().join(',');
  if (keys !== 'explanation,winner') throw new VerdictError(`unexpected fields: ${keys}`);

  const { winner, explanation } = output;
  if (winner !== 'A' && winner !== 'B') throw new VerdictError('invalid winner');
  if (typeof explanation !== 'string') throw new VerdictError('explanation is not a string');

  const text = explanation.trim();
  if (text === '') throw new VerdictError('empty explanation');
  if (text.length > MAX_EXPLANATION_LENGTH) throw new VerdictError('explanation too long');

  return { winner, explanation: text };
}

// ---------- Handler ----------

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST.' });
  }

  // Rate limit first, before anything that costs money.
  if (!allowFight(getClientIp(req))) {
    return res.status(429).json({ error: 'Too many fights. Try again in a minute.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const nameError = checkName(body.fighterA, 'fighterA') ?? checkName(body.fighterB, 'fighterB');
  if (nameError) return res.status(400).json({ error: nameError });

  if (!anthropic) {
    console.error('[fight] ANTHROPIC_API_KEY is not set');
    return res.status(500).json({ error: 'The server is not set up to judge fights.' });
  }

  const fighterA = body.fighterA.trim();
  const fighterB = body.fighterB.trim();

  try {
    const verdict = await judgeFight(fighterA, fighterB);
    return res.status(200).json({ verdict });
  } catch (err) {
    // Log details on the server only. The browser gets a generic message.
    if (err instanceof VerdictError) {
      console.error('[fight] bad verdict:', err.message);
    } else if (err instanceof Anthropic.APIError) {
      console.error('[fight] Claude API error:', err.status ?? 'no status', err.name);
    } else {
      console.error('[fight] unexpected error:', err?.name ?? err);
    }
    return res.status(502).json({ error: 'The judge could not decide this fight.' });
  }
}
