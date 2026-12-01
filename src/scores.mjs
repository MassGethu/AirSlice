export const boardModes = ['motion', 'pointer'];
export const leaderboardLimit = 10;
// Every player's best score is kept so anyone can see their rank, not only the top ten.
export const storedPlayerLimit = 5000;

export function cleanPlayerName(value) {
  if (typeof value !== 'string') return '';
  const name = value.normalize('NFC').trim().replace(/\s+/gu, ' ');
  if (!name || [...name].length > 24 || /[\p{Cc}\p{Cf}]/u.test(name)) return '';
  return name;
}

export function scoreEntry(entry) {
  const name = cleanPlayerName(entry?.name);
  if (!name || !boardModes.includes(entry?.mode) ||
      !Number.isSafeInteger(entry.score) || entry.score < 1 || entry.score > 1000000) return null;
  return { name, mode: entry.mode, score: entry.score };
}

export function playerKey(name) {
  return name.toLowerCase().normalize('NFC');
}

// Highest score first; on a tie, whoever set it first stays ahead.
export function compareEntries(a, b) {
  return b.score - a.score || (a.at ?? 0) - (b.at ?? 0);
}

// Turn a full sorted board into what players see: the top ten, the player count and one player's rank.
export function summarizeBoard(sorted, name) {
  const key = name ? playerKey(name) : '';
  const index = key ? sorted.findIndex((entry) => playerKey(entry.name) === key) : -1;
  return {
    entries: sorted.slice(0, leaderboardLimit).map(({ name, score }) => ({ name, score })),
    total: sorted.length,
    player: index < 0 ? null : { rank: index + 1, name: sorted[index].name, score: sorted[index].score },
  };
}
