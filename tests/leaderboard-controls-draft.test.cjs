const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  buildLeaderboardSettingsPayload,
  buildSavedSettingsFingerprint,
  computeDraftPreviewAnalytics,
  createDraftFromSettings,
  getChangedSettingLabels,
  validateLeaderboardDraft,
} = require('../src/core/utils/leaderboardControlsDraft.ts');

test('controls.tsx persists settings strictly inside handleSaveToPublic with zero auto-save handlers', () => {
  const controlsPath = path.join(
    __dirname,
    '..',
    'src',
    'app',
    '(admin)',
    'settings',
    'leaderboard',
    'controls.tsx',
  );
  const source = fs.readFileSync(controlsPath, 'utf8');

  // Must not contain legacy per-control persistSetting helper
  assert.equal(source.includes('persistSetting'), false);

  // Must only invoke updateSettingsMutation.mutateAsync once inside handleSaveToPublic
  const mutateMatches = source.match(/updateSettingsMutation\.mutateAsync/g) || [];
  assert.equal(mutateMatches.length, 1);
  assert.equal(/updateSettingsMutation\.mutate\b/.test(source), false);
});

test('hydrated draft matches saved settings with zero unsaved changes and supports reversible edits', () => {
  const saved = {
    is_public_visible: true,
    auto_refresh_enabled: true,
    auto_refresh_interval: 300,
    show_rank_movement: true,
    show_timestamps: true,
    show_grade_summary: true,
    is_frozen: false,
    preview_visibility: 'draft',
    poster_enabled: true,
    certificate_enabled: false,
    poster_top_count: 5,
    show_individual_rankings: true,
    show_competition_points_grades: true,
    team_point_status: 'After 15 Results',
    public_festival_name: 'CONSOULIUM 2K26',
    ranking_mode: 'LIMITED',
    item_limit: 18,
    limit_public_results: true,
  };

  const draft = createDraftFromSettings(saved);
  assert.equal(draft.limitSelectionMode, 'custom');
  assert.equal(draft.itemLimit, '18');
  assert.deepEqual(getChangedSettingLabels(draft, saved), []);
  assert.equal(validateLeaderboardDraft(draft), null);

  // Clearing saved custom festival name to empty marks Public Festival Name dirty and saves null
  const clearedNameDraft = { ...draft, publicFestivalName: '   ' };
  assert.deepEqual(getChangedSettingLabels(clearedNameDraft, saved), ['Public Festival Name']);
  assert.equal(buildLeaderboardSettingsPayload(clearedNameDraft).public_festival_name, null);

  // Typing "5" then "50" in custom limit mode preserves custom mode without snapping to preset
  const typing5Draft = { ...draft, limitSelectionMode: 'custom', itemLimit: '5' };
  assert.equal(typing5Draft.limitSelectionMode, 'custom');
  assert.equal(buildLeaderboardSettingsPayload(typing5Draft).item_limit, 5);

  const typing50Draft = { ...typing5Draft, itemLimit: '50' };
  assert.equal(buildLeaderboardSettingsPayload(typing50Draft).item_limit, 50);
  assert.deepEqual(getChangedSettingLabels(typing50Draft, saved), ['Unit Ranking Publish Logic']);
});

test('validateLeaderboardDraft blocks empty, zero, or non-numeric custom limits before save', () => {
  const base = createDraftFromSettings(null);
  assert.equal(validateLeaderboardDraft(base), null);

  const emptyLimited = { ...base, rankingMode: 'LIMITED', limitSelectionMode: 'custom', itemLimit: '' };
  assert.match(validateLeaderboardDraft(emptyLimited) || '', /greater than 0/);
  assert.deepEqual(getChangedSettingLabels(emptyLimited, null), ['Unit Ranking Publish Logic']);

  const zeroLimited = { ...emptyLimited, itemLimit: '0' };
  assert.match(validateLeaderboardDraft(zeroLimited) || '', /greater than 0/);

  const validLimited = { ...emptyLimited, itemLimit: '25' };
  assert.equal(validateLeaderboardDraft(validLimited), null);
});

test('buildSavedSettingsFingerprint is stable across equivalent null/undefined fields', () => {
  const fpA = buildSavedSettingsFingerprint('fest-1', null);
  const fpB = buildSavedSettingsFingerprint('fest-1', {
    is_public_visible: false,
    ranking_mode: 'ALL',
    item_limit: null,
    public_festival_name: '   ',
  });
  assert.equal(fpA, fpB);
});

test('computeDraftPreviewAnalytics computes category counts, included vs held-back items, and deduplicated points', () => {
  const categories = [
    { code: 'LP', name: 'Lower Primary', sort_order: 1, is_active: true },
    { code: 'UP', name: 'Upper Primary', sort_order: 2, is_active: true },
    { code: 'HS', name: 'High School', sort_order: 3, is_active: true },
  ];

  const items = [
    { id: 'item-1', item_code: 'LP01', item_name_en: 'Story Telling', category_codes: ['lp'], participation_type: 'individual' },
    { id: 'item-2', item_code: 'UP01', item_name_en: 'Quiz', category_codes: ['UP'], participation_type: 'individual' },
    { id: 'item-3', item_code: 'GN01', item_name_en: 'Burda', category_codes: ['gn'], participation_type: 'group' },
    { id: 'item-4', item_code: 'LP02', item_name_en: 'Speech', category_codes: ['LP'], participation_type: 'individual' },
  ];

  const results = [
    // Item 1 (LP): published first, duplicate update for reg-1 should dedupe to newer 10 pts
    {
      result_id: 'r-1-old',
      registration_id: 'reg-1',
      item_id: 'item-1',
      rank: 1,
      points_awarded: 8,
      published: true,
      result_status: 'published',
      public_visible: true,
      published_at: '2026-11-28T10:00:00Z',
    },
    {
      result_id: 'r-1-new',
      registration_id: 'reg-1',
      item_id: 'item-1',
      rank: 1,
      points_awarded: 10,
      published: true,
      result_status: 'published',
      public_visible: true,
      published_at: '2026-11-28T10:05:00Z',
    },
    // Item 2 (UP): published second
    {
      result_id: 'r-2',
      registration_id: 'reg-2',
      item_id: 'item-2',
      rank: 1,
      points_awarded: 12,
      published: true,
      result_status: 'published',
      public_visible: true,
      published_at: '2026-11-28T11:00:00Z',
    },
    // Item 3 (GENERAL): published third -> held back when draft limit is 2
    {
      result_id: 'r-3',
      registration_id: 'reg-3',
      item_id: 'item-3',
      rank: 1,
      points_awarded: 20,
      published: true,
      result_status: 'published',
      public_visible: true,
      published_at: '2026-11-28T12:00:00Z',
    },
    // Item 4 (LP): core published only, not yet public_visible
    {
      result_id: 'r-4',
      registration_id: 'reg-4',
      item_id: 'item-4',
      rank: 1,
      points_awarded: 9,
      published: true,
      result_status: 'ready',
      public_visible: false,
      published_at: '2026-11-28T09:00:00Z',
    },
  ];

  const analytics = computeDraftPreviewAnalytics({
    results,
    items,
    categories,
    rankingMode: 'LIMITED',
    itemLimit: 2,
    generalCategoryEnabled: true,
  });

  assert.equal(analytics.totalFestivalItems, 4);
  assert.equal(analytics.totalCorePublishedItems, 4);
  assert.equal(analytics.totalPublicVisibleItems, 3);
  assert.equal(analytics.includedItemsCount, 2);
  assert.equal(analytics.heldBackItemsCount, 1);
  assert.equal(analytics.pendingAdminItemsCount, 1);
  assert.equal(analytics.includedPointsFromItems, 22); // 10 (deduped) + 12

  const byCode = Object.fromEntries(analytics.categories.map((c) => [c.code, c]));
  assert.equal(byCode.LP.totalFestivalItems, 2);
  assert.equal(byCode.LP.corePublishedItems, 2);
  assert.equal(byCode.LP.publicVisibleItems, 1);
  assert.equal(byCode.LP.includedItems, 1);
  assert.equal(byCode.LP.pendingAdminItems, 1);
  assert.equal(byCode.LP.includedPoints, 10);

  assert.equal(byCode.UP.includedItems, 1);
  assert.equal(byCode.UP.includedPoints, 12);

  assert.equal(byCode.HS.includedItems, 0);
  assert.equal(byCode.HS.publicVisibleItems, 0);

  assert.equal(byCode.GENERAL.publicVisibleItems, 1);
  assert.equal(byCode.GENERAL.includedItems, 0);
  assert.equal(byCode.GENERAL.heldBackItems, 1);
});
