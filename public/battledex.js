// BattleDex page: lists the saved fighters as display-only cards.
// Storage helpers come from battledex-storage.js (BattleDexStorage).

const list = document.getElementById('battledex-list');
const emptyNote = document.getElementById('battledex-empty');
const statusNote = document.getElementById('battledex-status');
const clearButton = document.getElementById('clear-all');
const countNote = document.getElementById('battledex-count');

/** Draw the saved fighters: a card (name, art, move) plus a separate delete button. */
function render() {
  const fighters = BattleDexStorage.load();
  list.replaceChildren();
  emptyNote.hidden = fighters.length > 0;
  clearButton.hidden = fighters.length === 0;
  countNote.textContent = fighters.length === 0 ? '' : `${fighters.length} fighter${fighters.length === 1 ? '' : 's'} collected`;

  for (const fighter of fighters) {
    const item = document.createElement('li');
    item.className = 'dex-item';

    // Same three-part card as the result view: name, art window, signature move.
    const card = document.createElement('article');
    card.className = 'tcard dex-card';

    const name = document.createElement('h3');
    name.className = 'tcard-name dex-name';
    name.textContent = fighter.label; // never HTML

    const artWindow = document.createElement('div');
    artWindow.className = 'tcard-art';
    const img = document.createElement('img');
    img.className = 'dex-art';
    img.src = fighter.image;
    img.alt = `Art for ${fighter.label}`;
    img.width = 256;
    img.height = 256;
    artWindow.append(img);

    // Fighters saved before moves existed have none: show a neutral line.
    const move = document.createElement('div');
    move.className = 'tcard-move';
    const moveName = document.createElement('p');
    moveName.className = 'move-name';
    moveName.textContent = fighter.move ? fighter.move.name : 'Mystery move'; // never HTML
    const moveDesc = document.createElement('p');
    moveDesc.className = 'move-desc';
    moveDesc.textContent = fighter.move ? fighter.move.description : 'Saved before moves existed.';
    move.append(moveName, moveDesc);

    card.append(name, artWindow, move);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'dex-delete';
    del.textContent = '×';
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

const clearDialog = document.getElementById('clear-dialog');
const clearDialogText = document.getElementById('clear-dialog-text');

// "Clear all" opens a custom dialog instead of the browser confirm().
clearButton.addEventListener('click', () => {
  const count = BattleDexStorage.load().length;
  if (count === 0) return;
  clearDialogText.textContent = `${count} fighter${count === 1 ? '' : 's'} will be removed from the BattleDex. This can't be undone.`;
  clearDialog.showModal();
});

document.getElementById('clear-cancel').addEventListener('click', () => clearDialog.close());

// A click on the backdrop lands on the <dialog> itself; clicks inside land on its children.
clearDialog.addEventListener('click', (event) => {
  if (event.target === clearDialog) clearDialog.close();
});

document.getElementById('clear-confirm').addEventListener('click', () => {
  clearDialog.close();
  statusNote.textContent = BattleDexStorage.clear() ? '' : "The cleanup crew got stuck! Couldn't clear the BattleDex.";
  render();
});

// "Back to recent fight" only makes sense when this tab has a fight to go back to.
document.getElementById('back-to-fight').hidden = BattleDexStorage.loadRecentFight() === null;

render();
