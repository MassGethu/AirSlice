import { boardModes, leaderboardLimit, playerKey, scoreEntry } from './scores.mjs';

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function readSubmission(request) {
  if (!request.body || request.headers.get('content-type') !== 'application/json') return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let body = '';
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1024) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    return scoreEntry(JSON.parse(body + decoder.decode()));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/leaderboard') return env.ASSETS.fetch(request);

    try {
      if (request.method === 'GET') {
        const mode = url.searchParams.get('mode');
        if (!boardModes.includes(mode)) return json({ error: 'Choose a leaderboard.' }, 400);
        const { results } = await env.DB.prepare(
          'SELECT name, score FROM leaderboard WHERE mode = ? ORDER BY score DESC, updated_at, player_key LIMIT ?'
        ).bind(mode, leaderboardLimit).all();
        return json({ entries: results });
      }

      if (request.method === 'POST') {
        if (request.headers.get('origin') !== url.origin) return json({ error: 'Same-origin submissions only.' }, 403);
        const entry = await readSubmission(request);
        if (!entry) return json({ error: 'Invalid score submission.' }, 400);
        await env.DB.prepare(
          `INSERT INTO leaderboard (mode, player_key, name, score, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (mode, player_key) DO UPDATE SET
             name = excluded.name, score = excluded.score, updated_at = excluded.updated_at
           WHERE excluded.score > leaderboard.score`
        ).bind(entry.mode, playerKey(entry.name), entry.name, entry.score, Date.now()).run();
        return json({ saved: true });
      }

      return json({ error: 'Method not allowed.' }, 405);
    } catch {
      return json({ error: 'Leaderboard temporarily unavailable.' }, 503);
    }
  },
};
