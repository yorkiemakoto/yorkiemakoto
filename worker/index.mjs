import { route, reply, prompt, reserve } from './_build/js/release/build/src/src.js';

const model = 'deepseek-flash';
const maxTokens = 384;
const utf8 = new TextEncoder();
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const error = (status, message) => Response.json({ error: message }, { status, headers });
const line = (data) => utf8.encode(JSON.stringify(data) + '\n');
const stream = (body) => new Response(body, {
  headers: { ...headers, 'Content-Type': 'application/x-ndjson; charset=utf-8' },
});

async function input(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) return;
  const limit = 24576;
  if (!request.body || Number(request.headers.get('content-length')) > limit) return;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, json = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return;
    }
    json += decoder.decode(value, { stream: true });
  }
  return JSON.parse(json + decoder.decode());
}

// Only the daily pseudonym and counters reach D1. A signed turn stays in the tab.
async function visitor(request, secret) {
  const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const key = await crypto.subtle.importKey('raw', utf8.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const bytes = (...parts) => utf8.encode(JSON.stringify(parts));
  const sign = async (data) =>
    btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, data))));
  const actor = await sign(bytes(day, request.headers.get('CF-Connecting-IP') || 'local'));
  const ticket = (q, a, kind) => bytes(actor, kind, q, a);
  return {
    actor, day,
    issue: (q, a, kind = model) => sign(ticket(q, a, kind)),
    async valid(turn, action) {
      const clip = action === 'speech' && turn?.model === 'speech';
      if ((!clip && turn?.model !== model) || typeof turn.answer !== 'string' ||
          typeof turn.question !== 'string' || typeof turn.revision !== 'string' ||
          !/^[a-zA-Z0-9+/]{43}=$/.test(turn.revision)) return false;
      const sig = Uint8Array.from(atob(turn.revision), c => c.charCodeAt(0));
      return crypto.subtle.verify('HMAC', key, sig, ticket(turn.question, turn.answer, turn.model));
    },
  };
}

async function charge(db, { day, actor }, speech, amount) {
  const upsert = db.prepare(`INSERT INTO daily(day,actor,chats,speech,micro_cny)
    VALUES (?,?,?,?,?) ON CONFLICT(day,actor) DO UPDATE SET
    chats=chats+excluded.chats, speech=speech+excluded.speech,
    micro_cny=micro_cny+excluded.micro_cny`);
  const batch = [upsert.bind(day, actor, speech ? 0 : 1, speech ? 1 : 0, 0)];
  if (amount) batch.push(upsert.bind(day, 'site', 0, 0, amount));
  batch.push(db.prepare('DELETE FROM daily WHERE day < ?').bind(day));
  try {
    await db.batch(batch);
    return true;
  } catch (e) {
    if (/CHECK constraint failed/i.test(e.message)) return false;
    throw e;
  }
}

function deepseek(path, token, body) {
  return fetch('https://api.deepseek.com/' + path, {
    // Older Workers reject redirect: 'error' before sending the request.
    // Return 3xx to the existing !ok checks, never forward the bearer token.
    method: 'POST', redirect: 'manual', body, signal: AbortSignal.timeout(45000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  });
}

// SSE may split a multibyte character, or carry several events in one chunk.
async function* generate(upstream, user, text) {
  const decoder = new TextDecoder();
  let pending = '', answer = '', signed = 0;
  try {
    yield line({ cloud: true });
    for await (const chunk of upstream) {
      pending += decoder.decode(chunk, { stream: true });
      const rows = pending.split('\n');
      pending = rows.pop();
      for (const row of rows) {
        if (!row.startsWith('data:')) continue;
        const data = row.slice(5).trim();
        if (data === '[DONE]') {
          if (!answer) throw Error();
          yield line({ done: true, model, revision: await user.issue(text, answer) });
          return;
        }
        const delta = JSON.parse(data).choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta) {
          answer += delta;
          yield line({ delta });
          // Let the player queue finished phrases while the model is still
          // writing. A partial reply never authorizes follow-up context.
          const length = answer.length - signed;
          if (length >= 151 || /[。！？!?；;\n]/u.test(delta) ||
              (length >= 17 && /[，,:：、.]/u.test(delta))) {
            yield line({ speech: await user.issue(text, answer, 'speech') });
            signed = answer.length;
          }
        }
      }
    }
    throw Error();
  } catch {
    yield line({ error: '回答中断了，请稍后再试' });
  }
}

function output(events) {
  return stream(new ReadableStream({
    async pull(controller) {
      const { value, done } = await events.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() { await events.return(); },
  }));
}

async function handle(request, env) {
  const url = new URL(request.url);
  const action = route(request.method, url.pathname);
  if (!action) return error(404, '没有这个页面');
  const token = env.DEEPSEEK_API_KEY;
  if (action === 'state') {
    return Response.json({
      sources: [], memories: [], connected: !!token, tts: !!token,
      model: token ? model : '预设问答',
    }, { headers });
  }
  if (request.headers.get('Origin') !== url.origin) return error(403, '请从本站提问');
  const data = await input(request).catch(() => null);
  const text = typeof data?.text === 'string' ? data.text.trim() : '';
  if (!text || text.length > 600) return error(400, '请输入 1 至 600 字');
  if (!env.PRIVACY_KEY) return error(503, '服务正在启动');
  const user = await visitor(request, env.PRIVACY_KEY);
  const prev = await user.valid(data.previous, action) ? data.previous : null;
  const limit = error(429, '今日额度已用完，明天再聊吧（北京时间零点刷新）');
  if (action === 'speech') {
    if (!token || !prev?.answer.includes(text)) return error(403, '只能朗读本轮回复');
    if (!await charge(env.DB, user, true, reserve(true, text.length, 0))) return limit;
    const audio = await deepseek('v1/tools/tts', token, JSON.stringify({
      text, voice_id: 'tide', format: 'pcm', filter_markdown: true,
    }));
    if (!audio.ok || /json|text/i.test(audio.headers.get('content-type') || '')) {
      return error(502, '语音暂时不可用');
    }
    return new Response(audio.body, { headers: { ...headers, 'Content-Type': 'audio/pcm' } });
  }
  const record = await env.DB.prepare('SELECT body, version FROM public_profile WHERE id=1').first();
  if (!record) return error(503, '公开资料正在更新');
  const profile = JSON.parse(record.body);
  if (!token) {
    if (!await charge(env.DB, user, false, 0)) return limit;
    return stream([JSON.stringify({ delta: reply(profile, text) }),
      JSON.stringify({ done: true, model: 'local', revision: record.version }), ''].join('\n'));
  }
  const messages = [{ role: 'system', content: prompt(profile, text, prev?.question || '') }];
  if (prev) messages.push({ role: 'user', content: prev.question },
    { role: 'assistant', content: prev.answer });
  messages.push({ role: 'user', content: text });
  const body = JSON.stringify({ model, messages, max_tokens: maxTokens, stream: true,
    thinking: { type: 'disabled' } });
  if (!await charge(env.DB, user, false, reserve(false, utf8.encode(body).length, maxTokens))) {
    return limit;
  }
  const res = await deepseek('chat/completions', token, body);
  if (!res.ok || !res.body) return error(502, '暂时没法回答，请稍后再试');
  return output(generate(res.body, user, text));
}

export default {
  async fetch(request, env) {
    try { return await handle(request, env); }
    catch { return error(503, '服务暂时不可用，请稍后重试'); }
  },
};
