const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFreshPublicSnapshot } = require('../src/core/utils/publicSnapshotFreshness.ts');

const root = path.join(__dirname, '..');

test('festival-pages.js loads direct R2 image URLs first and keeps Worker proxy only as error fallback', () => {
  const src = fs.readFileSync(path.join(root, 'public', 'festival-pages.js'), 'utf8');

  // Direct URLs must precede cached proxy URLs in lightbox, result modal, result cards, and media gallery
  assert.match(src, /const src = neighbor\?\.image \|\| neighbor\?\.thumb \|\| neighbor\?\.cachedImage;/);
  assert.match(src, /img\.src = item\.image \|\| item\.thumb \|\| item\.cachedImage;/);
  assert.match(src, /img\.src = poster\.image_url \|\| poster\.thumb_url \|\| poster\.cached_image_url \|\| poster\.cached_thumb_url;/);
  assert.match(src, /thumbImg\.src = leadPoster\.thumb_url \|\| leadPoster\.image_url \|\| leadPoster\.cached_thumb_url \|\| leadPoster\.cached_image_url;/);
  assert.match(src, /img\.src = item\.thumb_url \|\| item\.image_url \|\| item\.cached_thumb_url \|\| item\.cached_image_url;/);

  // Proxy fallback must remain wired inside error handlers for expired presigned URLs
  assert.match(src, /const proxyFallback = poster\.cached_image_url \|\| poster\.cached_thumb_url;/);
  assert.match(src, /const proxyFallback = leadPoster\.cached_thumb_url \|\| leadPoster\.cached_image_url;/);
  assert.match(src, /const proxyFallback = item\.cached_thumb_url \|\| item\.cached_image_url;/);
});

test('festival-pages.js deduplicates fetchResultPosters and avoids double calls on load and Refresh click', () => {
  const src = fs.readFileSync(path.join(root, 'public', 'festival-pages.js'), 'utf8');

  assert.match(src, /let resultPostersPromise = null;/);
  assert.match(src, /if \(resultPostersPromise && !force\) return resultPostersPromise;/);
  assert.match(src, /const SNAP_VERSION_COOLDOWN_MS = 30_000;/);

  // Startup and refreshBtn must not fire a second parallel fetchResultPosters outside refresh()
  const tail = src.slice(src.lastIndexOf('if (refreshBtn) refreshBtn.addEventListener'));
  assert.equal(tail.includes('fetchResultPosters'), false);
});

test('home-leaderboard.js applies 30s version check cooldown for returning visitors', () => {
  const src = fs.readFileSync(path.join(root, 'public', 'home-leaderboard.js'), 'utf8');
  assert.match(src, /const SNAP_VERSION_COOLDOWN_MS = 30_000;/);
  assert.match(src, /Date\.now\(\) - Number\(stored\.checkedAt\)\) < SNAP_VERSION_COOLDOWN_MS/);
});

test('usePublicSnapshot reduces version polling to 90s with 30s staleTime while keeping freshness checks valid', () => {
  const hookSrc = fs.readFileSync(path.join(root, 'src', 'core', 'hooks', 'usePublicSnapshot.ts'), 'utf8');
  assert.match(hookSrc, /const VERSION_POLL_INTERVAL_MS = 90_000;/);
  assert.match(hookSrc, /const VERSION_STALE_TIME_MS = 30_000;/);
  assert.match(hookSrc, /staleTime:\s*VERSION_STALE_TIME_MS/);
  assert.match(hookSrc, /refetchInterval:\s*VERSION_POLL_INTERVAL_MS/);

  const now = Date.now();
  const serverSnapshot60s = {
    tenant_id: '45a0c1a0-bda0-4806-8477-f3fd3d6dfbbe',
    generated_at: new Date(now).toISOString(),
    expires_at: new Date(now + 60_000).toISOString(),
  };
  // Remains fresh up to 120s after live confirmation
  assert.ok(readFreshPublicSnapshot(serverSnapshot60s, serverSnapshot60s.tenant_id, now + 90_000, now));
  // Expires cleanly past 120s
  assert.equal(readFreshPublicSnapshot(serverSnapshot60s, serverSnapshot60s.tenant_id, now + 125_000, now), undefined);
  // Rejects wrong tenant
  assert.equal(readFreshPublicSnapshot(serverSnapshot60s, '73ee92f3-d795-43eb-997e-380e52856424', now, now), undefined);
});

test('portal-manifest.ts enables 24h browser caching', () => {
  const src = fs.readFileSync(path.join(root, 'functions', 'portal-manifest.ts'), 'utf8');
  assert.match(src, /Cache-Control': 'public, max-age=86400/);
});
