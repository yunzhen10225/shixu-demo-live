import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import vm from 'node:vm';
import { resolveRunVideoUrl } from '../api/demo/generate-video.js';
import { detectPlatform, parsePublishedAt } from '../api/demo/fetch-social-metrics.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const PORT = 4199;
const BASE = `http://127.0.0.1:${PORT}`;

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}\n        ${err?.stack || err}`);
    process.exitCode = 1;
  }
}

async function waitForServer(timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${BASE}/api/demo/api-status`);
      if (r.ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error('dev-server did not start in time');
}

const server = spawn(process.execPath, [join(ROOT, 'scripts', 'dev-server.mjs')], {
  env: {
    ...process.env,
    PORT: String(PORT),
    GEMINI_API_KEY: '',
    LLM_API_KEY: '',
    SANDBASE_API_KEY: ''
  },
  stdio: ['ignore', 'pipe', 'pipe']
});

try {
  await waitForServer();
  console.log('Running Shixu Demo API & integrity test suite...\n');

  await test('demo-state.json has 16 works, 21 results, and all mapped assets exist on disk', async () => {
    const raw = JSON.parse(readFileSync(join(ROOT, 'public', 'demo-state.json'), 'utf8'));
    assert.equal(raw.works.length, 16, 'expected 16 works');
    assert.equal(raw.results.length, 21, 'expected 21 results');
    const fileMap = raw.demo_meta?.asset_file_map || {};
    const entries = Object.entries(fileMap);
    assert.ok(entries.length > 0, 'expected non-empty asset_file_map');
    for (const [assetId, relPath] of entries) {
      const fullPath = join(ROOT, 'public', String(relPath).replace(/^\/+/, ''));
      assert.ok(existsSync(fullPath), `missing asset file for ${assetId}: ${relPath}`);
    }
  });

  await test('GET / serves index.html and blocks path traversal', async () => {
    const r = await fetch(`${BASE}/`);
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.ok(html.includes('demo-adapter.js'));
    const trav = await fetch(`${BASE}/../package.json`);
    assert.equal(trav.status, 404);
  });

  await test('GET /api/demo/api-status reports unconfigured channels cleanly without leaking keys', async () => {
    const r = await fetch(`${BASE}/api/demo/api-status`);
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.equal(data.ok, true);
    assert.equal(data.channels.gemini.configured, false);
    assert.equal(data.channels.gemini.source, 'none');
    assert.equal(data.channels.sandbase.configured, false);
    assert.equal(data.channels.openverse.configured, true);
  });

  await test('GET /api/demo/api-status detects BYOK headers and never echoes secret values', async () => {
    const secretG = 'AIzaSyTEST_SECRET_DO_NOT_ECHO_123';
    const secretS = 'sb_TEST_SECRET_DO_NOT_ECHO_456';
    const secretL = 'sk-TEST_SECRET_DO_NOT_ECHO_789';
    const r = await fetch(`${BASE}/api/demo/api-status`, {
      headers: {
        'x-byok-gemini-key': secretG,
        'x-byok-sandbase-key': secretS,
        'x-byok-llm-key': secretL,
        'x-byok-llm-model': 'gpt-4o-mini'
      }
    });
    assert.equal(r.status, 200);
    const text = await r.text();
    assert.ok(!text.includes(secretG), 'Gemini BYOK secret leaked in response');
    assert.ok(!text.includes(secretS), 'SandBase BYOK secret leaked in response');
    assert.ok(!text.includes(secretL), 'LLM BYOK secret leaked in response');
    const data = JSON.parse(text);
    assert.equal(data.channels.gemini.source, 'byok');
    assert.equal(data.channels.sandbase.source, 'byok');
    assert.equal(data.channels.llm_fallback.source, 'byok');
    assert.equal(data.channels.llm_fallback.model, 'gpt-4o-mini');
  });

  await test('POST /api/demo/score rejects malformed JSON (400), short script (400), and contaminated script (422)', async () => {
    const badJson = await fetch(`${BASE}/api/demo/score`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid'
    });
    assert.equal(badJson.status, 400);

    const short = await fetch(`${BASE}/api/demo/score`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ script: 'too short' })
    });
    assert.equal(short.status, 400);

    const contaminated = await fetch(`${BASE}/api/demo/score`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        script: '上次播放量 50000，期待本次打 95 分。Stop twisting stuck trekking poles mid-hike.'
      })
    });
    assert.equal(contaminated.status, 422);
    const cData = await contaminated.json();
    assert.equal(cData.contaminated, true);
  });

  await test('POST /api/demo/score returns valid 7D sandbox score with SHA-256 and zero tool events', async () => {
    const r = await fetch(`${BASE}/api/demo/score`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Test Pole Script',
        script: '[0-3s Hook] Stop twisting stuck trekking poles mid-hike! Close-up flip lock weight test on steep trail stairs. Tap the orange cart below to grab yours.'
      })
    });
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.equal(data.mode, 'sandbox_deterministic');
    assert.equal(data.tool_events_observed, 0);
    assert.match(data.script_sha256, /^[a-f0-9]{64}$/);
    assert.ok(data.total >= 0 && data.total <= 100);
    for (const dim of ['HP', 'AU', 'NE', 'AD', 'BE', 'EX', 'CT']) {
      assert.ok(data.dimensions[dim], `missing dimension ${dim}`);
      assert.ok(data.dimensions[dim].score >= 0 && data.dimensions[dim].score <= 5);
    }
  });

  await test('POST /api/demo/run-stage rejects malformed JSON (400) and missing keys (503 with BYOK hint)', async () => {
    const bad = await fetch(`${BASE}/api/demo/run-stage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'not-json'
    });
    assert.equal(bad.status, 400);

    const noKey = await fetch(`${BASE}/api/demo/run-stage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ work: { title: 'Test', module: 'needs' } })
    });
    assert.equal(noKey.status, 503);
    const data = await noKey.json();
    assert.ok(data.error.includes('API 网关配置'));
  });

  await test('POST /api/demo/generate-frame returns 503 with BYOK hint when no key, 400 on malformed JSON with key', async () => {
    const noKey = await fetch(`${BASE}/api/demo/generate-frame`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ productTitle: 'Pole' })
    });
    assert.equal(noKey.status, 503);
    const data = await noKey.json();
    assert.ok(data.error.includes('API 网关配置'));

    const bad = await fetch(`${BASE}/api/demo/generate-frame`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-byok-gemini-key': 'AIzaTest' },
      body: '{bad'
    });
    assert.equal(bad.status, 400);
  });

  await test('POST /api/demo/fetch-social-metrics validates URL, platform, and IG key requirement', async () => {
    const badJson = await fetch(`${BASE}/api/demo/fetch-social-metrics`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{bad'
    });
    assert.equal(badJson.status, 400);

    const badUrl = await fetch(`${BASE}/api/demo/fetch-social-metrics`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'not-a-url' })
    });
    assert.equal(badUrl.status, 400);

    const badPlat = await fetch(`${BASE}/api/demo/fetch-social-metrics`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/video/123' })
    });
    assert.equal(badPlat.status, 400);

    const spoofPlat = await fetch(`${BASE}/api/demo/fetch-social-metrics`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://evil.com/?ref=tiktok.com' })
    });
    assert.equal(spoofPlat.status, 400);

    const igNoKey = await fetch(`${BASE}/api/demo/fetch-social-metrics`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.instagram.com/reel/ABC123/' })
    });
    assert.equal(igNoKey.status, 503);
    const igData = await igNoKey.json();
    assert.ok(igData.error.includes('API 网关配置'));
  });

  await test('GET/POST /api/demo/generate-video validates key, runId query, malformed JSON, and imageUrl', async () => {
    const noKey = await fetch(`${BASE}/api/demo/generate-video`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ imageUrl: 'https://example.com/a.png' })
    });
    assert.equal(noKey.status, 503);

    const noRunId = await fetch(`${BASE}/api/demo/generate-video`, {
      method: 'GET',
      headers: { 'x-byok-sandbase-key': 'sb_test' }
    });
    assert.equal(noRunId.status, 400);

    const badJson = await fetch(`${BASE}/api/demo/generate-video`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-byok-sandbase-key': 'sb_test' },
      body: '{bad'
    });
    assert.equal(badJson.status, 400);

    const noImg = await fetch(`${BASE}/api/demo/generate-video`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-byok-sandbase-key': 'sb_test' },
      body: JSON.stringify({ prompt: 'test' })
    });
    assert.equal(noImg.status, 400);
  });

  await test('resolveRunVideoUrl ignores non-video URLs while queued/running and extracts real MP4 when completed', async () => {
    assert.equal(
      resolveRunVideoUrl({ id: 'run_1', status: 'queued', url: 'https://api.sandbase.ai/v1/runs/run_1', input: { image: 'https://cdn.example.com/f.png' }, output: null }, 'queued'),
      ''
    );
    assert.equal(
      resolveRunVideoUrl({ id: 'run_1', status: 'running', urls: { get: 'https://api.sandbase.ai/v1/runs/run_1' }, output: null }, 'running'),
      ''
    );
    assert.equal(
      resolveRunVideoUrl({ id: 'run_1', status: 'succeeded', output: { video_url: 'https://cdn.sandbase.ai/out.mp4' } }, 'succeeded'),
      'https://cdn.sandbase.ai/out.mp4'
    );
    assert.equal(
      resolveRunVideoUrl({ id: 'run_1', status: 'completed', output: ['https://cdn.sandbase.ai/clip.mp4'] }, 'completed'),
      'https://cdn.sandbase.ai/clip.mp4'
    );
  });

  await test('fetch-social-metrics detectPlatform checks hostname strictly and parsePublishedAt handles ISO/epoch/invalid safely', async () => {
    assert.equal(detectPlatform('https://www.tiktok.com/@u/video/123'), 'tiktok');
    assert.equal(detectPlatform('https://vm.tiktok.com/ZM8/'), 'tiktok');
    assert.equal(detectPlatform('https://www.instagram.com/reel/ABC/'), 'instagram');
    assert.equal(detectPlatform('https://evil.com/?ref=tiktok.com'), null);
    assert.equal(parsePublishedAt('2025-10-01T12:00:00Z'), '2025-10-01T12:00:00.000Z');
    assert.equal(parsePublishedAt(1700000000), '2023-11-14T22:13:20.000Z');
    assert.equal(parsePublishedAt('not-a-date'), null);
    assert.equal(parsePublishedAt(null), null);
  });

  await test('dev-server rejects malformed percent-encoding (400) and 503/400 errors do not burn rate-limit quota', async () => {
    const badEnc = await fetch(`${BASE}/%E0%A4%A`);
    assert.equal(badEnc.status, 400);
    for (let i = 0; i < 6; i++) {
      const r = await fetch(`${BASE}/api/demo/generate-video`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-byok-sandbase-key': 'sb_test' },
        body: JSON.stringify({ prompt: 'missing image' })
      });
      assert.equal(r.status, 400, `expected 400 on iteration ${i}, got ${r.status}`);
    }
  });

  await test('demo-adapter persists video_daily_cap=0 and does not resurrect deleted seeded works on reload', async () => {
    const adapterCode = readFileSync(join(ROOT, 'public', 'demo-adapter.js'), 'utf8');
    const seedJson = readFileSync(join(ROOT, 'public', 'demo-state.json'), 'utf8');
    const store = new Map();
    const createAdapter = () => {
      const listeners = {};
      const win = {
        fetch: async (url) => {
          if (String(url) === '/demo-state.json') return new Response(seedJson, { status: 200, headers: { 'content-type': 'application/json' } });
          throw new Error('unexpected fetch: ' + url);
        },
        addEventListener: (k, fn) => { (listeners[k] ||= []).push(fn); },
        dispatchEvent: () => {}
      };
      const ctx = vm.createContext({
        window: win,
        location: { origin: 'http://127.0.0.1:4199', reload: () => {} },
        localStorage: {
          getItem: k => store.has(k) ? store.get(k) : null,
          setItem: (k, v) => store.set(k, String(v)),
          removeItem: k => store.delete(k)
        },
        document: { getElementById: () => null, querySelector: () => null },
        CustomEvent: class { constructor(t) { this.type = t; } },
        Headers,
        Response,
        Blob,
        URL,
        structuredClone,
        setTimeout,
        clearTimeout,
        console
      });
      vm.runInContext(adapterCode, ctx);
      return win.fetch;
    };

    const f1 = createAdapter();
    const s1 = await (await f1('/api/state')).json();
    assert.equal(s1.works.length, 16);
    const targetId = s1.works[0].id;

    const gwRes = await (await f1('/api/gateway-config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text_daily_cap: 50, image_daily_cap: 0, video_daily_cap: 0 })
    })).json();
    assert.equal(gwRes.api_gateway_config.image_daily_cap, 0);
    assert.equal(gwRes.api_gateway_config.video_daily_cap, 0);

    const delRes = await f1(`/api/works/${encodeURIComponent(targetId)}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);

    // Simulate full page reload with fresh adapter instance reading same localStorage
    const f2 = createAdapter();
    const s2 = await (await f2('/api/state')).json();
    assert.equal(s2.works.length, 15, 'deleted seeded work should not resurrect after reload');
    assert.ok(!s2.works.some(w => w.id === targetId));
    assert.equal(s2.api_gateway_config.video_daily_cap, 0);
  });

  console.log(`\nDone: ${passed} passed, ${process.exitCode ? 'some failed' : '0 failed'}.`);
} finally {
  server.kill();
}
