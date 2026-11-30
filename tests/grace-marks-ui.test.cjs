const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');

test('public leaderboard keeps grace_marks_awarded in overall official totals and excludes it from category-filtered views', () => {
  const src = fs.readFileSync(path.join(root, 'src', 'app', '(public)', 'leaderboard.tsx'), 'utf8');
  assert.match(
    src,
    /const totalPoints = useOfficialTeamPoints\s*\?\s*row\.total_points\s*:\s*stats\.points;/,
  );
  assert.equal(
    src.includes('stats.points + (row.grace_marks_awarded || 0)'),
    false,
    'Category-filtered team points must not add festival-wide grace_marks_awarded',
  );
});

test('GraceMarksScreen provides Fill 0 for pending action and invalidates public-snapshot caches on submit', () => {
  const src = fs.readFileSync(path.join(root, 'src', 'app', '(admin)', 'grace-marks', 'index.tsx'), 'utf8');
  assert.match(src, /label="Fill 0 for pending"/);
  assert.match(src, /const fillPendingWithZero = \(\) =>/);
  assert.match(src, /'public-snapshot'/);
  assert.match(src, /'public-snapshot-version'/);
  assert.match(src, /conso_pub_snap_v2:/);
});

test('Admin Unit Rankings displays +grace breakdown on both mobile and desktop rows when grace_marks_awarded > 0', () => {
  const src = fs.readFileSync(
    path.join(root, 'src', 'app', '(admin)', 'settings', 'leaderboard', 'unit-rankings.tsx'),
    'utf8',
  );
  const matches = src.match(/row\.grace_marks_awarded \? ` • \+\$\{formatNumber\(row\.grace_marks_awarded\)\} grace` : ''/g) ?? [];
  assert.equal(matches.length, 2, 'Expected +grace breakdown in both mobile and desktop Unit Rankings views');
});
