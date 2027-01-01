import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const root = fileURLToPath(new URL('../', import.meta.url));
const origin = 'https://echo.example';

// Use workerd's fetch implementation. Node's fetch accepts different redirect options.
test('Workers can send chat requests and reject redirects without forwarding credentials', async (t) => {
  const calls = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    compatibilityDate: '2026-09-01',
    modulesRoot: root,
    modules: ['index.mjs', '_build/js/release/build/src/src.js'].map(file => ({
      type: 'ESModule', path: root + file,
    })),
    d1Databases: ['DB'],
    bindings: { PRIVACY_KEY: 'test', DEEPSEEK_API_KEY: 'test' },
    outboundService: async (request) => {
      calls.push(request.url);
      if (calls.length > 1) return new Response(null, { status: 400 });
      return new Response(null, { status: 307, headers: { Location: origin + '/elsewhere' } });
    },
  }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('DB');
  const sql = readFileSync(root + 'migrations/0001_public.sql', 'utf8');
  await db.exec(sql.replace(/--.*/g, '').replace(/\s+/g, ' ').replaceAll('; ', ';\n').trim());
  await db.prepare("INSERT INTO public_profile VALUES(1,'test',?)")
    .bind(readFileSync(root + 'public.json', 'utf8')).run();
  const response = await mf.dispatchFetch(origin + '/api/chat/stream', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Echo' }),
  });
  assert.deepEqual(calls, ['https://api.deepseek.com/chat/completions']);
  assert.equal(response.status, 502);
});
