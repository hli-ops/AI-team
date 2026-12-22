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
      { id: 'architect', name: 'Architect', model: 'openai/gpt-6.3-astra', instructions: 'Design the structure and the steps before anything is built.' },
      { id: 'design', name: 'Designer', model: 'google/gemini-4-neon', instructions: 'Shape the look, layout and user experience.' },
      { id: 'writer', name: 'Writer', model: 'anthropic/claude-sonnet-5.6', instructions: 'Write clear, engaging text in the right tone.' },
      { id: 'analyst', name: 'Analyst', model: 'deepseek/deepseek-v4.1-flash', instructions: 'Work through numbers, data and comparisons, showing your reasoning.' },
      { id: 'tester', name: 'Tester', model: 'deepseek/deepseek-v4.1-flash', instructions: 'Write test cases and find where the work would break.' },
      { id: 'facts', name: 'Fact Checker', model: 'anthropic/claude-haiku-5.5', instructions: 'Check claims and flag anything doubtful or unverified.' },
      { id: 'marketer', name: 'Strategist', model: 'x-ai/grok-4.7', instructions: 'Think about the audience, goals and how to win them over.' },
    ],
    finisher: { id: 'finisher', name: 'Finisher', model: m.finisher, instructions: "Combine the team's work into one clear, correct answer. Resolve disagreements." },
  };
};

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem('team2'));
    if (saved?.lead && saved.finisher && saved.workers?.length) return saved;
  } catch {}
  return defaults();
}

let team = load();
let controller = null;
let timer;
const cards = new Map();
let library = [];

// Every model, grouped by company, plus the current choice if the list lacks it.
function fill(select, current) {
  const groups = new Map();
  for (const m of [...library].sort((a, b) => a.id.localeCompare(b.id))) {
    const company = m.id.split('/')[0];
    if (!groups.has(company)) groups.set(company, Object.assign(document.createElement('optgroup'), { label: company }));
    groups.get(company).append(new Option(m.name, m.id));
  }
  const star = Object.assign(document.createElement('optgroup'), { label: '⭐ Featured' });
  for (const m of library.filter((m) => /claude-(fable-5\.2|opus-(5\.6|5|4\.8)|sonnet-5\.6)$|codex|gpt-6\.3|gemini-4|grok-4\.7/.test(m.id) && !/:|batch/.test(m.id))) star.append(new Option(m.name, m.id));
  select.replaceChildren(...(star.children.length ? [star] : []), ...groups.values());
  if (!library.some((m) => m.id === current)) select.prepend(new Option(current, current));
  select.value = current;
}
const save = () => localStorage.setItem('team2', JSON.stringify(team));

function card(role, hue, removable) {
  const el = $('#card').content.firstElementChild.cloneNode(true);
  el.style.setProperty('--hue', hue);
  fill($('.model', el), role.model);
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
  const hues = [190, 140, 35, 320, 225, 80, 15, 265, 55, 170, 290, 110];
  $('#lead').replaceChildren(card(team.lead, 265));
  $('#workers').replaceChildren(...team.workers.map((w, i) => card(w, hues[i % hues.length], team.workers.length > 1)));
  $('#finisher').replaceChildren(card(team.finisher, 345));
  $('#add').disabled = team.workers.length >= 12;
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
  } else if (event.type === 'finished') {
    remember();
  } else if (event.type === 'failed') {
    $('#notice').textContent = event.message;
  }
}

function lock(running) {
  $('#run').textContent = running ? 'Stop' : 'Run team';
  $('#run').classList.toggle('stop', running);
  document.body.classList.toggle('running', running);
  for (const el of document.querySelectorAll('.card input, .card select, .card textarea, .remove, #add, .presets button')) el.disabled = running;
  if (!running) $('#add').disabled = team.workers.length >= 12;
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

// Model library and the one-click mixed team
const DREAM = { lead: 'anthropic/', research: 'perplexity/', build: 'anthropic/', critic: 'x-ai/', architect: 'openai/', design: 'google/', writer: 'moonshotai/', analyst: 'qwen/', tester: 'deepseek/', facts: 'perplexity/', marketer: 'x-ai/', finisher: 'openai/' };
const LIKE = { 'anthropic/': /sonnet/, 'openai/': /gpt-\d/, 'google/': /gemini/, 'x-ai/': /grok/, 'perplexity/': /sonar/ };
const SKIP = /image|audio|free|mini|nano|lite|preview|oss|deep-research|multi-agent|custom|guard|embed/;
const roles = () => [team.lead, ...team.workers, team.finisher];

function dreamTeam() {
  for (const r of roles()) {
    const pre = DREAM[r.id];
    const found = library.filter((m) => pre && m.id.startsWith(pre) && !SKIP.test(m.id)).sort((a, b) => b.created - a.created);
    const best = found.find((m) => LIKE[pre]?.test(m.id)) || found[0];
    if (best) r.model = best.id;
  }
  save();
  render();
}

function showLibrary() {
  const q = $('#search').value.toLowerCase();
  const hits = library.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(q));
  $('#count').textContent = `${hits.length} models`;
  $('#list').replaceChildren(...hits.map((m) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = m.name;
    b.title = m.id;
    b.onclick = () => {
      if (controller) return;
      const role = roles().find((r) => r.id === $('#target').value);
      if (!role) return;
      role.model = m.id;
      save();
      render();
      $('#notice').textContent = `${m.name} is now your ${role.name}.`;
    };
    return b;
  }));
}

$('#search').oninput = showLibrary;
$('#target').onfocus = () => {
  const chosen = $('#target').value;
  $('#target').replaceChildren(...roles().map((r) => new Option(r.name, r.id)));
  if (roles().some((r) => r.id === chosen)) $('#target').value = chosen;
};
$('#target').onfocus();
$('#dream').onclick = dreamTeam;

fetch('/api/models')
  .then((r) => (r.ok ? r.json() : []))
  .then((list) => {
    library = list;
    $('#models').replaceChildren(...list.map((m) => new Option(m.name, m.id)));
    showLibrary();
    if (controller) return;
    if (!localStorage.getItem('team2')) dreamTeam();
    else render();
  })
  .catch(() => {});

// Missions, file attach, history, download and follow-up
const MISSIONS = {
  '🎓 Explain it': 'Teach me this topic from the basics, with examples and a short check of my understanding: ',
  '🧠 Quiz me': 'Write a 10-question quiz with an answer key and explanations about: ',
  '📅 Study plan': 'Build a realistic study plan. My subject, exam date and free hours are: ',
  '✍️ Essay feedback': 'Give feedback that helps me improve this essay myself. Do not rewrite it for me:\n',
  '💻 Code review': 'Review this code for bugs, security and clarity, and explain each fix:\n',
  '🚀 Business plan': 'Make a lean business plan with risks and first steps for: ',
  '📝 Meeting notes': 'Turn these notes into decisions, owners and next actions:\n',
  '📧 Email': 'Draft a clear, professional email about: ',
};
for (const [label, text] of Object.entries(MISSIONS)) {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
  b.onclick = () => { if (!controller) { $('#task').value = text; $('#task').focus(); } };
  $('#missions').append(b);
}

$('#file').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  const whole = `${$('#task').value}\n\n--- ${file.name} ---\n${text}`;
  $('#task').value = whole.slice(0, 20000);
  $('#notice').textContent = whole.length > 20000 ? 'File was too long, so the end was cut off.' : `${file.name} added.`;
  e.target.value = '';
};

const past = () => { try { return JSON.parse(localStorage.getItem('history')) || []; } catch { return []; } };
const answer = () => $('#finisher .output')?.textContent || '';

function showHistory() {
  $('#past').replaceChildren(...past().map((h) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: h.task.slice(0, 60) });
    b.onclick = () => {
      if (controller) return;
      $('#task').value = h.task;
      const out = $('#finisher .output');
      out.textContent = h.answer;
      out.hidden = false;
      $('#copy').hidden = false;
      out.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    return b;
  }));
}

function remember() {
  if (!answer()) return;
  try { localStorage.setItem('history', JSON.stringify([{ task: $('#task').value, answer: answer() }, ...past()].slice(0, 20))); } catch {}
  showHistory();
}

$('#download').onclick = () => {
  if (!answer()) return;
  const url = URL.createObjectURL(new Blob([`# Task\n${$('#task').value}\n\n# Answer\n${answer()}\n`], { type: 'text/markdown' }));
  Object.assign(document.createElement('a'), { href: url, download: 'ai-team-answer.md' }).click();
  URL.revokeObjectURL(url);
};
$('#follow').onclick = () => {
  if (controller || !answer()) return;
  $('#task').value = `Previous answer:\n${answer().slice(0, 15000)}\n\nMy follow-up: `;
  $('#task').focus();
};
$('#wipe').onclick = () => { localStorage.removeItem('history'); showHistory(); };
showHistory();

// Every role gets a free model, mixing the newest ones
$('#freeteam').onclick = () => {
  const free = library.filter((m) => m.id.endsWith(':free') && !/guard|embed|safety/.test(m.id)).sort((a, b) => b.created - a.created);
  if (!free.length) return ($('#notice').textContent = 'No free models loaded yet. Refresh and try again.');
  roles().forEach((r, i) => (r.model = free[i % free.length].id));
  save();
  render();
  $('#notice').textContent = 'Every role now uses a free model.';
};
