// BattleDex storage helpers, shared by index.html and battledex.html.
// Everything hangs off one global object so the two pages' own scripts can't
// clash with these names.
//
// - Saved fighters live in localStorage: one key, a JSON array of
//   { id, label, image, move }. Stage 5 stores a ~480px WebP/JPEG thumbnail, shrunk in app.js before saving.
//   move is { name, description } and optional: fighters saved before moves existed don't have one.
// - The most recent fight lives in sessionStorage, not localStorage, so its
//   big images never use up the BattleDex quota. It is gone when the tab closes.

const BattleDexStorage = (() => {
  const DEX_KEY = 'battledex';
  const RECENT_KEY = 'battleground-recent-fight';
  const IMAGE_DATA_URL = /^data:image\/(png|jpeg|webp);base64,/;
  const MAX_MOVE_NAME_LENGTH = 24; // same caps as api/fight.js
  const MAX_MOVE_DESCRIPTION_LENGTH = 80;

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

  /**
   * A signature move as { name, description }, or null if it is missing or
   * malformed. Used on everything that comes from the API or from storage.
   */
  function cleanMove(move) {
    if (!move || typeof move.name !== 'string' || typeof move.description !== 'string') return null;
    const name = shorten(move.name.trim(), MAX_MOVE_NAME_LENGTH);
    const description = shorten(move.description.trim(), MAX_MOVE_DESCRIPTION_LENGTH);
    return name && description ? { name, description } : null;
  }

  /** Read the saved fighters. Anything unreadable or malformed counts as empty. */
  function load() {
    try {
      const list = JSON.parse(localStorage.getItem(DEX_KEY));
      if (!Array.isArray(list)) return [];
      return list
        .filter(
          (f) => f && typeof f.id === 'string' && typeof f.label === 'string' &&
                 typeof f.image === 'string' && IMAGE_DATA_URL.test(f.image)
        )
        .map((f) => {
          // A malformed move is dropped, the fighter stays.
          const move = cleanMove(f.move);
          return move ? { id: f.id, label: f.label, image: f.image, move } : { id: f.id, label: f.label, image: f.image };
        });
    } catch {
      return [];
    }
  }

  /** Write the list. Returns 'ok', 'full' (quota exceeded) or 'error'. */
  function store(list) {
    try {
      localStorage.setItem(DEX_KEY, JSON.stringify(list));
      return 'ok';
    } catch (err) {
      const full = err && (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014);
      return full ? 'full' : 'error';
    }
  }

  function clear() {
    try {
      localStorage.removeItem(DEX_KEY);
      return true;
    } catch {
      return false;
    }
  }

  function newId() {
    return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  /** Remember the last fight (the fillResult() inputs) for this tab. Fails quietly. */
  function saveRecentFight(fight) {
    try {
      sessionStorage.setItem(RECENT_KEY, JSON.stringify(fight));
    } catch {
      clearRecentFight(); // don't leave an older fight behind that no longer matches
    }
  }

  /** The last fight, or null if there is none or it is unreadable. */
  function loadRecentFight() {
    try {
      const fight = JSON.parse(sessionStorage.getItem(RECENT_KEY));
      if (!fight || typeof fight.fighterA !== 'string' || typeof fight.fighterB !== 'string') return null;
      return fight;
    } catch {
      return null;
    }
  }

  function clearRecentFight() {
    try {
      sessionStorage.removeItem(RECENT_KEY);
    } catch {
      // nothing to do
    }
  }

  return { IMAGE_DATA_URL, cleanMove, load, store, clear, newId, saveRecentFight, loadRecentFight, clearRecentFight };
})();
