import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// A stand-in for OpenRouter. The model name "broken" fails.
const upstream = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const { model, messages } = JSON.parse(body);
  if (model === 'broken') {
    res.writeHead(400, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: { message: 'No such model' } }));
  }
  const text = messages[1].content.includes('Reply with JSON')
    ? '{"tasks":[{"role":"a","task":"do A"},{"role":"b","task":"do B"}]}'
    : `${model} says hi`;
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
  res.end(`data: ${JSON.stringify({ choices: [], usage: { total_tokens: 5, cost: 0.001 } })}\n\ndata: [DONE]\n\n`);
});
await new Promise((r) => upstream.listen(0, r));
process.env.OPENROUTER_BASE_URL = `http://localhost:${upstream.address().port}`;
const { server } = await import('../server.js');
await new Promise((r) => server.listen(0, r));
after(() => { server.close(); upstream.close(); });

const url = `http://localhost:${server.address().port}/api/run`;
const role = (id, model = id) => ({ id, name: id, model, instructions: 'x' });
const post = (body, key = 'k') => fetch(url, { method: 'POST', headers: { 'x-api-key': key }, body: JSON.stringify(body) });
const events = async (res) => (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
const team = { task: 't', lead: role('lead'), workers: [role('a'), role('b'), role('c')], finisher: role('finisher') };

test('lead assigns only the needed specialists, then the finisher runs', async () => {
  const log = await events(await post(team));
  assert.deepEqual(log.filter((e) => e.type === 'done').map((e) => e.id).sort(), ['a', 'b', 'finisher', 'lead']);
  assert.equal(log.at(-1).type, 'finished');
});

test('one failing specialist does not stop the run', async () => {
  const log = await events(await post({ ...team, workers: [role('a', 'broken'), role('b')] }));
  assert.equal(log.find((e) => e.type === 'error').message, 'No such model');
  assert.equal(log.at(-1).type, 'finished');
});

test('a run without a key is refused', async () => {
  assert.equal((await post(team, '')).status, 400);
});
