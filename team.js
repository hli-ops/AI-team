// The team run: the lead plans, workers run in parallel, the finisher combines.

export function validate(body) {
  const text = (v, max, label) => {
    if (typeof v !== 'string' || !v.trim()) throw new Error(`${label} is empty`);
    return v.trim().slice(0, max);
  };
  const role = (r) => ({
    id: text(r?.id, 40, 'Role id'),
    name: text(r?.name, 40, 'Role name'),
    model: text(r?.model, 100, `Model for ${r?.name}`),
    instructions: text(r?.instructions, 2000, `Instructions for ${r?.name}`),
  });
  const workers = body?.workers;
  if (!Array.isArray(workers) || workers.length < 1 || workers.length > 12) {
    throw new Error('A team needs 1 to 12 specialists');
  }
  return {
    task: text(body.task, 20_000, 'Task'),
    lead: role(body.lead),
    workers: workers.map(role),
    finisher: role(body.finisher),
  };
}

// Returns the lead's assignments. A reply that can't be read gives everyone the whole task.
export function parsePlan(reply, workers, task) {
  try {
    const plan = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1));
    const jobs = workers.flatMap((w) => {
      const found = plan.tasks.find((t) => t.role === w.id);
      return found?.task ? [{ worker: w, task: String(found.task) }] : [];
    });
    if (jobs.length) return jobs;
  } catch {}
  return workers.map((worker) => ({ worker, task }));
}

async function ask({ role, prompt, key, baseUrl, signal, send }) {
  const started = Date.now();
  send({ type: 'start', id: role.id });
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-title': 'AI-team' },
      body: JSON.stringify({
        model: role.model,
        stream: true,
        usage: { include: true },
        messages: [
          { role: 'system', content: role.instructions },
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error?.message || `Model request failed (${res.status})`);
    }

    let output = '';
    let usage;
    let buffer = '';
    const decoder = new TextDecoder();
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data: ') || line.includes('[DONE]')) continue;
        const data = JSON.parse(line.slice(6));
        if (data.error) throw new Error(data.error.message);
        const delta = data.choices?.[0]?.delta?.content;
        if (delta) {
          output += delta;
          send({ type: 'delta', id: role.id, text: delta });
        }
        if (data.usage) usage = data.usage;
      }
    }
    if (!output) throw new Error('The model returned nothing');
    send({ type: 'done', id: role.id, ms: Date.now() - started, tokens: usage?.total_tokens ?? 0, cost: usage?.cost ?? 0 });
    return output;
  } catch (err) {
    send({ type: 'error', id: role.id, message: err.message });
    throw err;
  }
}

export async function runTeam({ task, lead, workers, finisher, ...shared }) {
  const { send } = shared;
  try {
    const roster = workers.map((w) => `- ${w.id}: ${w.name}. ${w.instructions}`).join('\n');
    const reply = await ask({
      ...shared,
      role: lead,
      prompt: `Task:\n${task}\n\nYour team:\n${roster}\n\nGive each specialist who is needed one self-contained assignment. Leave out any who are not needed. Reply with JSON only: {"tasks":[{"role":"<id>","task":"<assignment>"}]}`,
    });
    const jobs = parsePlan(reply, workers, task);
    send({ type: 'plan', jobs: jobs.map((j) => ({ id: j.worker.id, task: j.task })) });

    const results = await Promise.allSettled(
      jobs.map((j) => ask({ ...shared, role: j.worker, prompt: `Overall task:\n${task}\n\nYour assignment:\n${j.task}` })),
    );
    const work = results.flatMap((r, i) => (r.status === 'fulfilled' ? [`## ${jobs[i].worker.name}\n${r.value}`] : []));
    if (!work.length) throw new Error('Every specialist failed');

    await ask({ ...shared, role: finisher, prompt: `Task:\n${task}\n\nYour team's work:\n\n${work.join('\n\n')}\n\nWrite the final answer.` });
    send({ type: 'finished' });
  } catch (err) {
    send({ type: 'failed', message: err.message });
  }
}
