import { getStore } from '@netlify/blobs';
import { handleLeaderboard } from '../../hosting/leaderboard-api.mjs';
import { leaderboardLimit, playerKey } from '../../src/scores.mjs';

export const config = { path: '/api/leaderboard' };

function leaderboardStore() {
  return getStore({ name: 'airslice-leaderboards', consistency: 'strong' });
}

export default function leaderboard(request) {
  return handleLeaderboard(request, {
    async list(mode) {
      return await leaderboardStore().get(mode, { type: 'json' }) ?? [];
    },
    async save({ mode, name, score }) {
      const store = leaderboardStore();
      const key = playerKey(name);

      // Keep each board bounded and use the ETag so concurrent rounds cannot overwrite each other.
      for (let attempt = 0; attempt < 8; attempt++) {
        const current = await store.getWithMetadata(mode, { type: 'json' });
        const entries = current?.data ?? [];
        const previous = entries.find((entry) => playerKey(entry.name) === key);
        if (previous?.score >= score) return;
        if (entries.length === leaderboardLimit && entries.at(-1).score >= score) return;

        const sorted = entries.filter((entry) => playerKey(entry.name) !== key);
        sorted.push({ name, score });
        sorted.sort((a, b) => b.score - a.score);

        const condition = current ? { onlyIfMatch: current.etag } : { onlyIfNew: true };
        const { modified } = await store.setJSON(mode, sorted.slice(0, leaderboardLimit), condition);
        if (modified) return;
      }
      throw new Error('Leaderboard update conflicted with other submissions.');
    },
  });
}
