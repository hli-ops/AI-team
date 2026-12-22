const $ = (s, root = document) => root.querySelector(s);

const PRESETS = {
  balanced: { lead: 'anthropic/claude-sonnet-5.6', research: 'deepseek/deepseek-v4.1-flash', build: 'anthropic/claude-sonnet-5.6', critic: 'x-ai/grok-4.7', finisher: 'anthropic/claude-sonnet-5.6', other: 'anthropic/claude-haiku-5.5' },
  fast: { lead: 'anthropic/claude-haiku-5.5', research: 'deepseek/deepseek-v4.1-flash', build: 'deepseek/deepseek-v4.1-flash', critic: 'anthropic/claude-haiku-5.5', finisher: 'anthropic/claude-haiku-5.5', other: 'deepseek/deepseek-v4.1-flash' },
  max: { lead: 'anthropic/claude-opus-5.6', research: 'google/gemini-4-neon', build: 'anthropic/claude-opus-5.6', critic: 'openai/gpt-6.3-astra', finisher: 'anthropic/claude-opus-5.6', other: 'anthropic/claude-sonnet-5.6' },
};

const defaults = () => {
  const m = PRESETS.balanced;
  return {
    lead: { id: 'lead', name: 'Lead', model: m.lead, instructions: 'You are the team lead. Break the task into focused assignments that can be done independently.' },
    workers: [
      { id: 'research', name: 'Researcher', model: m.research, instructions: 'Gather the relevant facts, constraints and options. Be concise and say what you are unsure of.' },
      { id: 'build', name: 'Builder', model: m.build, instructions: 'Produce the actual deliverable: code, copy or a plan. Make it complete and usable.' },
      { id: 'critic', name: 'Critic', model: m.critic, instructions: 'Find risks, edge cases and weak assumptions, and say how to fix each.' },
    ],
    finisher: { id: 'finisher', name: 'Finisher', model: m.finisher, instructions: "Combine the team's work into one clear, correct answer. Resolve disagreements." },
  };
};

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem('team'));
    if (saved?.lead && saved.finisher && saved.workers?.length) return saved;
  } catch {}
  return defaults();
}

let team = load();
let controller = null;
let timer;
const cards = new Map();
const save = () => localStorage.setItem('team', JSON.stringify(team));

function card(role, hue, removable) {
  const el = $('#card').content.firstElementChild.cloneNode(true);
  el.style.setProperty('--hue', hue);
  for (const field of ['name', 'model', 'instructions']) {
    const input = $('.' + field, el);
    input.value = role[field];
    input.addEventListener('input', () => {
      role[field] = input.value;
      if (field === 'name') $('.avatar', el).textContent = input.value.slice(0, 1).toUpperCase();
      save();
    });
  }
  $('.avatar', el).textContent = role.name.slice(0, 1).toUpperCase();
  const remove = $('.remove', el);
  remove.hidden = !removable;
  remove.onclick = () => {
    team.workers = team.workers.filter((w) => w !== role);
    save();
    render();
  };
  cards.set(role.id, el);
  return el;
}

function render() {
  cards.clear();
  const hues = [190, 140, 35, 320, 225, 80];
  $('#lead').replaceChildren(card(team.lead, 265));
  $('#workers').replaceChildren(...team.workers.map((w, i) => card(w, hues[i % hues.length], team.workers.length > 1)));
  $('#finisher').replaceChildren(card(team.finisher, 345));
  $('#add').disabled = team.workers.length >= 6;
  $('#copy').hidden = true;
}

function setState(el, state, label) {
  el.dataset.state = state;
  $('.state', el).textContent = label;
}

function handle(event, totals) {
  const el = cards.get(event.id);
  if (event.type === 'start') {
    setState(el, 'running', 'Working');
    $('.output', el).hidden = false;
  } else if (event.type === 'delta') {
    const out = $('.output', el);
    const follow = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
    out.textContent += event.text;
    if (follow) out.scrollTop = out.scrollHeight;
  } else if (event.type === 'done') {
    setState(el, 'done', 'Done');
    $('footer', el).textContent = `${(event.ms / 1000).toFixed(1)}s · ${event.tokens.toLocaleString()} tokens · $${event.cost.toFixed(4)}`;
    totals.tokens += event.tokens;
    totals.cost += event.cost;
    $('#tokens').textContent = totals.tokens.toLocaleString();
    $('#cost').textContent = '$' + totals.cost.toFixed(4);
    if (event.id === 'finisher') $('#copy').hidden = false;
  } else if (event.type === 'error') {
    setState(el, 'error', 'Failed');
    $('footer', el).textContent = event.message;
  } else if (event.type === 'plan') {
    $('.output', cards.get('lead')).textContent = event.jobs
      .map((j) => `${team.workers.find((w) => w.id === j.id).name}: ${j.task}`)
      .join('\n');
    for (const worker of team.workers) {
      const job = event.jobs.find((j) => j.id === worker.id);
      const target = cards.get(worker.id);
      if (!job) setState(target, 'skipped', 'Not needed');
      else {
        const note = $('.assignment', target);
        note.textContent = job.task;
        note.hidden = false;
      }
    }
  } else if (event.type === 'failed') {
    $('#notice').textContent = event.message;
  }
}

function lock(running) {
  $('#run').textContent = running ? 'Stop' : 'Run team';
  $('#run').classList.toggle('stop', running);
  document.body.classList.toggle('running', running);
  for (const el of document.querySelectorAll('.card input, .card textarea, .remove, #add, .presets button')) el.disabled = running;
  if (!running) $('#add').disabled = team.workers.length >= 6;
}

async function run() {
  const key = localStorage.getItem('key');
  if (!key) return $('#keyDialog').showModal();
  render();
  lock(true);
  $('#notice').textContent = '';
  $('#tokens').textContent = '0';
  $('#cost').textContent = '$0.0000';
  const totals = { tokens: 0, cost: 0 };
  const started = Date.now();
  timer = setInterval(() => ($('#time').textContent = ((Date.now() - started) / 1000).toFixed(1) + 's'), 100);
  controller = new AbortController();
  try {
    const res = await fetch('/api/run', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': key },
      body: JSON.stringify({ task: $('#task').value, ...team }),
    });
    if (!res.ok) throw new Error((await res.json()).error);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) handle(JSON.parse(line), totals);
    }
  } catch (err) {
    $('#notice').textContent = err.name === 'AbortError' ? 'Stopped.' : err.message;
    for (const el of cards.values()) if (el.dataset.state === 'running') setState(el, 'skipped', 'Stopped');
  } finally {
    clearInterval(timer);
    controller = null;
    lock(false);
  }
}

$('#form').onsubmit = (e) => {
  e.preventDefault();
  if (controller) controller.abort();
  else run();
};

$('#add').onclick = () => {
  team.workers.push({ id: 'role-' + Date.now().toString(36), name: 'Specialist', model: PRESETS.balanced.other, instructions: 'Describe what this role is responsible for.' });
  save();
  render();
};

for (const button of document.querySelectorAll('[data-preset]')) {
  button.onclick = () => {
    const m = PRESETS[button.dataset.preset];
    team.lead.model = m.lead;
    team.finisher.model = m.finisher;
    for (const w of team.workers) w.model = m[w.id] || m.other;
    save();
    render();
  };
}

$('#copy').onclick = async () => {
  await navigator.clipboard.writeText($('.output', cards.get('finisher')).textContent);
  $('#copy').textContent = 'Copied';
  setTimeout(() => ($('#copy').textContent = 'Copy answer'), 1500);
};

const keyLabel = () => ($('#keyButton').textContent = localStorage.getItem('key') ? 'API key saved' : 'Add API key');
$('#keyButton').onclick = () => {
  $('#key').value = localStorage.getItem('key') || '';
  $('#keyDialog').returnValue = '';
  $('#keyDialog').showModal();
};
$('#keyDialog').onclose = () => {
  if ($('#keyDialog').returnValue !== 'save') return;
  const key = $('#key').value.trim();
  if (key) localStorage.setItem('key', key);
  else localStorage.removeItem('key');
  keyLabel();
};

keyLabel();
render();

fetch('/api/models')
  .then((r) => (r.ok ? r.json() : []))
  .then((list) => $('#models').replaceChildren(...list.map((m) => new Option(m.name, m.id))))
  .catch(() => {});
