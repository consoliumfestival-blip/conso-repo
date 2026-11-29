const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
const { onRequestGet } = require('../functions/api/public-snapshot.ts');

const TENANT_ID = '45a0c1a0-bda0-4806-8477-f3fd3d6dfbbe';
const FESTIVAL_ID = '11111111-1111-4111-8111-111111111111';
const ITEM_ID = '22222222-2222-4222-8222-222222222222';
const ENV = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
};

function makeResultRow(index) {
  return {
    result_id: `res-${index}`,
    item_id: ITEM_ID,
    item_name: 'Item',
    item_name_ml: 'Item',
    is_group: false,
    item_category_codes: ['SR'],
    organisation_id: 'org-1',
    organisation_name: 'Unit A',
    participant_id: `p-${index}`,
    participant_name: `Student ${index}`,
    rank: (index % 3) + 1,
    points_awarded: 5,
  };
}

test('public-snapshot fetches 3,877 results once via 1000-row parallel pages and reuses them for participant_results', async () => {
  const totalRows = 3877;
  const allRows = Array.from({ length: totalRows }, (_, i) => makeResultRow(i));
  const calls = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(String(url));
    const prefer = init.headers?.Prefer ?? null;
    calls.push({ path: parsed.pathname, search: parsed.search, prefer });

    if (parsed.pathname.endsWith('/rpc/get_public_snapshot_revision')) {
      return new Response(JSON.stringify(9642), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (parsed.pathname.endsWith('/rpc/get_public_tenant_feature_settings')) {
      return new Response(JSON.stringify({
        public_page: true,
        public_leaderboard: true,
        sections: { schedule: false, results: true, participant_results: true, media: false },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (parsed.pathname.endsWith('/rpc/get_public_leaderboard_settings')) {
      return new Response(JSON.stringify([{
        festival_id: FESTIVAL_ID,
        is_public_visible: true,
        show_individual_rankings: true,
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (parsed.pathname.endsWith('/rpc/get_public_leaderboard_scoped')) {
      return new Response(JSON.stringify([{ organisation_id: 'org-1', organisation_name: 'Unit A', total_points: 100 }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (parsed.pathname.endsWith('/rpc/get_public_team_roster_scoped')) {
      return new Response(JSON.stringify([{ organisation_id: 'org-1', organisation_name: 'Unit A' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (parsed.pathname.endsWith('/rpc/get_public_published_results_scoped')) {
      const limit = Number(parsed.searchParams.get('limit') || '1000');
      const offset = Number(parsed.searchParams.get('offset') || '0');
      const slice = allRows.slice(offset, offset + limit);
      const headers = { 'Content-Type': 'application/json' };
      if (prefer === 'count=exact') {
        headers['Content-Range'] = `${offset}-${offset + slice.length - 1}/${totalRows}`;
      }
      return new Response(JSON.stringify(slice), { status: 200, headers });
    }
    if (parsed.pathname.endsWith('/rpc/get_public_participant_results_scoped')) {
      throw new Error('Duplicate get_public_participant_results_scoped RPC should not be called');
    }
    if (parsed.pathname.endsWith('/items')) {
      return new Response(JSON.stringify([{ id: ITEM_ID, item_code: 'SR-001' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  try {
    const res = await onRequestGet({
      request: new Request(`https://example.pages.dev/api/public-snapshot?tenant_id=${TENANT_ID}`),
      env: ENV,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.results.length, totalRows);
    assert.equal(body.participant_results.length, totalRows);
    assert.equal(body.results[0].item_code, 'SR-001');
    assert.equal(body.results[totalRows - 1].result_id, `res-${totalRows - 1}`);

    const resultRpcCalls = calls.filter((c) => c.path.endsWith('/rpc/get_public_published_results_scoped'));
    assert.equal(resultRpcCalls.length, 4, '3,877 rows should take exactly 4 pages of 1000');
    assert.equal(resultRpcCalls.filter((c) => c.prefer === 'count=exact').length, 1, 'count=exact should only be requested on page 0');
    assert.equal(calls.filter((c) => c.path.endsWith('/rpc/get_public_participant_results_scoped')).length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('public-snapshot adapts page size cleanly if PostgREST caps rows below 1000 and returns empty participant_results when section disabled', async () => {
  const totalRows = 1200;
  const serverCap = 500;
  const allRows = Array.from({ length: totalRows }, (_, i) => makeResultRow(i));
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(String(url));
    const prefer = init.headers?.Prefer ?? null;

    if (parsed.pathname.endsWith('/rpc/get_public_snapshot_revision')) {
      return new Response(JSON.stringify(9643), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (parsed.pathname.endsWith('/rpc/get_public_tenant_feature_settings')) {
      return new Response(JSON.stringify({
        public_page: true,
        public_leaderboard: false,
        sections: { schedule: false, results: true, participant_results: false, media: false },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (parsed.pathname.endsWith('/rpc/get_public_leaderboard_settings')) {
      return new Response(JSON.stringify([{
        festival_id: FESTIVAL_ID,
        is_public_visible: true,
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (parsed.pathname.endsWith('/rpc/get_public_published_results_scoped')) {
      const limit = Math.min(serverCap, Number(parsed.searchParams.get('limit') || '1000'));
      const offset = Number(parsed.searchParams.get('offset') || '0');
      const slice = allRows.slice(offset, offset + limit);
      const headers = { 'Content-Type': 'application/json' };
      if (prefer === 'count=exact') {
        headers['Content-Range'] = `${offset}-${offset + slice.length - 1}/${totalRows}`;
      }
      return new Response(JSON.stringify(slice), { status: 200, headers });
    }
    if (parsed.pathname.endsWith('/items')) {
      return new Response(JSON.stringify([{ id: ITEM_ID, item_code: 'SR-001' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  try {
    const res = await onRequestGet({
      request: new Request(`https://example.pages.dev/api/public-snapshot?tenant_id=${TENANT_ID}`),
      env: ENV,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.results.length, totalRows);
    assert.equal(body.participant_results.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('public static scripts allow 20s timeout for cold-cache snapshot rebuilds', () => {
  const festivalPages = fs.readFileSync(path.join(root, 'public', 'festival-pages.js'), 'utf8');
  const homeLeaderboard = fs.readFileSync(path.join(root, 'public', 'home-leaderboard.js'), 'utf8');
  assert.match(festivalPages, /fetch\(`\/api\/public-snapshot\?\$\{snapParams\}`[\s\S]*?AbortSignal\.timeout\(20000\)/);
  assert.match(homeLeaderboard, /fetch\(`\/api\/public-snapshot\?\$\{snapParams\}`[\s\S]*?AbortSignal\.timeout\(20000\)/);
});
