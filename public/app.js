// Battleground - frontend logic
// Stage 1: views and input checks. Stage 3: a fight calls /api/fight and shows
// the real verdict and the real art. Stage 4: saving fighters to the BattleDex
// (the BattleDex itself is its own page, battledex.html). Each fighter also
// gets a signature move from the verdict call, shown on its card.
// Stage 6: the card and page markup got the arcade redesign (HTML + CSS only).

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
  if (heading) heading.focus({ preventScroll: true });

  // A new view always starts at the top of the page.
  window.scrollTo(0, 0);

  if (name === 'loading') startLoadingMessages();
  else stopLoadingMessages();
}

// ---------- Rotating loading messages ----------

const LOADING_MESSAGES = [
  'Sharpening claws...',
  'Consulting the ancient scrolls...',
  'Polishing the arena floor...',
  'Warming up the crowd...',
  'Taping up the fighters\' knuckles...',
  'Ringing the opening bell...',
  'Bribing the referee...',
  'Stretching before the big brawl...',
  'Dusting off the championship belt...',
  'The judges are watching closely...',
  'Rolling out the red carpet... and the first aid kit...',
  'Testing the microphone. One, two, FIGHT...',
  'Hyping up the crowd to a dangerous level...',
  'Sweeping yesterday\'s loser off the floor...',
  'Asking the dragon to please stop setting things on fire...',
  'The judge is pretending to read the rulebook...',
];
const LOADING_INTERVAL_MS = 2500;
let loadingTimer = null;

function startLoadingMessages() {
  stopLoadingMessages();
  const el = document.getElementById('loading-message');
  // Start at a random phrase, then step through the list in order.
  let i = Math.floor(Math.random() * LOADING_MESSAGES.length);
  el.textContent = LOADING_MESSAGES[i];
  loadingTimer = setInterval(() => {
    i = (i + 1) % LOADING_MESSAGES.length;
    el.textContent = LOADING_MESSAGES[i];
  }, LOADING_INTERVAL_MS);
}

function stopLoadingMessages() {
  clearInterval(loadingTimer);
  loadingTimer = null;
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
  if (name === '') return `${label} is stepping into the ring with no name! Give them one.`;
  if (name.length > MAX_NAME_LENGTH) {
    return `${label}'s name is too long for the announcer! Keep it under ${MAX_NAME_LENGTH} characters.`;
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
  document.getElementById('loading-name-a').textContent = fighterA;
  document.getElementById('loading-name-b').textContent = fighterB;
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
    return showError('The arena doors won\'t open! Check your connection and try again.');
  }

  if (response.status === 429) {
    return showError('Whoa, champ! The crowd needs a breather after all those fights. Come back in a minute.');
  }
  if (!response.ok) {
    return showError(data?.error || 'Something went sideways in the ring! Give it another go.');
  }

  // Anything that isn't the combined { verdict, fighterA, fighterB } shape is a whole failure.
  if (!data || typeof data !== 'object' || !('verdict' in data)) {
    return showError('The announcer mumbled into the mic and nobody caught a word. Try again!');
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
    moveA: verdictOk ? BattleDexStorage.cleanMove(verdict.moveA) : null,
    moveB: verdictOk ? BattleDexStorage.cleanMove(verdict.moveB) : null,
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
 * moveA and moveB are optional too: { name, description } for each fighter's
 * signature move. Without one the card shows a short "no move" message.
 * Uses textContent only, so a fighter name or a move can never be read as HTML.
 */
function fillResult({ fighterA, fighterB, winner, explanation, artA, artB, moveA, moveB }) {
  document.getElementById('name-a').textContent = fighterA;
  document.getElementById('name-b').textContent = fighterB;
  setMove('a', moveA);
  setMove('b', moveB);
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
    : "The judges threw their scorecards in the air and walked off! Fight again to get a ruling.";
}

// The move currently shown on each card, so saveFighter() saves exactly that.
const shownMoves = { a: null, b: null };

/** Show one fighter's signature move (textContent only), or a fallback line. */
function setMove(side, move) {
  const clean = BattleDexStorage.cleanMove(move);
  shownMoves[side] = clean;
  document.getElementById(`move-name-${side}`).textContent = clean ? clean.name : 'No move this time';
  document.getElementById(`move-desc-${side}`).textContent = clean ? clean.description : 'The judge forgot to write one down.';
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

  if (art && art.error === 'refused') note.textContent = 'The art police pulled this portrait from the wall';
  else if (art) note.textContent = 'The artist missed the bell. No portrait this time'; // failed, or an image we can't use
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

const THUMB_SIZE = 480;
const THUMB_QUALITY = 0.82;

/** Shrink a data-URL image to ~480px and re-encode as WebP (JPEG fallback). */
function compressImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, THUMB_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      let out = canvas.toDataURL('image/webp', THUMB_QUALITY);
      if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/jpeg', THUMB_QUALITY);
      resolve(out);
    };
    img.onerror = () => reject(new Error('image load failed'));
    img.src = src;
  });
}

/** Save the fighter on one result card. Stores { id, label, image, move }. */
async function saveFighter(side) {
  const button = document.getElementById(`save-${side}`);
  const note = document.getElementById(`save-note-${side}`);
  const label = document.getElementById(`name-${side}`).textContent;
  const fullImage = document.getElementById(`art-${side}`).src;

  if (!BattleDexStorage.IMAGE_DATA_URL.test(fullImage)) return; // never save placeholder art

  let image;
  try {
    image = await compressImage(fullImage);
  } catch {
    note.textContent = "The BattleDex fumbled the card! Couldn't save this one.";
    return;
  }

  const fighters = BattleDexStorage.load();
  const existing = fighters.findIndex((f) => f.label.toLowerCase() === label.toLowerCase());
  const entry = { id: BattleDexStorage.newId(), label, image };
  if (shownMoves[side]) entry.move = shownMoves[side];

  if (existing !== -1) {
    const replace = window.confirm(`"${fighters[existing].label}" already has a spot in your BattleDex. Replace the old card?`);
    if (!replace) {
      note.textContent = 'Fine, the old card stays! Already in your BattleDex.';
      return;
    }
    fighters[existing] = entry;
  } else {
    fighters.push(entry);
  }

  const result = BattleDexStorage.store(fighters);
  if (result === 'full') {
    note.textContent = 'The BattleDex is packed to the rafters! Delete a fighter to make room.';
  } else if (result === 'error') {
    note.textContent = "The BattleDex fumbled the card! Couldn't save this one.";
  } else {
    note.textContent = 'Signed, sealed and in your BattleDex!';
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
