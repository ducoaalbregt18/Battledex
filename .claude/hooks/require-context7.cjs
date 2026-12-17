// PreToolUse hook: before Write/Edit on a code file (.js, .html, .css), remind
// Claude to check Context7 if it hasn't been used yet in this session.
//
// How it knows: Claude Code passes `transcript_path` (a JSONL file) on stdin.
// If any tool call in it is named mcp__context7__*, the hook stays silent.
// Otherwise it adds a reminder to Claude's context. It never blocks: it always
// exits 0, so the edit always goes through.

const fs = require('fs');
const path = require('path');

const CODE_EXTENSIONS = new Set(['.js', '.html', '.css']);

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function usedContext7(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return false;
  // Matches tool_use entries such as "name":"mcp__context7__query-docs".
  return /"name"\s*:\s*"mcp__context7__/.test(fs.readFileSync(transcriptPath, 'utf8'));
}

let input;
try {
  input = JSON.parse(readStdin());
} catch {
  process.exit(0);
}

const toolName = input.tool_name;
const filePath = input.tool_input && input.tool_input.file_path;

if ((toolName !== 'Write' && toolName !== 'Edit') || typeof filePath !== 'string') {
  process.exit(0);
}

// Markdown (project-build.md, CLAUDE.md, ...) and every other extension pass.
if (!CODE_EXTENSIONS.has(path.extname(filePath).toLowerCase())) {
  process.exit(0);
}

if (usedContext7(input.transcript_path)) {
  process.exit(0);
}

// Nudge only: print JSON that adds the reminder to Claude's context, then exit 0
// so the edit always goes through.
process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      additionalContext:
        `Reminder: Context7 has not been checked in this session (editing ${path.basename(filePath)}). ` +
        'Before writing or changing code, call mcp__context7__resolve-library-id and ' +
        'mcp__context7__query-docs for the library or API this change relies on. ' +
        'Skip it only if the change needs no library API (plain DOM/CSS/JS).',
    },
  })
);
process.exit(0);
