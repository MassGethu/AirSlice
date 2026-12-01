import { boardModes, compareEntries, playerKey, scoreEntry, summarizeBoard } from './scores.mjs';

const endpoint = new URL('../api/leaderboard', import.meta.url);
const shared = document.documentElement.hasAttribute('data-shared-scores');
const key = 'airslice:leaderboard';
const devicePlayerLimit = 200;
let deviceEntries = [];

try {
  const saved = JSON.parse(localStorage.getItem(key) || '[]');
  if (Array.isArray(saved)) {
    deviceEntries = saved.flatMap((item) => {
      const entry = scoreEntry(item);
      return entry ? [{ ...entry, at: Number(item.at) || 0 }] : [];
    });
  }
} catch { /* The leaderboard still works for this session. */ }

function deviceBoard(mode, name) {
  return summarizeBoard(deviceEntries.filter((entry) => entry.mode === mode), name);
}

// Keeps one best score per name on this device and returns the board as that player sees it.
export function recordOnDevice(entry) {
  const index = deviceEntries.findIndex((saved) =>
    saved.mode === entry.mode && playerKey(saved.name) === playerKey(entry.name));
  if (index < 0 || deviceEntries[index].score < entry.score) {
    if (index >= 0) deviceEntries.splice(index, 1);
    deviceEntries.push({ ...entry, at: Date.now() });
    deviceEntries.sort(compareEntries);
    deviceEntries = boardModes.flatMap((mode) =>
      deviceEntries.filter((saved) => saved.mode === mode).slice(0, devicePlayerLimit));
    try { localStorage.setItem(key, JSON.stringify(deviceEntries)); }
    catch { /* Keep the current session rankings. */ }
  }
  return deviceBoard(entry.mode, entry.name);
}

async function sharedRequest(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Leaderboard unavailable');
  return response.json();
}

// Resolves with the shared board for this player, or undefined when scores are only kept locally.
export function submitSharedScore(entry) {
  if (!shared) return;
  return sharedRequest(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  });
}

export function playerCount(total) {
  return `${total.toLocaleString()} ${total === 1 ? 'player' : 'players'}`;
}

function boardRow({ rank, name, score }, isPlayer) {
  const row = document.createElement('li');
  row.className = 'board-row';
  if (rank <= 3) row.dataset.medal = String(rank);
  if (isPlayer) row.classList.add('is-player');

  const rankCell = document.createElement('span');
  rankCell.className = 'board-rank';
  rankCell.textContent = String(rank);

  const nameCell = document.createElement('span');
  nameCell.className = 'board-name';
  const nameText = document.createElement('bdi');
  nameText.textContent = name;
  nameCell.append(nameText);
  if (isPlayer) {
    const you = document.createElement('span');
    you.className = 'board-you';
    you.textContent = 'You';
    nameCell.append(you);
  }

  const scoreCell = document.createElement('span');
  scoreCell.className = 'board-score';
  scoreCell.textContent = score.toLocaleString();

  row.append(rankCell, nameCell, scoreCell);
  return row;
}

export function connectLeaderboard({ dialog, status, rows, foot, openButtons, onOpen, getPlayerName }) {
  const buttons = [...dialog.querySelectorAll('[data-board-mode]')];
  let requestNumber = 0;
  let mode = 'motion';

  async function showBoard(nextMode) {
    mode = nextMode;
    const request = ++requestNumber;
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.boardMode === mode));
    }

    const name = getPlayerName();
    rows.setAttribute('aria-busy', 'true');
    status.textContent = rows.childElementCount ? '' : 'Loading scores…';
    let board = deviceBoard(mode, name);
    let scope = 'This browser';
    if (shared) {
      try {
        const url = new URL(endpoint);
        url.searchParams.set('mode', mode);
        if (name) url.searchParams.set('name', name);
        board = await sharedRequest(url);
        scope = 'All players';
      } catch {
        scope = 'Shared scores unavailable · this browser';
      }
    }
    if (request !== requestNumber || !dialog.open) return;

    const { entries, total, player } = board;
    const playerRank = player?.rank ?? 0;
    const items = entries.map((entry, index) => boardRow({ ...entry, rank: index + 1 }, index + 1 === playerRank));
    if (player && playerRank > entries.length) {
      const gap = document.createElement('li');
      gap.className = 'board-gap';
      gap.setAttribute('aria-hidden', 'true');
      items.push(gap, boardRow(player, true));
    }
    rows.replaceChildren(...items);
    rows.removeAttribute('aria-busy');
    rows.hidden = !entries.length;

    status.textContent = entries.length ? '' : 'No scores yet. Be the first.';
    foot.textContent = entries.length
      ? `${scope} · ${playerCount(total)} · best score per name`
      : scope;
  }

  for (const button of buttons) {
    button.addEventListener('click', () => showBoard(button.dataset.boardMode));
  }
  for (const button of openButtons) {
    button.addEventListener('click', () => {
      const initialMode = onOpen();
      rows.replaceChildren();
      dialog.showModal();
      showBoard(initialMode);
    });
  }

  return (entryMode) => {
    if (dialog.open && mode === entryMode) showBoard(mode);
  };
}
