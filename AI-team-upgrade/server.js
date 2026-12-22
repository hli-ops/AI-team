import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runTeam, validate } from './team.js';

const UPSTREAM = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';
const PUBLIC = new URL('./public/', import.meta.url);
const FILES = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 200_000) throw new Error('Request is too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

let models = { at: 0, list: [] };
async function listModels() {
  if (Date.now() - models.at < 3_600_000) return models.list;
  const res = await fetch(`${UPSTREAM}/models`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Model list failed (${res.status})`);
  const { data } = await res.json();
  models = { at: Date.now(), list: data.filter((m) => m.architecture?.output_modalities?.includes('text') ?? true).map((m) => ({ id: m.id, name: m.name, created: m.created })) };
  return models.list;
}

export const server = http.createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  try {
    if (path === '/health') return json(res, 200, { ok: true });
    if (path === '/api/models') return json(res, 200, await listModels());

    if (path === '/api/run' && req.method === 'POST') {
      let input, key;
      try {
        key = String(req.headers['x-api-key'] || '').trim();
        if (!key) throw new Error('Add your OpenRouter API key first');
        input = validate(await readBody(req));
      } catch (err) {
        return json(res, 400, { error: err.message });
      }
      const abort = new AbortController();
      res.on('close', () => abort.abort());
      res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-cache' });
      const send = (event) => res.writableEnded || res.write(JSON.stringify(event) + '\n');
      await runTeam({ ...input, key, baseUrl: UPSTREAM, signal: abort.signal, send });
      return res.end();
    }

    const file = FILES[path];
    if (!file) return json(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'content-type': `${file[1]}; charset=utf-8` });
    res.end(await readFile(new URL(file[0], PUBLIC)));
  } catch (err) {
    console.error(err.message);
    if (!res.headersSent) json(res, 502, { error: err.message });
    else res.end();
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = process.env.PORT || 8080;
  server.listen(port, '0.0.0.0', () => console.log(`AI-team listening on ${port}`));
}
