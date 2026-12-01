import { getStore } from '@netlify/blobs';
import { handleLeaderboard } from '../../hosting/leaderboard-api.mjs';
import { compareEntries, playerKey, storedPlayerLimit, summarizeBoard } from '../../src/scores.mjs';

export const config = { path: '/api/leaderboard' };

function leaderboardStore() {
  return getStore({ name: 'airslice-leaderboards', consistency: 'strong' });
}

export default function leaderboard(request) {
  return handleLeaderboard(request, {
    async board(mode, name) {
      const entries = await leaderboardStore().get(mode, { type: 'json' }) ?? [];
      return summarizeBoard(entries, name);
    },
    async save({ mode, name, score }) {
      const store = leaderboardStore();
      const key = playerKey(name);

      // One entry per name (case-insensitive) holding that player's best score.
      // The ETag check stops concurrent rounds from overwriting each other.
      for (let attempt = 0; attempt < 8; attempt++) {
        const current = await store.getWithMetadata(mode, { type: 'json' });
        const entries = current?.data ?? [];
        const previous = entries.find((entry) => playerKey(entry.name) === key);
        if (previous?.score >= score) return;
        if (entries.length >= storedPlayerLimit && entries.at(-1).score >= score) return;

        const sorted = entries.filter((entry) => playerKey(entry.name) !== key);
        sorted.push({ name, score, at: Date.now() });
        sorted.sort(compareEntries);

        const condition = current ? { onlyIfMatch: current.etag } : { onlyIfNew: true };
        const { modified } = await store.setJSON(mode, sorted.slice(0, storedPlayerLimit), condition);
        if (modified) return;
      }
      throw new Error('Leaderboard update conflicted with other submissions.');
    },
  });
}
