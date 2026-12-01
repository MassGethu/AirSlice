import { leaderboardLimit, playerKey } from '../src/scores.mjs';
import { handleLeaderboard } from './leaderboard-api.mjs';

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/api/leaderboard') return env.ASSETS.fetch(request);

    return handleLeaderboard(request, {
      async board(mode, name) {
        const [top, count, own] = await env.DB.batch([
          env.DB.prepare(
            'SELECT name, score FROM leaderboard WHERE mode = ? ORDER BY score DESC, updated_at, player_key LIMIT ?'
          ).bind(mode, leaderboardLimit),
          env.DB.prepare('SELECT COUNT(*) AS total FROM leaderboard WHERE mode = ?').bind(mode),
          env.DB.prepare(
            `SELECT me.name, me.score, 1 + (SELECT COUNT(*) FROM leaderboard other WHERE other.mode = me.mode AND
               (other.score > me.score OR (other.score = me.score AND (other.updated_at < me.updated_at OR
                 (other.updated_at = me.updated_at AND other.player_key < me.player_key))))) AS rank
             FROM leaderboard me WHERE me.mode = ? AND me.player_key = ?`
          ).bind(mode, name ? playerKey(name) : ''),
        ]);
        const player = own.results[0];
        return {
          entries: top.results,
          total: count.results[0].total,
          player: player ? { rank: player.rank, name: player.name, score: player.score } : null,
        };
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
