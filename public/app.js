// Battleground - frontend logic
// Stage 1: views and input checks. Stage 3: a fight calls /api/fight and shows
// the real verdict and the real art.

const MAX_NAME_LENGTH = 40;
const PLACEHOLDER_ART = 'img/placeholder.svg';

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
 * Posts both names to /api/fight. A whole-request failure (network error,
 * 400, 429, 500) goes to showError(). Partial failures (a failed image or a
 * failed verdict) stay in the result view, handled by fillResult().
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

  // Anything that isn't the combined { verdict, fighterA, fighterB } shape is a whole failure.
  if (!data || typeof data !== 'object' || !('verdict' in data)) {
    return showError('The arena sent back something unreadable. Please try again.');
  }

  const verdict = data.verdict;
  const verdictOk =
    verdict &&
    (verdict.winner === 'A' || verdict.winner === 'B') &&
    typeof verdict.explanation === 'string' &&
    verdict.explanation !== '';

  // A failed verdict still shows the result view, with the art that loaded.
  fillResult({
    fighterA,
    fighterB,
    winner: verdictOk ? verdict.winner : null,
    explanation: verdictOk ? verdict.explanation : null,
    artA: data.fighterA,
    artB: data.fighterB,
  });
  showView('result');
}

// ---------- Result and error views ----------

/**
 * Fill the result view. winner is 'A' or 'B', or null when the verdict failed
 * (then explanation is ignored and a message is shown instead).
 * artA and artB are optional and come straight from the API: { image } with a
 * base64 data URL, or { error: 'refused' | 'failed' }. Without a usable image
 * the card keeps the placeholder, plus a small note when art was expected.
 * Uses textContent only, so a fighter name can never be read as HTML.
 */
function fillResult({ fighterA, fighterB, winner, explanation, artA, artB }) {
  document.getElementById('name-a').textContent = fighterA;
  document.getElementById('name-b').textContent = fighterB;
  setArt('a', fighterA, artA);
  setArt('b', fighterB, artB);

  document.getElementById('card-a').classList.toggle('is-winner', winner === 'A');
  document.getElementById('card-b').classList.toggle('is-winner', winner === 'B');

  const hasWinner = winner === 'A' || winner === 'B';
  document.querySelector('.verdict-winner').hidden = !hasWinner;
  document.getElementById('verdict-winner-name').textContent = winner === 'A' ? fighterA : fighterB;
  document.getElementById('verdict-explanation').textContent = hasWinner
    ? explanation
    : "The judges couldn't reach a verdict this time. Fight again to get a ruling.";
}

/**
 * Show one fighter's art. Every call resets the card first, so art from a
 * previous fight never stays behind. Only base64 image data URLs are accepted.
 */
function setArt(side, name, art) {
  const img = document.getElementById(`art-${side}`);
  const note = document.getElementById(`art-note-${side}`);
  const image = art && typeof art.image === 'string' ? art.image : '';

  if (/^data:image\/(png|jpeg|webp);base64,/.test(image)) {
    img.src = image;
    img.alt = `Art for ${name}`;
    note.hidden = true;
    return;
  }

  img.src = PLACEHOLDER_ART;
  img.alt = `Placeholder art for ${name}`;

  if (art && art.error === 'refused') note.textContent = 'Art blocked by the content filter';
  else if (art) note.textContent = 'Art unavailable'; // failed, or an image we can't use
  else note.textContent = '';
  note.hidden = note.textContent === '';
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
