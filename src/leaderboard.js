import { boardModes, leaderboardLimit, playerKey, scoreEntry } from './scores.mjs';

const endpoint = new URL('../api/leaderboard', import.meta.url);
const shared = document.documentElement.hasAttribute('data-shared-scores');
const key = 'airslice:leaderboard';
let deviceEntries = [];

try {
  const saved = JSON.parse(localStorage.getItem(key) || '[]');
  if (Array.isArray(saved)) deviceEntries = saved.map(scoreEntry).filter(Boolean);
} catch { /* The leaderboard still works for this session. */ }

export function recordOnDevice(entry) {
  const index = deviceEntries.findIndex((saved) =>
    saved.mode === entry.mode && playerKey(saved.name) === playerKey(entry.name));
  if (index >= 0 && deviceEntries[index].score >= entry.score) return;

  if (index >= 0) deviceEntries.splice(index, 1);
  deviceEntries.push(entry);
  deviceEntries.sort((a, b) => b.score - a.score);
  deviceEntries = boardModes.flatMap((mode) =>
    deviceEntries.filter((saved) => saved.mode === mode).slice(0, leaderboardLimit));
  try { localStorage.setItem(key, JSON.stringify(deviceEntries)); }
  catch { /* Keep the current session rankings. */ }
}

async function sharedRequest(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Leaderboard unavailable');
  return response.json();
}

export function submitSharedScore(entry) {
  if (!shared) return;
  return sharedRequest(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  });
}

export function connectLeaderboard({ dialog, status, rows, openButtons, onOpen }) {
  const buttons = [...dialog.querySelectorAll('[data-board-mode]')];
  let requestNumber = 0;
  let mode = 'motion';

  async function showBoard(nextMode) {
    mode = nextMode;
    const request = ++requestNumber;
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.boardMode === mode));
    }

    rows.replaceChildren();
    status.textContent = 'Loading scores…';
    let entries = deviceEntries.filter((entry) => entry.mode === mode);
    let scope = 'This browser';
    if (shared) {
      try {
        const url = new URL(endpoint);
        url.searchParams.set('mode', mode);
        ({ entries } = await sharedRequest(url));
        scope = 'Shared across players';
      } catch {
        scope = 'Shared scores unavailable. Showing this browser’s scores';
      }
    }
    if (request !== requestNumber || !dialog.open) return;

    status.textContent = entries.length ? scope : `${scope}. No scores yet.`;
    for (const [index, entry] of entries.entries()) {
      const row = document.createElement('tr');
      const rank = row.insertCell();
      rank.textContent = String(index + 1);
      const name = row.insertCell();
      name.dir = 'auto';
      name.textContent = entry.name;
      row.insertCell().textContent = entry.score.toLocaleString();
      rows.append(row);
    }
    rows.closest('table').hidden = !entries.length;
  }

  for (const button of buttons) {
    button.addEventListener('click', () => showBoard(button.dataset.boardMode));
  }
  for (const button of openButtons) {
    button.addEventListener('click', () => {
      const initialMode = onOpen();
      dialog.showModal();
      showBoard(initialMode);
    });
  }

  return (entryMode) => {
    if (dialog.open && mode === entryMode) showBoard(mode);
  };
}
