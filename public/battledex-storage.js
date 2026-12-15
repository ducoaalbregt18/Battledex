// BattleDex storage helpers, shared by index.html and battledex.html.
// Everything hangs off one global object so the two pages' own scripts can't
// clash with these names.
//
// - Saved fighters live in localStorage: one key, a JSON array of
//   { id, label, image }. Stage 4 stores the full-size image; Stage 5 will
//   store a compressed one.
// - The most recent fight lives in sessionStorage, not localStorage, so its
//   big images never use up the BattleDex quota. It is gone when the tab closes.

const BattleDexStorage = (() => {
  const DEX_KEY = 'battledex';
  const RECENT_KEY = 'battleground-recent-fight';
  const IMAGE_DATA_URL = /^data:image\/(png|jpeg|webp);base64,/;

  /** Read the saved fighters. Anything unreadable or malformed counts as empty. */
  function load() {
    try {
      const list = JSON.parse(localStorage.getItem(DEX_KEY));
      if (!Array.isArray(list)) return [];
      return list.filter(
        (f) => f && typeof f.id === 'string' && typeof f.label === 'string' &&
               typeof f.image === 'string' && IMAGE_DATA_URL.test(f.image)
      );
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

  return { IMAGE_DATA_URL, load, store, clear, newId, saveRecentFight, loadRecentFight, clearRecentFight };
})();
