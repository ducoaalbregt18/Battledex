// Battleground - frontend logic
// Stage 1: views and input checks. Stage 3: a fight calls /api/fight and shows
// the real verdict and the real art. Stage 4: saving fighters to the BattleDex
// (the BattleDex itself is its own page, battledex.html).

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
  const fight = {
    fighterA,
    fighterB,
    winner: verdictOk ? verdict.winner : null,
    explanation: verdictOk ? verdict.explanation : null,
    artA: data.fighterA,
    artB: data.fighterB,
  };
  fillResult(fight);
  BattleDexStorage.saveRecentFight(fight); // lets the BattleDex page link back to this fight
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
  // A fighter can only be saved when real art was drawn on its card.
  resetSaveControls('a', setArt('a', fighterA, artA));
  resetSaveControls('b', setArt('b', fighterB, artB));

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
 * Returns true when real art was drawn, false when the placeholder is shown.
 */
function setArt(side, name, art) {
  const img = document.getElementById(`art-${side}`);
  const note = document.getElementById(`art-note-${side}`);
  const image = art && typeof art.image === 'string' ? art.image : '';

  if (/^data:image\/(png|jpeg|webp);base64,/.test(image)) {
    img.src = image;
    img.alt = `Art for ${name}`;
    note.hidden = true;
    return true;
  }

  img.src = PLACEHOLDER_ART;
  img.alt = `Placeholder art for ${name}`;

  if (art && art.error === 'refused') note.textContent = 'Art blocked by the content filter';
  else if (art) note.textContent = 'Art unavailable'; // failed, or an image we can't use
  else note.textContent = '';
  note.hidden = note.textContent === '';
  return false;
}

/**
 * Show the error view with a readable message.
 * Uses textContent only, so the message can never be read as HTML.
 */
function showError(message) {
  document.getElementById('error-message').textContent = message;
  showView('error');
}

// ---------- Saving to the BattleDex ----------
// The BattleDex page (battledex.html) lists and deletes. This page only saves.
// Storage helpers come from battledex-storage.js (BattleDexStorage).

/** Show the save button only when this card has real art, and clear old messages. */
function resetSaveControls(side, hasArt) {
  const button = document.getElementById(`save-${side}`);
  button.hidden = !hasArt;
  button.disabled = false;
  button.textContent = 'Save to BattleDex';
  document.getElementById(`save-note-${side}`).textContent = '';
}

/** Save the fighter on one result card. Stores only { id, label, image }. */
function saveFighter(side) {
  const button = document.getElementById(`save-${side}`);
  const note = document.getElementById(`save-note-${side}`);
  const label = document.getElementById(`name-${side}`).textContent;
  const image = document.getElementById(`art-${side}`).src;

  if (!BattleDexStorage.IMAGE_DATA_URL.test(image)) return; // never save placeholder art

  const fighters = BattleDexStorage.load();
  const existing = fighters.findIndex((f) => f.label.toLowerCase() === label.toLowerCase());
  const entry = { id: BattleDexStorage.newId(), label, image };

  if (existing !== -1) {
    const replace = window.confirm(`"${fighters[existing].label}" is already in your BattleDex. Replace it?`);
    if (!replace) {
      note.textContent = 'Skipped. Already in your BattleDex.';
      return;
    }
    fighters[existing] = entry;
  } else {
    fighters.push(entry);
  }

  const result = BattleDexStorage.store(fighters);
  if (result === 'full') {
    note.textContent = 'BattleDex is full. Delete a fighter to make room.';
  } else if (result === 'error') {
    note.textContent = "Couldn't save to the BattleDex.";
  } else {
    note.textContent = 'Saved to your BattleDex!';
    button.disabled = true;
    button.textContent = 'Saved';
  }
}

document.getElementById('save-a').addEventListener('click', () => saveFighter('a'));
document.getElementById('save-b').addEventListener('click', () => saveFighter('b'));

// Both buttons go back to the form. The typed names stay in the inputs.
document.getElementById('fight-again').addEventListener('click', () => showView('form'));
document.getElementById('try-again').addEventListener('click', () => showView('form'));

// Clear the error message as soon as the user starts fixing it.
inputA.addEventListener('input', clearFormError);
inputB.addEventListener('input', clearFormError);

// ---------- Restore the recent fight ----------
// battledex.html links to index.html?view=result. Show the last fight from
// sessionStorage, or stay on the form if there isn't one.
if (new URLSearchParams(location.search).get('view') === 'result') {
  const recent = BattleDexStorage.loadRecentFight();
  if (recent) {
    fillResult(recent);
    showView('result');
  }
  history.replaceState(null, '', location.pathname); // so a reload starts clean
}
