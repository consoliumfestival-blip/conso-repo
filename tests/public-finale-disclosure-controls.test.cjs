const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const {
  normalizeSavedLeaderboardSettings,
  createDraftFromSettings,
  buildLeaderboardSettingsPayload,
  getChangedSettingLabels,
  applyFinaleRevealPreset,
} = require('../src/core/utils/leaderboardControlsDraft.ts');
const {
  buildIndividualStandingsFromRpcRows,
  buildIndividualStandingsFromResults,
  buildCategoryTopScorers,
} = require('../src/core/utils/publicIndividualRankings.ts');
const { sortCandidatePublishedResults } = require('../src/core/utils/candidateResultSort.ts');
const { resolveCandidateTeamTheme } = require('../src/core/utils/candidateTeamTheme.ts');
const { onRequestGet } = require('../functions/api/public-snapshot.ts');

let PGlite = null;
try {
  ({ PGlite } = require('@electric-sql/pglite'));
} catch {
  // Optional in bare repo without node_modules; executed in worktree with PGlite installed.
}

const TENANT_ID = '45a0c1a0-bda0-4806-8477-f3fd3d6dfbbe';
const FESTIVAL_ID = '11111111-1111-4111-8111-111111111111';
const ENV = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
};

test('all 5 new finale disclosure switches default to false on legacy settings rows', () => {
  const canonical = normalizeSavedLeaderboardSettings({
    is_public_visible: true,
    show_individual_rankings: false,
    show_competition_points_grades: false,
  });

  assert.equal(canonical.show_competition_grades, false);
  assert.equal(canonical.show_competition_points, false);
  assert.equal(canonical.show_all_grade_winners, false);
  assert.equal(canonical.show_category_top_scorers, false);
  assert.equal(canonical.show_candidate_points_grades, false);

  const draft = createDraftFromSettings(canonical);
  assert.equal(draft.showCompetitionGrades, false);
  assert.equal(draft.showCompetitionPoints, false);
  assert.equal(draft.showAllGradeWinners, false);
  assert.equal(draft.showCategoryTopScorers, false);
  assert.equal(draft.showCandidatePointsGrades, false);
  assert.deepEqual(getChangedSettingLabels(draft, canonical), []);
});

test('each of the 6 finale switches can be toggled independently and applyFinaleRevealPreset updates draft cleanly', () => {
  const saved = normalizeSavedLeaderboardSettings({
    is_public_visible: true,
    show_individual_rankings: false,
    show_competition_points_grades: false,
  });
  const baseDraft = createDraftFromSettings(saved);

  const singleToggle = { ...baseDraft, showCategoryTopScorers: true };
  assert.deepEqual(getChangedSettingLabels(singleToggle, saved), ['Category Toppers (1st/2nd/3rd)']);
  const singlePayload = buildLeaderboardSettingsPayload(singleToggle);
  assert.equal(singlePayload.show_category_top_scorers, true);
  assert.equal(singlePayload.show_individual_rankings, false);
  assert.equal(singlePayload.show_competition_grades, false);
  assert.equal(singlePayload.show_competition_points, false);
  assert.equal(singlePayload.show_all_grade_winners, false);
  assert.equal(singlePayload.show_candidate_points_grades, false);

  const enabledAll = applyFinaleRevealPreset(baseDraft, true);
  const allPayload = buildLeaderboardSettingsPayload(enabledAll);
  assert.equal(allPayload.show_competition_grades, true);
  assert.equal(allPayload.show_competition_points, true);
  assert.equal(allPayload.show_all_grade_winners, true);
  assert.equal(allPayload.show_candidate_points_grades, true);
  assert.equal(allPayload.show_individual_rankings, true);
  assert.equal(allPayload.show_category_top_scorers, true);
  assert.equal(allPayload.show_competition_points_grades, true);

  const disabledAll = applyFinaleRevealPreset(enabledAll, false);
  assert.deepEqual(getChangedSettingLabels(disabledAll, saved), []);
});

test('individual standings strictly exclude group items and Category Toppers 1-2-3 handles ties cleanly', () => {
  const results = [
    { result_id: 'r1', item_id: 'i1', is_group: false, participant_id: 'p1', participant_name: 'Amina', chest_number: '101', organisation_name: 'Cosmix', participant_category_code: 'HS', participant_profile_slug: 'amina', rank: 1, grade: 'A+', points_awarded: 10 },
    { result_id: 'r2', item_id: 'i2', is_group: false, participant_id: 'p2', participant_name: 'Bilal', chest_number: '102', organisation_name: 'Cognix', participant_category_code: 'HS', participant_profile_slug: 'bilal', rank: 1, grade: 'A+', points_awarded: 10 },
    { result_id: 'r3', item_id: 'i3', is_group: false, participant_id: 'p3', participant_name: 'Celine', chest_number: '103', organisation_name: 'Clarix', participant_category_code: 'HS', participant_profile_slug: 'celine', rank: 2, grade: 'A', points_awarded: 7 },
    { result_id: 'r4', item_id: 'i4', is_group: false, participant_id: 'p4', participant_name: 'Danish', chest_number: '104', organisation_name: 'Glifix', participant_category_code: 'HS', participant_profile_slug: 'danish', rank: 2, grade: 'A', points_awarded: 7 },
    { result_id: 'r5', item_id: 'i5', is_group: false, participant_id: 'p5', participant_name: 'Esha', chest_number: '105', organisation_name: 'Zenix', participant_category_code: 'HS', participant_profile_slug: 'esha', rank: 3, grade: 'B', points_awarded: 3 },
    // Group item for Esha with huge points: MUST NOT count toward individual points!
    { result_id: 'r6', item_id: 'i6', is_group: true, participant_id: 'p5', participant_name: 'Esha', chest_number: '105', organisation_name: 'Zenix', participant_category_code: 'HS', participant_profile_slug: 'esha', rank: 1, grade: 'A+', points_awarded: 50 },
  ];

  const standings = buildIndividualStandingsFromResults(results);
  const esha = standings.find((r) => r.participant_id === 'p5');
  assert.equal(esha.total_points, 3, 'Group points must never inflate individual total');

  const groups = buildCategoryTopScorers(standings, 3);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].category_code, 'HS');
  // Tied #1 (Amina, Bilal -> rank 1, 1) + Tied #3 (Celine, Danish -> rank 3, 3); Esha (rank 5) excluded!
  assert.deepEqual(
    groups[0].toppers.map((t) => [t.participant_name, t.category_rank, t.total_points]),
    [
      ['Amina', 1, 10],
      ['Bilal', 1, 10],
      ['Celine', 3, 7],
      ['Danish', 3, 7],
    ],
  );
});

test('/api/public-snapshot independently gates individual_rankings and category_top_scorers and falls back cleanly if RPC is absent', async () => {
  const originalFetch = globalThis.fetch;

  async function runScenario({ showIndividual, showToppers, rpcMissing }) {
    const rpcCalls = [];
    globalThis.fetch = async (url) => {
      const parsed = new URL(String(url));
      rpcCalls.push(parsed.pathname);

      if (parsed.pathname.endsWith('/rpc/get_public_snapshot_revision')) {
        return new Response(JSON.stringify(showIndividual ? 1001 : showToppers ? 1002 : 1003), { status: 200 });
      }
      if (parsed.pathname.endsWith('/rpc/get_public_tenant_feature_settings')) {
        return new Response(JSON.stringify({
          public_page: true,
          public_leaderboard: true,
          sections: { schedule: false, results: true, participant_results: true, media: false },
        }), { status: 200 });
      }
      if (parsed.pathname.endsWith('/rpc/get_public_leaderboard_settings')) {
        return new Response(JSON.stringify([{
          festival_id: FESTIVAL_ID,
          is_public_visible: true,
          show_individual_rankings: showIndividual,
          show_category_top_scorers: showToppers,
          show_competition_grades: false,
          show_competition_points: false,
        }]), { status: 200 });
      }
      if (parsed.pathname.endsWith('/rpc/get_public_leaderboard_scoped') || parsed.pathname.endsWith('/rpc/get_public_team_roster_scoped')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (parsed.pathname.endsWith('/rpc/get_public_published_results_scoped')) {
        return new Response(JSON.stringify([
          {
            result_id: 'r1',
            item_id: '22222222-2222-4222-8222-222222222222',
            item_name: 'Speech',
            item_name_ml: 'Speech',
            is_group: false,
            item_category_codes: ['SR'],
            organisation_id: 'org-1',
            organisation_name: 'Cosmix',
            participant_id: 'p1',
            participant_name: 'Amina',
            participant_profile_slug: 'amina-101',
            chest_number: '101',
            participant_category_code: 'SR',
            rank: 1,
            grade: null,
            points_awarded: rpcMissing ? 10 : null,
          },
        ]), { status: 200, headers: { 'Content-Range': '0-0/1' } });
      }
      if (parsed.pathname.endsWith('/rpc/get_public_individual_standings_scoped')) {
        if (rpcMissing) return new Response('Not Found', { status: 404 });
        return new Response(JSON.stringify([
          {
            participant_id: 'p1',
            participant_name: 'Amina',
            chest_number: '101',
            organisation_id: 'org-1',
            organisation_name: 'Cosmix',
            category_code: 'SR',
            profile_slug: 'amina-101',
            total_points: 18,
            result_count: 2,
            first_places: 2,
            second_places: 0,
            third_places: 0,
            grade_a_plus_count: 2,
            grade_a_count: 0,
            grade_b_count: 0,
            grade_c_count: 0,
          },
        ]), { status: 200, headers: { 'Content-Range': '0-0/1' } });
      }
      if (parsed.pathname.endsWith('/rest/v1/items')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${parsed.pathname}`);
    };

    try {
      const response = await onRequestGet({
        request: new Request(`https://example.pages.dev/api/public-snapshot?tenant_id=${TENANT_ID}`),
        env: ENV,
      });
      return { status: response.status, body: await response.json(), rpcCalls };
    } finally {
      globalThis.fetch = originalFetch;
    }
  }

  // Case 1: Both OFF -> RPC not even called, empty arrays
  const bothOff = await runScenario({ showIndividual: false, showToppers: false, rpcMissing: false });
  assert.equal(bothOff.status, 200);
  assert.equal(bothOff.rpcCalls.some((p) => p.includes('get_public_individual_standings_scoped')), false);
  assert.deepEqual(bothOff.body.individual_rankings, []);
  assert.deepEqual(bothOff.body.category_top_scorers, []);

  // Case 2: Only Category Toppers ON -> toppers returned from RPC even with per-item points_awarded=NULL; individual_rankings stays empty!
  const toppersOnly = await runScenario({ showIndividual: false, showToppers: true, rpcMissing: false });
  assert.equal(toppersOnly.status, 200);
  assert.deepEqual(toppersOnly.body.individual_rankings, []);
  assert.equal(toppersOnly.body.category_top_scorers.length, 1);
  assert.equal(toppersOnly.body.category_top_scorers[0].toppers[0].total_points, 18);
  assert.equal(toppersOnly.body.category_top_scorers[0].toppers[0].profile_slug, 'amina-101');

  // Case 3: RPC missing (before DB migration runs) -> graceful fallback without 503
  const fallback = await runScenario({ showIndividual: true, showToppers: true, rpcMissing: true });
  assert.equal(fallback.status, 200);
  assert.equal(fallback.body.individual_rankings.length, 1);
  assert.equal(fallback.body.individual_rankings[0].total_points, 10);
  assert.equal(fallback.body.category_top_scorers.length, 1);
});

test('public static pages and candidate profile wire all 6 independent switches and scrollable popup grade winners', () => {
  const individualHtml = fs.readFileSync(path.join(root, 'public/individual.html'), 'utf8');
  const standingsHtml = fs.readFileSync(path.join(root, 'public/standings.html'), 'utf8');
  const pagesJs = fs.readFileSync(path.join(root, 'public/festival-pages.js'), 'utf8');
  const shellJs = fs.readFileSync(path.join(root, 'public/festival-subpage-shell.js'), 'utf8');
  const candidateTsx = fs.readFileSync(path.join(root, 'src/app/candidate/[slug].tsx'), 'utf8');

  assert.match(individualHtml, /data-page="individual"/);
  assert.match(individualHtml, /id="toppers-section"/);
  assert.doesNotMatch(individualHtml, /id="individual-tools"/);
  assert.match(standingsHtml, /class="home-leaderboard__list"/);
  assert.doesNotMatch(standingsHtml, /id="standings-tabs"|id="standings-extra"|id="standings-tools"/);
  assert.doesNotMatch(pagesJs, /setStandingsView|standingsTabsHost|standingsExtraHost/);

  assert.match(pagesJs, /show_competition_grades === true/);
  assert.match(pagesJs, /show_competition_points === true/);
  assert.match(pagesJs, /show_all_grade_winners === true/);
  assert.match(pagesJs, /result-modal__grades-scroll/);
  assert.match(pagesJs, /buildCandidateProfileUrl/);
  assert.match(pagesJs, /createToppersElement/);
  assert.doesNotMatch(pagesJs, /topper-card__expand-btn/);
  assert.doesNotMatch(pagesJs, /createIndividualRankingsElement/);
  const snapshotFn = fs.readFileSync(path.join(root, 'functions/api/public-snapshot.ts'), 'utf8');
  assert.match(snapshotFn, /buildCategoryTopScorers\(computedIndividualStandings,\s*3\)/);
  assert.match(shellJs, /__consoSetIndividualNavVisible/);
  assert.match(shellJs, /data-individual-nav/);

  const campusHtml = fs.readFileSync(path.join(root, 'public/campus.html'), 'utf8');
  assert.match(campusHtml, /campus-card--individual/);
  assert.match(campusHtml, /\/individual\?tenant_id=73ee92f3-d795-43eb-997e-380e52856424/);

  assert.match(candidateTsx, /show_candidate_points_grades === true/);
  assert.match(candidateTsx, /Individual Points/);
  assert.match(candidateTsx, /Grades Earned/);
  assert.match(candidateTsx, /Group · Team Points/);

  const dbProvider = fs.readFileSync(path.join(root, 'src/providers/database/SupabaseDatabaseProvider.ts'), 'utf8');
  const publicMenu = fs.readFileSync(path.join(root, 'src/components/publicLanding/PublicFestivalMenu.tsx'), 'utf8');
  const homeLeaderboard = fs.readFileSync(path.join(root, 'public/home-leaderboard.js'), 'utf8');

  assert.match(dbProvider, /show_competition_grades/);
  assert.match(dbProvider, /show_candidate_points_grades/);
  assert.match(publicMenu, /'\/individual': 'Individual'/);
  assert.match(publicMenu, /isIndividualNavEnabledInCache/);
  assert.match(homeLeaderboard, /_schema:\s*3/);
  assert.match(individualHtml, /&middot;/);
  assert.match(individualHtml, /&hellip;/);

  const pagesCss = fs.readFileSync(path.join(root, 'public/festival-pages.css'), 'utf8');
  assert.match(pagesCss, /repeat\(var\(--topper-cols,\s*4\),\s*minmax\(0,\s*1fr\)\)/);
  assert.match(pagesCss, /ind-grade-pills--single-row/);
  assert.match(pagesCss, /background:\s*#081509/);
  assert.match(pagesCss, /opacity:\s*0\.16/);
  assert.match(pagesJs, /--topper-cols/);
  assert.match(pagesJs, /topper-row__toggle/);

  assert.match(candidateTsx, /sectionCardShrunk/);
  assert.match(candidateTsx, /mobileParticipatedOpen/);
  assert.match(candidateTsx, /mobileResultsOpen/);

  const appControls = fs.readFileSync(path.join(root, 'src/components/publicLanding/CandidateAppControls.tsx'), 'utf8');
  assert.doesNotMatch(appControls, /styles\.bannerRow/);
  assert.match(appControls, /styles\.modalNotifyBtn/);
});

test('SQL migration 20261130090000 executes cleanly in PostgreSQL and enforces all 6 independent gates', { skip: !PGlite }, async () => {
  const db = new PGlite();
  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const tenantId = id(1);
  const festivalId = id(10);
  const orgA = id(101);
  const itemSolo = id(201);
  const itemGroup = id(202);
  const p1 = id(301);
  const p2 = id(302);
  const regP1Solo = id(401);
  const regP2Solo = id(402);
  const regP1Group = id(403);

  const prev1 = fs.readFileSync(path.join(root, 'supabase/migrations/20261128152000_public_result_publish_limit_control.sql'), 'utf8');
  const prev2 = fs.readFileSync(path.join(root, 'supabase/migrations/20261128170000_optimize_public_candidate_profile_and_limits.sql'), 'utf8');
  const targetSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261130090000_public_finale_disclosure_controls.sql'), 'utf8');

  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE SCHEMA IF NOT EXISTS group_entry_private;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;

    CREATE TABLE public.tenants (id uuid PRIMARY KEY, name text);
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, tenant_id uuid, is_superadmin boolean DEFAULT false);
    CREATE TABLE public.festival_calendar (
      id uuid PRIMARY KEY, tenant_id uuid NOT NULL, custom_name text, level text,
      festival_year integer, start_date date, is_active boolean DEFAULT true
    );
    CREATE TABLE public.festival_leaderboard_settings (
      id uuid PRIMARY KEY, tenant_id uuid NOT NULL, festival_id uuid NOT NULL UNIQUE,
      is_public_visible boolean NOT NULL DEFAULT false,
      show_individual_rankings boolean NOT NULL DEFAULT false,
      show_competition_points_grades boolean NOT NULL DEFAULT false,
      team_point_status text, public_festival_name text,
      theme_config jsonb DEFAULT '{}'::jsonb, ranking_mode text DEFAULT 'ALL', item_limit integer
    );
    CREATE TABLE public.organisations (id uuid PRIMARY KEY, tenant_id uuid, parent_id uuid, name text, org_type text);
    CREATE TABLE public.items (
      id uuid PRIMARY KEY, tenant_id uuid, festival_id uuid, item_code text,
      item_name_en text, item_name_ml text, participation_type text DEFAULT 'individual',
      category_codes text[] DEFAULT ARRAY['SR']::text[]
    );
    CREATE TABLE public.participants (
      id uuid PRIMARY KEY, tenant_id uuid, festival_id uuid, organisation_id uuid,
      name text, chest_number text, category_code text, profile_slug text, photo_url text,
      profile_bio text, status text DEFAULT 'approved', public_profile_enabled boolean DEFAULT true,
      show_organisation_public boolean DEFAULT true, is_terminated boolean DEFAULT false
    );
    CREATE TABLE public.registrations (
      id uuid PRIMARY KEY, tenant_id uuid, festival_id uuid, item_id uuid,
      participant_id uuid, organisation_id uuid, status text DEFAULT 'approved',
      entry_kind text DEFAULT 'participant', is_group_registration boolean DEFAULT false
    );
    CREATE TABLE public.group_members (
      id uuid PRIMARY KEY, registration_id uuid NOT NULL, participant_id uuid NOT NULL
    );
    CREATE TABLE public.results (
      id uuid PRIMARY KEY, tenant_id uuid, festival_id uuid, registration_id uuid, item_id uuid,
      rank integer, grade text, points_awarded integer, published boolean DEFAULT false,
      result_status text DEFAULT 'draft', public_visible boolean DEFAULT false,
      published_at timestamptz, public_result_no integer
    );
    CREATE TABLE public.result_team_awards (
      id uuid PRIMARY KEY, result_id uuid NOT NULL, organisation_id uuid NOT NULL
    );
    CREATE TABLE public.points_config (
      id uuid PRIMARY KEY, festival_id uuid, config_version integer DEFAULT 1, enable_grace_marks boolean DEFAULT false
    );
    CREATE TABLE public.grace_marks (
      id uuid PRIMARY KEY, tenant_id uuid, festival_id uuid, org_id uuid, points integer, submission_id uuid
    );
    CREATE TABLE public.schedules (
      id uuid PRIMARY KEY, festival_id uuid, item_id uuid, venue_id uuid, status text
    );
    CREATE TABLE public.generated_assets (
      id uuid PRIMARY KEY, tenant_id uuid NOT NULL, festival_id uuid NOT NULL, render_hash text,
      event_id uuid, result_id uuid, event_name text, resolution text DEFAULT 'hd',
      public_url text, storage_path text, is_current boolean DEFAULT true,
      visibility_status text DEFAULT 'published', created_at timestamptz DEFAULT now()
    );

    CREATE FUNCTION public.tenant_module_enabled(p_tenant_id uuid, p_module text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    CREATE FUNCTION public.tenant_module_section_enabled(p_tenant_id uuid, p_module text, p_section text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    CREATE FUNCTION public.public_page_media_enabled(p_tenant_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    CREATE FUNCTION group_entry_private.display_name(reg public.registrations) RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'Team Entry'::text $$;
    CREATE FUNCTION group_entry_private.chest_number(reg public.registrations) RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'G1'::text $$;
    CREATE FUNCTION group_entry_private.category_code(reg public.registrations) RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'GEN'::text $$;

    INSERT INTO public.tenants VALUES ('${tenantId}', 'Consoulium');
    INSERT INTO public.festival_calendar VALUES ('${festivalId}', '${tenantId}', 'Consoulium 2K26', 'unit', 2026, '2026-11-26', true);
    INSERT INTO public.organisations VALUES ('${orgA}', '${tenantId}', NULL, 'Cosmix', 'unit');
    INSERT INTO public.items VALUES
      ('${itemSolo}', '${tenantId}', '${festivalId}', 'S01', 'Speech', 'പ്രസംഗം', 'individual', ARRAY['SR']),
      ('${itemGroup}', '${tenantId}', '${festivalId}', 'G01', 'Group Song', 'സംഘഗാനം', 'group', ARRAY['GEN']);
    INSERT INTO public.participants VALUES
      ('${p1}', '${tenantId}', '${festivalId}', '${orgA}', 'Amina', '101', 'SR', 'amina-101', NULL, '', 'approved', true, true, false),
      ('${p2}', '${tenantId}', '${festivalId}', '${orgA}', 'Bilal', '102', 'SR', 'bilal-102', NULL, '', 'approved', true, true, false);
    INSERT INTO public.registrations VALUES
      ('${regP1Solo}', '${tenantId}', '${festivalId}', '${itemSolo}', '${p1}', '${orgA}', 'approved', 'participant', false),
      ('${regP2Solo}', '${tenantId}', '${festivalId}', '${itemSolo}', '${p2}', '${orgA}', 'approved', 'participant', false),
      ('${regP1Group}', '${tenantId}', '${festivalId}', '${itemGroup}', '${p1}', '${orgA}', 'approved', 'participant', true);
    INSERT INTO public.results VALUES
      ('${id(501)}', '${tenantId}', '${festivalId}', '${regP1Solo}', '${itemSolo}', 1, 'A+', 10, true, 'published', true, '2026-11-28T10:00:00Z', 1),
      ('${id(502)}', '${tenantId}', '${festivalId}', '${regP2Solo}', '${itemSolo}', NULL, 'A', 5, true, 'published', true, '2026-11-28T10:00:00Z', 1),
      ('${id(503)}', '${tenantId}', '${festivalId}', '${regP1Group}', '${itemGroup}', 1, 'A+', 20, true, 'published', true, '2026-11-28T11:00:00Z', 2);
    INSERT INTO public.festival_leaderboard_settings (id, tenant_id, festival_id, is_public_visible, show_individual_rankings, show_competition_points_grades)
    VALUES ('${id(701)}', '${tenantId}', '${festivalId}', true, false, false);
  `);

  await db.exec(prev1);
  await db.exec(prev2);
  await db.exec(targetSql);

  // 1. Default settings check: all 5 new columns default to false
  const settingsRes = await db.query(
    `SELECT * FROM public.get_public_leaderboard_settings($1::uuid, $2::uuid)`,
    [tenantId, festivalId],
  );
  assert.equal(settingsRes.rows.length, 1);
  assert.equal(settingsRes.rows[0].show_competition_grades, false);
  assert.equal(settingsRes.rows[0].show_competition_points, false);
  assert.equal(settingsRes.rows[0].show_all_grade_winners, false);
  assert.equal(settingsRes.rows[0].show_category_top_scorers, false);
  assert.equal(settingsRes.rows[0].show_candidate_points_grades, false);

  // 2. All switches OFF -> grade & points masked; individual standings RPC returns 0 rows; candidate profile hides points/grades
  const pubOff = await db.query(`SELECT * FROM public.get_public_published_results($1::uuid, $2::uuid, true)`, [tenantId, festivalId]);
  assert.equal(pubOff.rows.every((r) => r.grade === null && r.points_awarded === null), true);

  const indOff = await db.query(`SELECT * FROM public.get_public_individual_standings_scoped($1::uuid, $2::uuid)`, [tenantId, festivalId]);
  assert.equal(indOff.rows.length, 0);

  const candOff = await db.query(`SELECT public.get_public_candidate_profile('amina-101') AS payload`);
  assert.equal(candOff.rows[0].payload.show_candidate_points_grades, false);
  assert.equal(candOff.rows[0].payload.published_results.every((r) => r.grade === null && r.points_awarded === null), true);

  // 3. Switch 3 (show_all_grade_winners) ON alone -> non-podium Bilal gets grade='A', podium Amina stays grade=NULL, points=NULL
  await db.query(`UPDATE public.festival_leaderboard_settings SET show_all_grade_winners = true WHERE festival_id = $1`, [festivalId]);
  const pubS3 = await db.query(`SELECT participant_name, rank, grade, points_awarded FROM public.get_public_published_results($1::uuid, $2::uuid, true)`, [tenantId, festivalId]);
  const bilalS3 = pubS3.rows.find((r) => r.participant_name === 'Bilal');
  const aminaS3 = pubS3.rows.find((r) => r.participant_name === 'Amina' && r.rank === 1);
  assert.equal(bilalS3.grade, 'A');
  assert.equal(bilalS3.points_awarded, null);
  assert.equal(aminaS3.grade, null);

  // 4. Switch 6 (show_category_top_scorers) ON while Switch 2 (points) is OFF -> RPC returns individual standings excluding group item (Amina=10, NOT 30!)
  await db.query(`UPDATE public.festival_leaderboard_settings SET show_category_top_scorers = true WHERE festival_id = $1`, [festivalId]);
  const indOn = await db.query(`SELECT * FROM public.get_public_individual_standings_scoped($1::uuid, $2::uuid)`, [tenantId, festivalId]);
  assert.equal(indOn.rows.length, 2);
  const aminaInd = indOn.rows.find((r) => r.participant_name === 'Amina');
  assert.equal(Number(aminaInd.total_points), 10, 'Group item (+20) must be excluded from individual standings');
  assert.equal(aminaInd.profile_slug, 'amina-101');
  assert.equal(aminaInd.chest_number, '101');

  // 5. Switch 4 (show_candidate_points_grades) ON -> candidate profile exposes points/grades + is_group flag
  await db.query(`UPDATE public.festival_leaderboard_settings SET show_candidate_points_grades = true WHERE festival_id = $1`, [festivalId]);
  const candOn = await db.query(`SELECT public.get_public_candidate_profile('amina-101') AS payload`);
  assert.equal(candOn.rows[0].payload.show_candidate_points_grades, true);
  assert.equal(candOn.rows[0].payload.profile.chest_number, '101');
  const soloRes = candOn.rows[0].payload.published_results.find((r) => r.item_name === 'Speech');
  const groupRes = candOn.rows[0].payload.published_results.find((r) => r.item_name === 'Group Song');
  assert.equal(soloRes.is_group, false);
  assert.equal(soloRes.grade, 'A+');
  assert.equal(soloRes.points_awarded, 10);
  assert.equal(groupRes.is_group, true);
  assert.equal(groupRes.points_awarded, 20);
});

test('candidate published results sort ranks first (1st/2nd/3rd), then grades (A+ -> C), then unranked ungraded items last', () => {
  const input = [
    { result_id: 'none-new', rank: null, grade: null, points_awarded: 0, published_at: '2026-11-30T12:00:00Z' },
    { result_id: 'grade-b', rank: null, grade: 'B', points_awarded: 1, published_at: '2026-11-30T09:00:00Z' },
    { result_id: 'rank-2', rank: 2, grade: 'A', points_awarded: 7, published_at: '2026-11-30T08:00:00Z' },
    { result_id: 'none-empty', rank: null, grade: '  ', points_awarded: null, published_at: '2026-11-30T10:00:00Z' },
    { result_id: 'grade-aplus', rank: null, grade: 'A+', points_awarded: 3, published_at: '2026-11-30T07:00:00Z' },
    { result_id: 'rank-1-nograde', rank: 1, grade: null, points_awarded: null, published_at: '2026-11-30T06:00:00Z' },
    { result_id: 'grade-a', rank: null, grade: 'a', points_awarded: 2, published_at: '2026-11-30T11:00:00Z' },
    { result_id: 'rank-3', rank: 3, grade: 'B', points_awarded: 3, published_at: '2026-11-30T05:00:00Z' },
  ];

  const sorted = sortCandidatePublishedResults(input);
  assert.deepEqual(
    sorted.map((item) => item.result_id),
    [
      'rank-1-nograde',
      'rank-2',
      'rank-3',
      'grade-aplus',
      'grade-a',
      'grade-b',
      'none-new',
      'none-empty',
    ],
  );

  const candidateTsx = fs.readFileSync(path.join(root, 'src/app/candidate/[slug].tsx'), 'utf8');
  assert.match(candidateTsx, /sortCandidatePublishedResults/);
  assert.match(candidateTsx, /sortedPublishedResults\.map/);

  const curtainJs = fs.readFileSync(path.join(root, 'public/festival-curtain.js'), 'utf8');
  assert.doesNotMatch(curtainJs, /conso-curtain__word|conso-curtain__clip|inferLabel|setWord/);
  assert.match(curtainJs, /conso-curtain__band/);
});

test('candidate profile resolves team colors for white-glass + bottom team gradient backdrop', () => {
  assert.equal(resolveCandidateTeamTheme(null), null);
  assert.equal(resolveCandidateTeamTheme('LA-COSMIX')?.hex, '#6D28D9');
  assert.equal(resolveCandidateTeamTheme('AL COGNIX')?.hex, '#E11D48');
  assert.equal(resolveCandidateTeamTheme('EL-CLARIX')?.hex, '#2563EB');
  assert.equal(resolveCandidateTeamTheme('LO-GLIFIX')?.hex, '#10B981');
  assert.equal(resolveCandidateTeamTheme('DER-ZENIX')?.hex, '#F59E0B');

  const candidateTsx = fs.readFileSync(path.join(root, 'src/app/candidate/[slug].tsx'), 'utf8');
  const backdropTsx = fs.readFileSync(path.join(root, 'src/components/publicLanding/PublicGlassBackdrop.tsx'), 'utf8');
  assert.match(candidateTsx, /teamColorRgb=\{teamTheme\?\.rgb\}/);
  assert.match(candidateTsx, /premiumCardShadow/);
  assert.match(backdropTsx, /teamColorRgb\?: string \| null/);
});

test('main domain root routes to /explore, /login stays auth entry, and Find Me scopes Campus vs dual-tenant', () => {
  const rootFn = fs.readFileSync(path.join(root, 'functions/index.ts'), 'utf8');
  const rootApp = fs.readFileSync(path.join(root, 'src/app/index.tsx'), 'utf8');
  const candidateSearch = fs.readFileSync(path.join(root, 'src/app/(public)/candidate-search.tsx'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.json'), 'utf8'));
  const routes = JSON.parse(fs.readFileSync(path.join(root, 'public/_routes.json'), 'utf8'));
  const loginTsx = fs.readFileSync(path.join(root, 'src/app/(auth)/login.tsx'), 'utf8');
  const htmlTsx = fs.readFileSync(path.join(root, 'src/app/+html.tsx'), 'utf8');

  assert.match(rootFn, /\/explore\.html/);
  assert.match(rootApp, /window\.location\.replace\('\/explore'\)/);
  assert.equal(manifest.start_url, '/login?installedPortal=main');
  assert.equal(routes.include.includes('/'), true);
  assert.match(loginTsx, /<PortalInstallPrompt\s+portal="main"\s*\/>/);
  assert.match(htmlTsx, /__mainPortalInstallEvent/);
  assert.match(candidateSearch, /params\.tenant_id \|\| params\.festival_id[\s\S]*ScopedCandidateSearchPage[\s\S]*DualCandidateSearchPage/);
  assert.match(candidateSearch, /DEFAULT_TENANT_ID/);
  assert.match(candidateSearch, /CAMPUS_TENANT_ID/);
});

test('public metadata and content contain no 5th edition references', () => {
  const files = [
    'public/festival-content.json',
    'public/festival-subpage-shell.js',
    'src/components/publicLanding/PublicFestivalMenu.tsx',
    'public/assets/index-conso26v2.js',
    'public/assets/RouteLink-conso26v2.js',
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.doesNotMatch(content, /5th\s*(annual\s*)?edition|fifth\s*edition/i, `${rel} must not mention 5th edition`);
  }
});




