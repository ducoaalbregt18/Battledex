// BattleDex page: lists the saved fighters as display-only cards.
// Storage helpers come from battledex-storage.js (BattleDexStorage).

const list = document.getElementById('battledex-list');
const emptyNote = document.getElementById('battledex-empty');
const statusNote = document.getElementById('battledex-status');
const clearButton = document.getElementById('clear-all');

/** Draw the saved fighters: a card (image, name) plus a separate delete button. */
function render() {
  const fighters = BattleDexStorage.load();
  list.replaceChildren();
  emptyNote.hidden = fighters.length > 0;
  clearButton.hidden = fighters.length === 0;

  for (const fighter of fighters) {
    const item = document.createElement('li');
    item.className = 'dex-item';

    const card = document.createElement('article');
    card.className = 'dex-card';

    const img = document.createElement('img');
    img.className = 'dex-art';
    img.src = fighter.image;
    img.alt = `Art for ${fighter.label}`;
    img.width = 256;
    img.height = 256;

    const name = document.createElement('p');
    name.className = 'dex-name';
    name.textContent = fighter.label; // never HTML

    card.append(img, name);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn btn-small btn-danger';
    del.textContent = 'Delete';
    del.setAttribute('aria-label', `Delete ${fighter.label}`);
    del.addEventListener('click', () => {
      const result = BattleDexStorage.store(BattleDexStorage.load().filter((f) => f.id !== fighter.id));
      statusNote.textContent = result === 'ok' ? '' : "This fighter refuses to leave the arena! Couldn't delete them.";
      render();
    });

    item.append(card, del);
    list.append(item);
  }
}

clearButton.addEventListener('click', () => {
  const count = BattleDexStorage.load().length;
  if (count === 0) return;
  if (!window.confirm(`Send all ${count} saved fighter${count === 1 ? '' : 's'} packing? There's no coming back from this.`)) return;
  statusNote.textContent = BattleDexStorage.clear() ? '' : "The cleanup crew got stuck! Couldn't clear the BattleDex.";
  render();
});

// "Back to recent fight" only makes sense when this tab has a fight to go back to.
document.getElementById('back-to-fight').hidden = BattleDexStorage.loadRecentFight() === null;

render();
