// Battleground - frontend logic
// Stage 1: static views and input checks only. No server calls yet.

const MAX_NAME_LENGTH = 40;
const FAKE_FIGHT_MS = 1200; // fake fight duration, removed in Stage 3

// ---------- Views ----------

const VIEWS = ['form', 'loading', 'result', 'error'];

/**
 * Show exactly one view and hide the other three, using the hidden attribute.
 * Valid names: 'form', 'loading', 'result', 'error'.
 * Every view switch in the app goes through this function.
 */
function showView(name) {
  if (!VIEWS.includes(name)) {
    throw new Error(`Unknown view "${name}". Use one of: ${VIEWS.join(', ')}`);
  }

  for (const view of VIEWS) {
    document.getElementById(`view-${view}`).hidden = view !== name;
  }

  // Move focus to the new view's heading so keyboard and screen reader
  // users land on the content that just appeared.
  const heading = document.querySelector(`#view-${name} .view-heading`);
  if (heading) heading.focus();
}

// ---------- Input checks ----------

const form = document.getElementById('fight-form');
const inputA = document.getElementById('fighter-a');
const inputB = document.getElementById('fighter-b');
const formError = document.getElementById('form-error');

/**
 * Check one fighter name. Returns an error message, or null if the name is fine.
 */
function checkName(name, label) {
  if (name === '') return `Enter a name for ${label}.`;
  if (name.length > MAX_NAME_LENGTH) {
    return `${label}'s name is too long (max ${MAX_NAME_LENGTH} characters).`;
  }
  return null;
}

function showFormError(message, input) {
  formError.textContent = message;
  input.setAttribute('aria-invalid', 'true');
  input.focus();
}

function clearFormError() {
  formError.textContent = '';
  inputA.removeAttribute('aria-invalid');
  inputB.removeAttribute('aria-invalid');
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  clearFormError();

  const fighterA = inputA.value.trim();
  const fighterB = inputB.value.trim();

  // Put the trimmed names back so the user sees exactly what will be sent.
  inputA.value = fighterA;
  inputB.value = fighterB;

  const errorA = checkName(fighterA, 'Fighter A');
  if (errorA) return showFormError(errorA, inputA);

  const errorB = checkName(fighterB, 'Fighter B');
  if (errorB) return showFormError(errorB, inputB);

  runFight(fighterA, fighterB);
});

// ---------- Fight flow ----------

/**
 * Run one fight: form → loading → result or error.
 * This is the single entry point for a fight. It ends in fillResult() plus
 * showView('result'), or in showError().
 *
 * Fake fight for now: Fighter A always wins. Stage 3 swaps only the setTimeout
 * for the real fetch('/api/fight'), without changing the view logic or the
 * fillResult()/showError() contracts.
 */
async function runFight(fighterA, fighterB) {
  // Double-submit guard: a fight is already running while the loading view shows.
  if (!document.getElementById('view-loading').hidden) return;
  showView('loading');

  let response;
  let data;
  try {
    response = await fetch('/api/fight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fighterA, fighterB }),
    });
    data = await response.json().catch(() => null);
  } catch {
    return showError('Could not reach the arena. Check your connection and try again.');
  }

  if (response.status === 429) {
    return showError('Slow down! Too many fights. Try again in a minute.');
  }
  if (!response.ok) {
    return showError(data?.error || 'Something went wrong with this fight. Please try again.');
  }

  const verdict = data?.verdict;
  if (!verdict || (verdict.winner !== 'A' && verdict.winner !== 'B') || !verdict.explanation) {
    return showError('The judge gave an unreadable verdict. Please try again.');
  }

  fillResult({ fighterA, fighterB, winner: verdict.winner, explanation: verdict.explanation });
  showView('result');
}

// ---------- Result and error views ----------

/**
 * Fill the result view. winner is 'A' or 'B'.
 * Uses textContent only, so a fighter name can never be read as HTML.
 * The art stays on the placeholder image for now.
 */
function fillResult({ fighterA, fighterB, winner, explanation }) {
  const winnerName = winner === 'A' ? fighterA : fighterB;

  document.getElementById('name-a').textContent = fighterA;
  document.getElementById('name-b').textContent = fighterB;
  document.getElementById('art-a').alt = `Art for ${fighterA}`;
  document.getElementById('art-b').alt = `Art for ${fighterB}`;

  document.getElementById('card-a').classList.toggle('is-winner', winner === 'A');
  document.getElementById('card-b').classList.toggle('is-winner', winner === 'B');

  document.getElementById('verdict-winner-name').textContent = winnerName;
  document.getElementById('verdict-explanation').textContent = explanation;
}

/**
 * Show the error view with a readable message.
 * Uses textContent only, so the message can never be read as HTML.
 */
function showError(message) {
  document.getElementById('error-message').textContent = message;
  showView('error');
}

// Both buttons go back to the form. The typed names stay in the inputs.
document.getElementById('fight-again').addEventListener('click', () => showView('form'));
document.getElementById('try-again').addEventListener('click', () => showView('form'));

// Clear the error message as soon as the user starts fixing it.
inputA.addEventListener('input', clearFormError);
inputB.addEventListener('input', clearFormError);
