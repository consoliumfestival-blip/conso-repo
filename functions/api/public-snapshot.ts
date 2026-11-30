type Environment = {
  EXPO_PUBLIC_SUPABASE_URL?: string;
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  EXPO_PUBLIC_SUPABASE_ANON_KEY?: string;
};

type IndividualStandingRow = {
  rank: number;
  participant_id: string;
  participant_name: string;
  chest_number: string;
  organisation_id: string | null;
  organisation_name: string;
  category_code: string;
  profile_slug: string | null;
  total_points: number;
  result_count: number;
  first_places: number;
  second_places: number;
  third_places: number;
  grade_a_plus_count: number;
  grade_a_count: number;
  grade_b_count: number;
  grade_c_count: number;
};

type CategoryTopScorer = IndividualStandingRow & { category_rank: number };
type CategoryTopScorersGroup = {
  category_code: string;
  category_label: string;
  toppers: CategoryTopScorer[];
};

const KNOWN_CATEGORY_ORDER = ['KIDS', 'SUB', 'LP', 'UP', 'HS', 'HSS', 'JR', 'SR', 'GEN', 'GENERAL'];
const CATEGORY_LABELS: Record<string, string> = {
  KIDS: 'Kids',
  SUB: 'Sub Junior',
  LP: 'Lower Primary (LP)',
  UP: 'Upper Primary (UP)',
  HS: 'High School (HS)',
  HSS: 'Higher Secondary (HSS)',
  JR: 'Junior',
  SR: 'Senior',
  GEN: 'General',
  GENERAL: 'General',
};

function normalizeCategoryCode(raw: unknown): string {
  const value = String(raw ?? '').trim().toUpperCase();
  return value || 'GENERAL';
}

function getCategoryDisplayLabel(code: string): string {
  const normalized = normalizeCategoryCode(code);
  return CATEGORY_LABELS[normalized] || normalized;
}

function normalizeGradeCode(raw: unknown): 'A+' | 'A' | 'B' | 'C' | null {
  const value = String(raw ?? '').trim().toUpperCase();
  if (value === 'A+' || value === 'A' || value === 'B' || value === 'C') return value;
  return null;
}

function toCount(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function cleanText(value: unknown, fallback = ''): string {
  const text = String(value ?? '').trim();
  return text || fallback;
}

function compareStandings(
  a: Omit<IndividualStandingRow, 'rank'>,
  b: Omit<IndividualStandingRow, 'rank'>,
): number {
  return (
    b.total_points - a.total_points ||
    b.first_places - a.first_places ||
    b.second_places - a.second_places ||
    b.third_places - a.third_places ||
    b.grade_a_plus_count - a.grade_a_plus_count ||
    b.grade_a_count - a.grade_a_count ||
    a.participant_name.localeCompare(b.participant_name)
  );
}

function assignRanks(rows: Omit<IndividualStandingRow, 'rank'>[]): IndividualStandingRow[] {
  const sorted = [...rows].sort(compareStandings);
  let lastPoints: number | null = null;
  let lastRank = 0;
  return sorted.map((row, index) => {
    const rank = lastPoints !== null && row.total_points === lastPoints ? lastRank : index + 1;
    lastPoints = row.total_points;
    lastRank = rank;
    return { ...row, rank };
  });
}

function buildIndividualStandingsFromRpcRows(rawRows: any[]): IndividualStandingRow[] {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return [];
  const normalized: Omit<IndividualStandingRow, 'rank'>[] = [];
  const seen = new Set<string>();
  for (const raw of rawRows) {
    if (!raw || typeof raw !== 'object') continue;
    const participantId = cleanText(raw.participant_id);
    const participantName = cleanText(raw.participant_name);
    if (!participantId || !participantName || seen.has(participantId)) continue;
    seen.add(participantId);

    const totalPoints = toCount(raw.total_points);
    const resultCount = toCount(raw.result_count);
    const firstPlaces = toCount(raw.first_places);
    const secondPlaces = toCount(raw.second_places);
    const thirdPlaces = toCount(raw.third_places);
    const gradeAPlus = toCount(raw.grade_a_plus_count);
    const gradeA = toCount(raw.grade_a_count);
    const gradeB = toCount(raw.grade_b_count);
    const gradeC = toCount(raw.grade_c_count);

    if (
      totalPoints <= 0 &&
      firstPlaces <= 0 &&
      secondPlaces <= 0 &&
      thirdPlaces <= 0 &&
      gradeAPlus <= 0 &&
      gradeA <= 0 &&
      gradeB <= 0 &&
      gradeC <= 0
    ) {
      continue;
    }

    normalized.push({
      participant_id: participantId,
      participant_name: participantName,
      chest_number: cleanText(raw.chest_number),
      organisation_id: cleanText(raw.organisation_id) || null,
      organisation_name: cleanText(raw.organisation_name, 'Unassigned'),
      category_code: normalizeCategoryCode(raw.category_code),
      profile_slug: cleanText(raw.profile_slug) || null,
      total_points: totalPoints,
      result_count: resultCount,
      first_places: firstPlaces,
      second_places: secondPlaces,
      third_places: thirdPlaces,
      grade_a_plus_count: gradeAPlus,
      grade_a_count: gradeA,
      grade_b_count: gradeB,
      grade_c_count: gradeC,
    });
  }
  return assignRanks(normalized);
}

function buildIndividualStandingsFromResults(results: any[]): IndividualStandingRow[] {
  if (!Array.isArray(results) || results.length === 0) return [];
  const deduped = new Map<string, any>();
  for (const row of results) {
    if (!row || typeof row !== 'object' || row.is_group === true) continue;
    const participantId = cleanText(row.participant_id);
    const participantName = cleanText(row.participant_name);
    if (!participantId || !participantName) continue;
    const itemKey = cleanText(row.item_id || row.item_name || row.result_id);
    const key = `${participantId}::${itemKey}`;
    if (!deduped.has(key)) deduped.set(key, row);
  }

  const byParticipant = new Map<string, Omit<IndividualStandingRow, 'rank'>>();
  for (const row of deduped.values()) {
    const participantId = cleanText(row.participant_id);
    const existing = byParticipant.get(participantId) || {
      participant_id: participantId,
      participant_name: cleanText(row.participant_name),
      chest_number: cleanText(row.chest_number),
      organisation_id: cleanText(row.organisation_id) || null,
      organisation_name: cleanText(row.organisation_name, 'Unassigned'),
      category_code: normalizeCategoryCode(
        row.participant_category_code ||
          (Array.isArray(row.item_category_codes) ? row.item_category_codes[0] : ''),
      ),
      profile_slug: cleanText(row.participant_profile_slug || row.profile_slug) || null,
      total_points: 0,
      result_count: 0,
      first_places: 0,
      second_places: 0,
      third_places: 0,
      grade_a_plus_count: 0,
      grade_a_count: 0,
      grade_b_count: 0,
      grade_c_count: 0,
    };
    if (!existing.chest_number && row.chest_number) existing.chest_number = cleanText(row.chest_number);
    if (!existing.profile_slug && (row.participant_profile_slug || row.profile_slug)) {
      existing.profile_slug = cleanText(row.participant_profile_slug || row.profile_slug) || null;
    }
    existing.total_points += toCount(row.points_awarded);
    existing.result_count += 1;
    const rank = Number(row.rank);
    if (rank === 1) existing.first_places += 1;
    else if (rank === 2) existing.second_places += 1;
    else if (rank === 3) existing.third_places += 1;
    const grade = normalizeGradeCode(row.grade);
    if (grade === 'A+') existing.grade_a_plus_count += 1;
    else if (grade === 'A') existing.grade_a_count += 1;
    else if (grade === 'B') existing.grade_b_count += 1;
    else if (grade === 'C') existing.grade_c_count += 1;
    byParticipant.set(participantId, existing);
  }

  return assignRanks(
    Array.from(byParticipant.values()).filter(
      (row) =>
        row.total_points > 0 ||
        row.first_places > 0 ||
        row.second_places > 0 ||
        row.third_places > 0 ||
        row.grade_a_plus_count > 0 ||
        row.grade_a_count > 0 ||
        row.grade_b_count > 0 ||
        row.grade_c_count > 0,
    ),
  );
}

function buildCategoryTopScorers(standings: IndividualStandingRow[], maxRank = 3): CategoryTopScorersGroup[] {
  if (!Array.isArray(standings) || standings.length === 0) return [];
  const grouped = new Map<string, IndividualStandingRow[]>();
  for (const row of standings) {
    if (!row || row.total_points <= 0) continue;
    const code = normalizeCategoryCode(row.category_code);
    const list = grouped.get(code) || [];
    list.push(row);
    grouped.set(code, list);
  }
  const codes = Array.from(grouped.keys()).sort((a, b) => {
    const idxA = KNOWN_CATEGORY_ORDER.indexOf(a);
    const idxB = KNOWN_CATEGORY_ORDER.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });

  const groups: CategoryTopScorersGroup[] = [];
  for (const code of codes) {
    const candidates = [...(grouped.get(code) || [])].sort(compareStandings);
    const toppers: CategoryTopScorer[] = [];
    let lastPoints: number | null = null;
    let lastRank = 0;
    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      const categoryRank =
        lastPoints !== null && candidate.total_points === lastPoints ? lastRank : index + 1;
      if (categoryRank > maxRank) break;
      lastPoints = candidate.total_points;
      lastRank = categoryRank;
      toppers.push({ ...candidate, category_rank: categoryRank });
    }
    if (toppers.length > 0) {
      groups.push({ category_code: code, category_label: getCategoryDisplayLabel(code), toppers });
    }
  }
  return groups;
}

type PagesContext = {
  request: Request;
  env: Environment;
};

type PublicFlags = {
  public_page: boolean;
  public_leaderboard: boolean;
  sections: { schedule: boolean; results: boolean; participant_results: boolean; media: boolean };
};

type PublicContext = {
  features: PublicFlags;
  settings: Record<string, unknown> | null;
  festivalId: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VERSION_EDGE_TTL_SECONDS = 5;
const REVISION_DATA_EDGE_TTL_SECONDS = 300;
const MAX_BROWSER_AGE_MS = 60_000;
const RPC_PAGE_SIZE = 1000;
const RPC_MAX_ROWS = 25_000;
const RPC_PAGE_CONCURRENCY = 4;
const SUPABASE_FETCH_TIMEOUT_MS = 15_000;
const pending = new Map<string, Promise<unknown>>();

function disabledFlags(): PublicFlags {
  return {
    public_page: false,
    public_leaderboard: false,
    sections: { schedule: false, results: false, participant_results: false, media: false },
  };
}

function normalizeFlags(raw: any): PublicFlags {
  if (!raw || raw.public_page !== true) return disabledFlags();
  return {
    public_page: true,
    public_leaderboard: raw.public_leaderboard === true,
    sections: {
      schedule: raw.sections?.schedule === true,
      results: raw.sections?.results === true,
      participant_results: raw.sections?.participant_results === true,
      media: raw.sections?.media === true,
    },
  };
}

function matchesIfNoneMatch(headerValue: string | null, etag: string): boolean {
  if (!headerValue) return false;
  const target = etag.trim();
  return headerValue.split(',').some((part) => {
    const token = part.trim();
    return token === '*' || token === target;
  });
}

function json(body: unknown, status = 200, cacheStatus?: string, etag?: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      ...(cacheStatus ? { 'X-Public-Snapshot-Cache': cacheStatus } : {}),
      ...(etag ? { ETag: etag } : {}),
    },
  });
}

function credentials(env: Environment) {
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !/^https:\/\//.test(url)) throw new Error('Public data source is unavailable');
  return { url: url.replace(/\/$/, ''), key };
}

function parseContentRangeTotal(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const slash = headerValue.lastIndexOf('/');
  if (slash < 0) return null;
  const totalPart = headerValue.slice(slash + 1).trim();
  return /^\d+$/.test(totalPart) ? Number(totalPart) : null;
}

async function supabaseGet<T>(env: Environment, path: string, body?: Record<string, unknown>): Promise<T> {
  const { url, key } = credentials(env);
  const response = await fetch(`${url}/rest/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    signal: AbortSignal.timeout(SUPABASE_FETCH_TIMEOUT_MS),
    headers: {
      apikey: key,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error(`Public data source returned ${response.status}`);
  return response.json() as Promise<T>;
}

async function fetchRpcPage<T>(
  url: string,
  key: string,
  path: string,
  body: Record<string, unknown>,
  limit: number,
  offset: number,
  includeExactCount: boolean,
): Promise<{ page: T[]; total: number | null }> {
  const separator = path.includes('?') ? '&' : '?';
  const response = await fetch(`${url}/rest/v1/${path}${separator}limit=${limit}&offset=${offset}`, {
    method: 'POST',
    signal: AbortSignal.timeout(SUPABASE_FETCH_TIMEOUT_MS),
    headers: {
      apikey: key,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(includeExactCount ? { Prefer: 'count=exact' } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Public data source returned ${response.status}`);
  const total = includeExactCount ? parseContentRangeTotal(response.headers.get('Content-Range')) : null;
  const page = await response.json() as unknown;
  if (!Array.isArray(page)) throw new Error('Invalid public response');
  return { page: page as T[], total };
}

async function supabaseGetPaged<T>(
  env: Environment,
  path: string,
  body: Record<string, unknown>,
  pageSize = RPC_PAGE_SIZE,
  maxRows = RPC_MAX_ROWS,
): Promise<T[]> {
  const { url, key } = credentials(env);
  const first = await fetchRpcPage<T>(url, key, path, body, pageSize, 0, true);
  const rows: T[] = [...first.page];
  const expectedTotal = first.total;

  if (expectedTotal !== null) {
    if (expectedTotal > maxRows) {
      throw new Error('Public data exceeded maximum row guard');
    }
    if (rows.length >= expectedTotal) return rows;
    if (first.page.length === 0) throw new Error('Public data response truncated');

    const effectivePageSize = Math.min(pageSize, first.page.length);
    const offsets: number[] = [];
    for (let offset = rows.length; offset < expectedTotal; offset += effectivePageSize) {
      offsets.push(offset);
    }

    for (let index = 0; index < offsets.length; index += RPC_PAGE_CONCURRENCY) {
      const batch = offsets.slice(index, index + RPC_PAGE_CONCURRENCY);
      const results = await Promise.all(
        batch.map((offset) => fetchRpcPage<T>(url, key, path, body, effectivePageSize, offset, false)),
      );
      for (const result of results) {
        rows.push(...result.page);
      }
    }

    if (rows.length < expectedTotal) {
      throw new Error('Public data response truncated');
    }
    return rows;
  }

  if (first.page.length < pageSize) return rows;
  const effectivePageSize = first.page.length;
  for (let offset = rows.length; ; offset += effectivePageSize) {
    if (rows.length >= maxRows) {
      throw new Error('Public data exceeded maximum row guard');
    }
    const next = await fetchRpcPage<T>(url, key, path, body, effectivePageSize, offset, false);
    rows.push(...next.page);
    if (next.page.length < effectivePageSize || next.page.length === 0) {
      break;
    }
  }

  return rows;
}

function cacheKey(requestUrl: URL, kind: 'context' | 'snapshot' | 'version', tenantId: string, festivalId?: string, revision?: string | null) {
  const url = new URL('/_public-cache/v1', requestUrl.origin);
  url.searchParams.set('kind', kind);
  url.searchParams.set('tenant_id', tenantId);
  if (festivalId) url.searchParams.set('festival_id', festivalId);
  if (revision !== undefined) url.searchParams.set('revision', revision ?? 'disabled');
  return new Request(url.toString());
}

async function loadVersion(env: Environment, tenantId: string): Promise<string | null> {
  const raw = await supabaseGet<number | string | null>(env, 'rpc/get_public_snapshot_revision', { p_tenant_id: tenantId });
  if (raw === null) return null;
  const revision = String(raw);
  if (!/^(0|[1-9][0-9]*)$/.test(revision)) throw new Error('Invalid public revision');
  return revision;
}

async function sharedVersion(requestUrl: URL, env: Environment, tenantId: string) {
  return shared(cacheKey(requestUrl, 'version', tenantId), () => loadVersion(env, tenantId), VERSION_EDGE_TTL_SECONDS);
}

async function shared<T>(key: Request, build: () => Promise<T>, ttlSeconds = VERSION_EDGE_TTL_SECONDS): Promise<{ value: T; cacheStatus: string }> {
  // Cache API is available in Pages Functions on both custom and pages.dev domains.
  // It is local to a Cloudflare data centre, so each location can fill independently.
  const cache = (globalThis as any).caches?.default as Cache | undefined;
  const cached = await cache?.match(key).catch(() => undefined);
  if (cached) return { value: await cached.json() as T, cacheStatus: 'HIT' };

  const flightKey = key.url;
  const existing = pending.get(flightKey);
  if (existing) return { value: await existing as T, cacheStatus: 'MISS' };

  const flight = (async () => {
    const value = await build();
    if (cache) {
      await cache.put(key, new Response(JSON.stringify(value), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttlSeconds}` },
      })).catch(() => { console.warn('Public snapshot edge cache write failed'); });
    }
    return value;
  })();
  pending.set(flightKey, flight);
  try { return { value: await flight, cacheStatus: cache ? 'MISS' : 'BYPASS' }; }
  finally { pending.delete(flightKey); }
}

async function loadContext(env: Environment, tenantId: string): Promise<PublicContext> {
  const [rawFeatures, rawSettings] = await Promise.all([
    supabaseGet<any>(env, 'rpc/get_public_tenant_feature_settings', { p_tenant_id: tenantId }),
    supabaseGet<any[]>(env, 'rpc/get_public_leaderboard_settings', { p_tenant_id: tenantId, p_festival_id: null }),
  ]);
  const features = normalizeFlags(rawFeatures);
  const settings = Array.isArray(rawSettings) ? rawSettings[0] ?? null : null;
  if (!features.public_page) return { features, settings: null, festivalId: null };
  const visibleSettings = settings?.is_public_visible === true ? settings : null;
  const festivalId = visibleSettings?.festival_id ?? await supabaseGet<string | null>(
    env, 'rpc/get_public_active_festival_id', { p_tenant_id: tenantId },
  );
  if (festivalId !== null && (typeof festivalId !== 'string' || !UUID.test(festivalId))) {
    throw new Error('Invalid public festival');
  }
  return { features, settings: visibleSettings, festivalId };
}

async function itemCodes(env: Environment, tenantId: string, festivalId: string, rows: any[]): Promise<Record<string, string>> {
  const ids = [...new Set(rows.map((row) => row.item_id).filter((id) => typeof id === 'string' && UUID.test(id)))];
  const codes: Record<string, string> = {};
  const chunks: string[][] = [];
  for (let offset = 0; offset < ids.length; offset += 100) {
    chunks.push(ids.slice(offset, offset + 100));
  }
  const chunkResults = await Promise.all(chunks.map((chunk) => {
    const params = new URLSearchParams({
      select: 'id,item_code',
      id: `in.(${chunk.join(',')})`,
      tenant_id: `eq.${tenantId}`,
      festival_id: `eq.${festivalId}`,
    });
    // The old public provider treats missing item codes as optional display data.
    return supabaseGet<any[]>(env, `items?${params}`).catch(() => []);
  }));
  for (const items of chunkResults) {
    for (const item of items) codes[item.id] = item.item_code || '';
  }
  return codes;
}

function mappedResults(rows: any[], codes: Record<string, string>) {
  return rows.map((row) => ({
    ...row,
    item_category_codes: Array.isArray(row.item_category_codes) ? row.item_category_codes : [],
    rank: row.rank == null ? null : Number(row.rank),
    points_awarded: Number(row.points_awarded ?? 0),
    item_code: codes[row.item_id] || '',
  }));
}

function mappedSchedules(rows: any[]) {
  return rows.map((row) => ({
    ...row,
    id: row.schedule_id,
    venues: row.venue_id ? { id: row.venue_id, name: row.venue_name, location: row.venue_location } : null,
    items: {
      id: row.item_id,
      item_code: row.item_code,
      item_name_en: row.item_name,
      item_name_ml: row.item_name_ml,
      item_type: row.item_type,
      category_codes: row.item_category_codes || [],
    },
  }));
}

async function loadSnapshot(env: Environment, tenantId: string, festivalId: string, context: PublicContext, revision: string) {
  // Date the snapshot before any read, so a concurrent Hide cannot extend the
  // lifetime of data read earlier while other RPCs are still in flight.
  const generatedAt = new Date().toISOString();
  const { features, settings } = context;
  const showResults = features.public_page && features.sections.results && settings?.is_public_visible === true;
  const showLeaderboard = showResults && features.public_leaderboard;
  const showTeamRoster = features.public_page && features.public_leaderboard && features.sections.results;
  const showIndividualRankings = showLeaderboard && settings?.show_individual_rankings === true;
  const showCategoryTopScorers = showLeaderboard && settings?.show_category_top_scorers === true;
  const needIndividualStandings = showIndividualRankings || showCategoryTopScorers;
  // get_public_participant_results_scoped projects the exact same rows as
  // get_public_published_results_scoped(..., true), gated by features.sections.participant_results.
  // Reusing `results` avoids fetching thousands of rows twice per snapshot rebuild.
  const [leaderboard, results, schedules, teamRoster, rawIndividualStandings] = await Promise.all([
    showLeaderboard ? supabaseGet<any[]>(env, 'rpc/get_public_leaderboard_scoped', { p_tenant_id: tenantId, p_festival_id: festivalId }) : [],
    showResults ? supabaseGetPaged<any>(env, 'rpc/get_public_published_results_scoped', { p_tenant_id: tenantId, p_festival_id: festivalId, p_include_participant_details: true }) : [],
    features.sections.schedule ? supabaseGetPaged<any>(env, 'rpc/get_public_schedules_scoped', { p_tenant_id: tenantId, p_festival_id: festivalId }) : [],
    showTeamRoster ? supabaseGet<any[]>(env, 'rpc/get_public_team_roster_scoped', { p_tenant_id: tenantId, p_festival_id: festivalId }) : [],
    needIndividualStandings
      ? supabaseGetPaged<any>(env, 'rpc/get_public_individual_standings_scoped', { p_tenant_id: tenantId, p_festival_id: festivalId }).catch(() => null)
      : null,
  ]);
  if (![leaderboard, results, schedules, teamRoster].every(Array.isArray)) throw new Error('Invalid public response');
  const codes = await itemCodes(env, tenantId, festivalId, results);
  const mappedResultRows = mappedResults(results, codes);
  const computedIndividualStandings = needIndividualStandings
    ? (Array.isArray(rawIndividualStandings)
        ? buildIndividualStandingsFromRpcRows(rawIndividualStandings)
        : buildIndividualStandingsFromResults(mappedResultRows))
    : [];
  const individualRankings = showIndividualRankings ? computedIndividualStandings : [];
  const categoryTopScorers = showCategoryTopScorers
    ? buildCategoryTopScorers(computedIndividualStandings, 10)
    : [];
  const rosterIds = new Set(teamRoster.map((row) => row.organisation_id));
  const publishedById = new Map(leaderboard.map((row) => [row.organisation_id, row]));
  const standings = [
    ...teamRoster.map((team) => ({
      ...team,
      total_points: 0, first_place_count: 0, second_place_count: 0, third_place_count: 0,
      grade_a_plus_count: 0, grade_a_count: 0, grade_b_count: 0, grade_c_count: 0,
      result_count: 0, grace_marks_awarded: 0,
      ...publishedById.get(team.organisation_id),
    })),
    ...leaderboard.filter((row) => !rosterIds.has(row.organisation_id)),
  ];
  return {
    tenant_id: tenantId,
    revision,
    festival_id: festivalId,
    generated_at: generatedAt,
    expires_at: new Date(Date.parse(generatedAt) + MAX_BROWSER_AGE_MS).toISOString(),
    features,
    settings,
    leaderboard: standings.map((row) => ({
      ...row,
      total_points: Number(row.total_points ?? 0),
      first_place_count: Number(row.first_place_count ?? 0),
      second_place_count: Number(row.second_place_count ?? 0),
      third_place_count: Number(row.third_place_count ?? 0),
      grade_a_plus_count: Number(row.grade_a_plus_count ?? 0),
      grade_a_count: Number(row.grade_a_count ?? 0),
      grade_b_count: Number(row.grade_b_count ?? 0),
      grade_c_count: Number(row.grade_c_count ?? 0),
      result_count: Number(row.result_count ?? 0),
      grace_marks_awarded: Number(row.grace_marks_awarded ?? 0),
    })),
    results: mappedResultRows,
    participant_results: showResults && features.sections.participant_results ? mappedResultRows : [],
    individual_rankings: individualRankings,
    category_top_scorers: categoryTopScorers,
    schedules: mappedSchedules(schedules),
  };
}

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const requestUrl = new URL(request.url);
  const rawTenantId = requestUrl.searchParams.get('tenant_id');
  if (!rawTenantId || !UUID.test(rawTenantId)) return json({ error: 'Valid tenant_id is required' }, 400);
  const tenantId = rawTenantId.toLowerCase();
  try {
    const version = await sharedVersion(requestUrl, env, tenantId);
    const contextResult = await shared(
      cacheKey(requestUrl, 'context', tenantId, undefined, version.value),
      () => loadContext(env, tenantId),
      REVISION_DATA_EDGE_TTL_SECONDS,
    );
    const context = contextResult.value;
    const festivalId = context.festivalId;
    const etag = `W/"snap:${tenantId}:${festivalId || 'none'}:${version.value ?? 'disabled'}"`;
    if (!context.features.public_page || typeof festivalId !== 'string') {
      if (matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
        return new Response(null, {
          status: 304,
          headers: {
            ETag: etag,
            'Cache-Control': 'private, no-store, max-age=0',
            'X-Content-Type-Options': 'nosniff',
            'X-Public-Snapshot-Cache': contextResult.cacheStatus,
          },
        });
      }
      const generatedAt = new Date().toISOString();
      return json({
        tenant_id: tenantId, festival_id: null, generated_at: generatedAt,
        revision: version.value,
        expires_at: new Date(Date.parse(generatedAt) + MAX_BROWSER_AGE_MS).toISOString(),
        features: context.features, settings: null, leaderboard: [], results: [], participant_results: [], individual_rankings: [], category_top_scorers: [], schedules: [],
      }, 200, contextResult.cacheStatus, etag);
    }
    const snapshot = await shared(
      cacheKey(requestUrl, 'snapshot', tenantId, festivalId, version.value),
      () => loadSnapshot(env, tenantId, festivalId, context, version.value ?? 'disabled'),
      REVISION_DATA_EDGE_TTL_SECONDS,
    );
    if (matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': 'private, no-store, max-age=0',
          'X-Content-Type-Options': 'nosniff',
          'X-Public-Snapshot-Cache': snapshot.cacheStatus,
        },
      });
    }
    if (snapshot.cacheStatus === 'HIT') {
      const nowMs = Date.now();
      return json({
        ...snapshot.value,
        generated_at: new Date(nowMs).toISOString(),
        expires_at: new Date(nowMs + MAX_BROWSER_AGE_MS).toISOString(),
      }, 200, snapshot.cacheStatus, etag);
    }
    return json(snapshot.value, 200, snapshot.cacheStatus, etag);
  } catch (error) {
    console.error('Public snapshot read failed', error);
    // Never serve stale published data when the source or cache fails.
    return json({ error: 'Public data is temporarily unavailable' }, 503);
  }
}

export async function onRequestGetVersion({ request, env }: PagesContext): Promise<Response> {
  const requestUrl = new URL(request.url);
  const rawTenantId = requestUrl.searchParams.get('tenant_id');
  if (!rawTenantId || !UUID.test(rawTenantId)) return json({ error: 'Valid tenant_id is required' }, 400);
  const tenantId = rawTenantId.toLowerCase();
  try {
    const version = await sharedVersion(requestUrl, env, tenantId);
    return json({ tenant_id: tenantId, revision: version.value, checked_at: new Date().toISOString() }, 200, version.cacheStatus);
  } catch (error) {
    console.error('Public snapshot version read failed', error);
    return json({ error: 'Public data is temporarily unavailable' }, 503);
  }
}
