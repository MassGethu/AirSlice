export const boardModes = ['motion', 'pointer'];
export const leaderboardLimit = 10;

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
