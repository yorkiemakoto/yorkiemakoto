import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../index.mjs';

const origin = 'https://echo.example';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const ask = '/api/chat/stream';

function fixture(cloud = false) {
  const db = new DatabaseSync(':memory:');
  db.exec(read('migrations/0001_public.sql'));
  db.prepare("INSERT INTO public_profile VALUES(1,'test',?)").run(read('public.json'));
  const env = {
    PRIVACY_KEY: 'test',
    DEEPSEEK_API_KEY: cloud ? 'test' : undefined,
    DB: {
      prepare(sql) {
        const stmt = db.prepare(sql);
        return { bind: (...args) => () => stmt.run(...args), first: () => stmt.get() };
      },
      batch(operations) {
        db.exec('BEGIN');
        try {
          operations.forEach(op => op());
          db.exec('COMMIT');
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      },
    },
  };
  const request = (path, data, ip = '192.0.2.1', from = origin) =>
    worker.fetch(new Request(origin + path, data ? {
      method: 'POST', headers: { Origin: from, 'CF-Connecting-IP': ip, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    } : {}), env);
  return { db, request };
}

test('only the public routes are served and requests are bounded', async () => {
  const { request } = fixture();
  for (const path of ['agent', 'restore', 'export', 'config', 'sources', 'memories']) {
    assert.equal((await request('/api/' + path)).status, 404);
    assert.equal((await request('/api/' + path, {})).status, 404);
  }
  assert.equal((await request(ask, { text: 'a' }, undefined, 'https://other.example')).status, 403);
  assert.equal((await request(ask, { text: 'a'.repeat(601) })).status, 400);
  assert.equal((await request(ask, { text: 'a', other: 'x'.repeat(25000) })).status, 400);
  assert.equal((await (await request('/api/state')).json()).tts, false);
});

test('no-key mode uses public replies and an atomic daily limit, without retaining text or IPs', async () => {
  const { db, request } = fixture();
  const requests = await Promise.all(Array.from({ length: 11 }, () => request(ask, { text: 'MoonBit-secret' })));
  assert.equal(requests.filter(r => r.status === 200).length, 10);
  assert.equal(requests.filter(r => r.status === 429).length, 1);
  assert.match(await requests.find(r => r.ok).text(), /MoonBit/);
  assert.equal((await request(ask, { text: 'a' }, '192.0.2.2')).status, 200);
  const rows = db.prepare('SELECT * FROM daily').all();
  assert.equal(rows.length, 2);
  assert.doesNotMatch(JSON.stringify(rows), /192\.0\.2|secret/);
});

test('site budget exhaustion rolls back the visitor counter before upstream fetch', async () => {
  const { db, request } = fixture(true);
  db.exec("INSERT INTO daily VALUES(date('now','+8 hours'),'site',0,0,3000000)");
  assert.equal((await request(ask, { text: '你好' })).status, 429);
  assert.equal(db.prepare('SELECT count(*) AS n FROM daily').get().n, 1);
});

test('split UTF-8 SSE, signed context and speech of an approved clip only', async (t) => {
  const { request } = fixture(true);
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    sent.push(JSON.parse(init.body));
    if (url.endsWith('/tts')) return new Response(new Uint8Array([0, 0]));
    const sse = 'data: {"choices":[{"delta":{"content":"你好","reasoning_content":"hidden"}}]}\r\n\ndata: [DONE]\n\n';
    return new Response(new ReadableStream({ start(c) {
      for (const byte of new TextEncoder().encode(sse)) c.enqueue(Uint8Array.of(byte));
      c.close();
    } }));
  });
  const text = 'Echo 是什么？';
  const res = await request(ask, { text });
  const lines = (await res.text()).trim().split('\n').map(JSON.parse);
  assert.deepEqual(lines[1], { delta: '你好' });
  const previous = { ...lines[2], question: text, answer: '你好' };
  assert.ok(previous.done);
  assert.match(sent[0].messages[0].content, /起点/);
  await (await request(ask, { previous, text: '为什么？' })).text();
  assert.equal(sent[1].messages.length, 4);
  const speech = '/api/speech';
  assert.equal((await request(speech, { text: '你好', previous })).status, 200);
  assert.equal((await request(speech, { text: '其他内容', previous })).status, 403);
  assert.equal((await request(speech, { text: '你好', previous }, '192.0.2.3')).status, 403);
  previous.question = 'changed';
  assert.equal((await request(speech, { text: '你好', previous })).status, 403);
  assert.equal(sent.length, 3);
});

test('a streamed phrase can be spoken before completion but cannot supply chat context', async (t) => {
  const { request } = fixture(true);
  let finish;
  let messages;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/tts')) return new Response(new Uint8Array([0, 0]));
    messages = JSON.parse(init.body).messages;
    const encoder = new TextEncoder();
    return new Response(new ReadableStream({ start(controller) {
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"嗨。"}}]}\n\n'));
      finish = () => {
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      };
    } }));
  });
  const text = '你好';
  const reader = (await request(ask, { text })).body.getReader();
  const packet = async () => JSON.parse(new TextDecoder().decode((await reader.read()).value));
  assert.ok((await packet()).cloud);
  const answer = (await packet()).delta;
  const previous = { question: text, answer, model: 'speech', revision: (await packet()).speech };
  assert.equal((await request('/api/speech', { text: answer, previous })).status, 200);
  assert.equal((await request('/api/speech', { text: '改写', previous })).status, 403);
  finish();
  assert.ok((await packet()).done);
  await reader.cancel();
  const next = await request(ask, { text: '继续', previous });
  assert.equal(messages.length, 2);
  finish();
  await next.text();
});
