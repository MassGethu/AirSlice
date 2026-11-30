import { leaderboardLimit, playerKey } from '../src/scores.mjs';
import { handleLeaderboard } from './leaderboard-api.mjs';

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/api/leaderboard') return env.ASSETS.fetch(request);

    return handleLeaderboard(request, {
      async list(mode) {
        const { results } = await env.DB.prepare(
          'SELECT name, score FROM leaderboard WHERE mode = ? ORDER BY score DESC, updated_at, player_key LIMIT ?'
        ).bind(mode, leaderboardLimit).all();
        return results;
      },
      async save(entry) {
        await env.DB.prepare(
          `INSERT INTO leaderboard (mode, player_key, name, score, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (mode, player_key) DO UPDATE SET
             name = excluded.name, score = excluded.score, updated_at = excluded.updated_at
           WHERE excluded.score > leaderboard.score`
        ).bind(entry.mode, playerKey(entry.name), entry.name, entry.score, Date.now()).run();
      },
    });
  },
};
