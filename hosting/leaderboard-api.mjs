import { boardModes, cleanPlayerName, scoreEntry } from '../src/scores.mjs';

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

export async function handleLeaderboard(request, scores) {
  const url = new URL(request.url);
  try {
    if (request.method === 'GET') {
      const mode = url.searchParams.get('mode');
      if (!boardModes.includes(mode)) return json({ error: 'Choose a leaderboard.' }, 400);
      const name = cleanPlayerName(url.searchParams.get('name') ?? '');
      return json(await scores.board(mode, name));
    }

    if (request.method === 'POST') {
      if (request.headers.get('origin') !== url.origin) return json({ error: 'Same-origin submissions only.' }, 403);
      const entry = await readSubmission(request);
      if (!entry) return json({ error: 'Invalid score submission.' }, 400);
      await scores.save(entry);
      return json({ saved: true, ...await scores.board(entry.mode, entry.name) });
    }

    return json({ error: 'Method not allowed.' }, 405);
  } catch {
    return json({ error: 'Leaderboard temporarily unavailable.' }, 503);
  }
}
