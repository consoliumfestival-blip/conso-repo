export type PublicIndividualRankingRow = {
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

export type PublicCategoryTopScorer = PublicIndividualRankingRow & {
  category_rank: number;
};

export type PublicCategoryTopScorersGroup = {
  category_code: string;
  category_label: string;
  toppers: PublicCategoryTopScorer[];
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

export function normalizeCategoryCode(raw: unknown): string {
  const value = String(raw ?? '').trim().toUpperCase();
  return value || 'GENERAL';
}

export function getCategoryDisplayLabel(categoryCode: string): string {
  const code = normalizeCategoryCode(categoryCode);
  return CATEGORY_LABELS[code] || code;
}

export function normalizeGradeCode(raw: unknown): 'A+' | 'A' | 'B' | 'C' | null {
  const value = String(raw ?? '').trim().toUpperCase();
  if (value === 'A+' || value === 'A' || value === 'B' || value === 'C') return value;
  return null;
}

function compareStandings(
  a: Omit<PublicIndividualRankingRow, 'rank'>,
  b: Omit<PublicIndividualRankingRow, 'rank'>,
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

function assignRanks(
  rows: Omit<PublicIndividualRankingRow, 'rank'>[],
): PublicIndividualRankingRow[] {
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

function toCount(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function cleanText(value: unknown, fallback = ''): string {
  const text = String(value ?? '').trim();
  return text || fallback;
}

export function buildIndividualStandingsFromRpcRows(rawRows: any[]): PublicIndividualRankingRow[] {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return [];
  const normalized: Omit<PublicIndividualRankingRow, 'rank'>[] = [];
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

/**
 * Fallback aggregator from published results when the dedicated RPC has not been
 * deployed yet. Strictly excludes group results and deduplicates (participant_id, item_id).
 */
export function buildIndividualStandingsFromResults(results: any[]): PublicIndividualRankingRow[] {
  if (!Array.isArray(results) || results.length === 0) return [];
  const deduped = new Map<string, any>();

  for (const row of results) {
    if (!row || typeof row !== 'object') continue;
    if (row.is_group === true) continue;
    const participantId = cleanText(row.participant_id);
    const participantName = cleanText(row.participant_name);
    if (!participantId || !participantName) continue;
    const itemKey = cleanText(row.item_id || row.item_name || row.result_id);
    const key = `${participantId}::${itemKey}`;
    if (!deduped.has(key)) {
      deduped.set(key, row);
    }
  }

  const byParticipant = new Map<string, Omit<PublicIndividualRankingRow, 'rank'>>();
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

    if (!existing.chest_number && row.chest_number) {
      existing.chest_number = cleanText(row.chest_number);
    }
    if (!existing.profile_slug && (row.participant_profile_slug || row.profile_slug)) {
      existing.profile_slug = cleanText(row.participant_profile_slug || row.profile_slug) || null;
    }

    const pts = toCount(row.points_awarded);
    const rank = Number(row.rank);
    const grade = normalizeGradeCode(row.grade);

    existing.total_points += pts;
    existing.result_count += 1;
    if (rank === 1) existing.first_places += 1;
    else if (rank === 2) existing.second_places += 1;
    else if (rank === 3) existing.third_places += 1;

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

function compareCategoryCode(a: string, b: string): number {
  const indexA = KNOWN_CATEGORY_ORDER.indexOf(a);
  const indexB = KNOWN_CATEGORY_ORDER.indexOf(b);
  if (indexA !== -1 && indexB !== -1) return indexA - indexB;
  if (indexA !== -1) return -1;
  if (indexB !== -1) return 1;
  return a.localeCompare(b);
}

/**
 * Builds Category Toppers (1st, 2nd, 3rd + ties) per category strictly from
 * individual standings.
 */
export function buildCategoryTopScorers(
  standings: PublicIndividualRankingRow[],
  maxRank = 3,
): PublicCategoryTopScorersGroup[] {
  if (!Array.isArray(standings) || standings.length === 0) return [];
  const grouped = new Map<string, PublicIndividualRankingRow[]>();

  for (const row of standings) {
    if (!row || row.total_points <= 0) continue;
    const code = normalizeCategoryCode(row.category_code);
    const list = grouped.get(code) || [];
    list.push(row);
    grouped.set(code, list);
  }

  const codes = Array.from(grouped.keys()).sort(compareCategoryCode);
  const groups: PublicCategoryTopScorersGroup[] = [];

  for (const code of codes) {
    const candidates = [...(grouped.get(code) || [])].sort(compareStandings);
    const toppers: PublicCategoryTopScorer[] = [];
    let lastPoints: number | null = null;
    let lastRank = 0;

    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      const categoryRank =
        lastPoints !== null && candidate.total_points === lastPoints ? lastRank : index + 1;
      if (categoryRank > maxRank) break;
      lastPoints = candidate.total_points;
      lastRank = categoryRank;
      toppers.push({
        ...candidate,
        category_rank: categoryRank,
      });
    }

    if (toppers.length > 0) {
      groups.push({
        category_code: code,
        category_label: getCategoryDisplayLabel(code),
        toppers,
      });
    }
  }

  return groups;
}
