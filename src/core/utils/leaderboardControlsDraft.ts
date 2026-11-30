import type { LeaderboardSettings } from '../../services/leaderboardSettingsService';

export const PRESET_ITEM_LIMITS = ['5', '10', '15', '20'] as const;

export type LeaderboardControlsDraft = {
  isPublicVisible: boolean;
  autoRefreshEnabled: boolean;
  autoRefreshInterval: number;
  showRankMovement: boolean;
  showTimestamps: boolean;
  showGradeSummary: boolean;
  isFrozen: boolean;
  previewVisibility: 'draft' | 'public';
  posterEnabled: boolean;
  certificateEnabled: boolean;
  posterTopCount: number;
  showIndividualRankings: boolean;
  showCompetitionPointsGrades: boolean;
  showCompetitionGrades: boolean;
  showCompetitionPoints: boolean;
  showAllGradeWinners: boolean;
  showCategoryTopScorers: boolean;
  showCandidatePointsGrades: boolean;
  teamPointStatus: string;
  publicFestivalName: string;
  rankingMode: 'ALL' | 'LIMITED';
  limitSelectionMode: 'preset' | 'custom';
  itemLimit: string;
  limitPublicResults: boolean;
};

export type NormalizedLeaderboardSettingsPayload = {
  is_public_visible: boolean;
  auto_refresh_enabled: boolean;
  auto_refresh_interval: number;
  show_rank_movement: boolean;
  show_timestamps: boolean;
  show_grade_summary: boolean;
  is_frozen: boolean;
  preview_visibility: 'draft' | 'public';
  poster_enabled: boolean;
  certificate_enabled: boolean;
  poster_top_count: number;
  show_individual_rankings: boolean;
  show_competition_points_grades: boolean;
  show_competition_grades: boolean;
  show_competition_points: boolean;
  show_all_grade_winners: boolean;
  show_category_top_scorers: boolean;
  show_candidate_points_grades: boolean;
  team_point_status: string | null;
  public_festival_name: string | null;
  ranking_mode: 'ALL' | 'LIMITED';
  item_limit: number | null;
  limit_public_results: boolean;
};

export type PreviewResultInput = {
  result_id: string;
  registration_id?: string | null;
  item_id?: string | null;
  item_name?: string | null;
  item_name_ml?: string | null;
  is_group?: boolean | null;
  rank?: number | null;
  grade?: string | null;
  points_awarded?: number | null;
  published?: boolean | null;
  result_status?: string | null;
  public_visible?: boolean | null;
  published_at?: string | null;
};

export type PreviewItemInput = {
  id: string;
  item_code?: string | null;
  item_name_en?: string | null;
  item_name_ml?: string | null;
  participation_type?: string | null;
  category_codes?: string[] | null;
};

export type PreviewCategoryInput = {
  id?: string;
  code: string;
  name: string;
  sort_order?: number | null;
  is_active?: boolean | null;
};

export type PreviewIncludedItemRow = {
  itemId: string;
  publishOrder: number;
  includedInDraft: boolean;
  itemCode: string;
  itemName: string;
  itemNameMl: string;
  isGroup: boolean;
  categoryCodes: string[];
  resultCount: number;
  totalPoints: number;
  firstPlaceCount: number;
  firstPublishedAt: string | null;
  latestPublishedAt: string | null;
};

export type CategoryPreviewStat = {
  code: string;
  name: string;
  sortOrder: number;
  totalFestivalItems: number;
  corePublishedItems: number;
  publicVisibleItems: number;
  includedItems: number;
  heldBackItems: number;
  pendingAdminItems: number;
  includedResultsCount: number;
  includedPoints: number;
  includedOrders: number[];
};

export type DraftPreviewAnalytics = {
  totalFestivalItems: number;
  totalCorePublishedItems: number;
  totalPublicVisibleItems: number;
  includedItemsCount: number;
  heldBackItemsCount: number;
  pendingAdminItemsCount: number;
  includedResultsCount: number;
  includedPointsFromItems: number;
  categories: CategoryPreviewStat[];
  publicItems: PreviewIncludedItemRow[];
};

export const parsePositiveInt = (value: string | number | null | undefined): number | null => {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

export const isPresetItemLimit = (value: string): boolean =>
  (PRESET_ITEM_LIMITS as readonly string[]).includes(value.trim());

export const normalizeCategoryCode = (raw?: string | null): string => {
  const trimmed = String(raw ?? '').trim().toUpperCase();
  if (!trimmed) return '';
  if (trimmed === 'GN' || trimmed === 'GENERAL') return 'GENERAL';
  return trimmed;
};

export const normalizeSavedLeaderboardSettings = (
  saved: Partial<LeaderboardSettings> | null | undefined,
): NormalizedLeaderboardSettingsPayload => {
  const rankingMode = saved?.ranking_mode === 'LIMITED' ? 'LIMITED' : 'ALL';
  const parsedLimit = rankingMode === 'LIMITED' ? parsePositiveInt(saved?.item_limit ?? null) : null;
  const previewVisibility = saved?.preview_visibility === 'public' ? 'public' : 'draft';
  return {
    is_public_visible: saved?.is_public_visible ?? false,
    auto_refresh_enabled: saved?.auto_refresh_enabled ?? false,
    auto_refresh_interval: saved?.auto_refresh_interval ?? 300,
    show_rank_movement: saved?.show_rank_movement ?? true,
    show_timestamps: saved?.show_timestamps ?? true,
    show_grade_summary: saved?.show_grade_summary ?? true,
    is_frozen: saved?.is_frozen ?? false,
    preview_visibility: previewVisibility,
    poster_enabled: saved?.poster_enabled ?? true,
    certificate_enabled: saved?.certificate_enabled ?? false,
    poster_top_count: saved?.poster_top_count || 3,
    show_individual_rankings: saved?.show_individual_rankings ?? true,
    show_competition_points_grades: saved?.show_competition_points_grades ?? true,
    show_competition_grades: saved?.show_competition_grades ?? false,
    show_competition_points: saved?.show_competition_points ?? false,
    show_all_grade_winners: saved?.show_all_grade_winners ?? false,
    show_category_top_scorers: saved?.show_category_top_scorers ?? false,
    show_candidate_points_grades: saved?.show_candidate_points_grades ?? false,
    team_point_status: saved?.team_point_status?.trim() || null,
    public_festival_name: saved?.public_festival_name?.trim() || null,
    ranking_mode: rankingMode,
    item_limit: parsedLimit,
    limit_public_results: saved?.limit_public_results ?? false,
  };
};

export const createDraftFromSettings = (
  saved: Partial<LeaderboardSettings> | null | undefined,
): LeaderboardControlsDraft => {
  const canonical = normalizeSavedLeaderboardSettings(saved);
  const limitString = canonical.item_limit ? String(canonical.item_limit) : '';
  const isCustom =
    canonical.ranking_mode === 'LIMITED' &&
    Boolean(limitString) &&
    !isPresetItemLimit(limitString);

  return {
    isPublicVisible: canonical.is_public_visible,
    autoRefreshEnabled: canonical.auto_refresh_enabled,
    autoRefreshInterval: canonical.auto_refresh_interval,
    showRankMovement: canonical.show_rank_movement,
    showTimestamps: canonical.show_timestamps,
    showGradeSummary: canonical.show_grade_summary,
    isFrozen: canonical.is_frozen,
    previewVisibility: canonical.preview_visibility,
    posterEnabled: canonical.poster_enabled,
    certificateEnabled: canonical.certificate_enabled,
    posterTopCount: canonical.poster_top_count,
    showIndividualRankings: canonical.show_individual_rankings,
    showCompetitionPointsGrades: canonical.show_competition_points_grades,
    showCompetitionGrades: canonical.show_competition_grades,
    showCompetitionPoints: canonical.show_competition_points,
    showAllGradeWinners: canonical.show_all_grade_winners,
    showCategoryTopScorers: canonical.show_category_top_scorers,
    showCandidatePointsGrades: canonical.show_candidate_points_grades,
    teamPointStatus: canonical.team_point_status ?? '',
    publicFestivalName: canonical.public_festival_name ?? '',
    rankingMode: canonical.ranking_mode,
    limitSelectionMode: isCustom ? 'custom' : 'preset',
    itemLimit: limitString,
    limitPublicResults: canonical.limit_public_results,
  };
};

export const buildLeaderboardSettingsPayload = (
  draft: LeaderboardControlsDraft,
): NormalizedLeaderboardSettingsPayload => {
  const rankingMode = draft.rankingMode === 'LIMITED' ? 'LIMITED' : 'ALL';
  return {
    is_public_visible: draft.isPublicVisible,
    auto_refresh_enabled: draft.autoRefreshEnabled,
    auto_refresh_interval: draft.autoRefreshInterval,
    show_rank_movement: draft.showRankMovement,
    show_timestamps: draft.showTimestamps,
    show_grade_summary: draft.showGradeSummary,
    is_frozen: draft.isFrozen,
    preview_visibility: draft.previewVisibility === 'public' ? 'public' : 'draft',
    poster_enabled: draft.posterEnabled,
    certificate_enabled: draft.certificateEnabled,
    poster_top_count: draft.posterTopCount,
    show_individual_rankings: draft.showIndividualRankings,
    show_competition_points_grades: draft.showCompetitionPointsGrades,
    show_competition_grades: draft.showCompetitionGrades,
    show_competition_points: draft.showCompetitionPoints,
    show_all_grade_winners: draft.showAllGradeWinners,
    show_category_top_scorers: draft.showCategoryTopScorers,
    show_candidate_points_grades: draft.showCandidatePointsGrades,
    team_point_status: draft.teamPointStatus.trim() || null,
    public_festival_name: draft.publicFestivalName.trim() || null,
    ranking_mode: rankingMode,
    item_limit: rankingMode === 'LIMITED' ? parsePositiveInt(draft.itemLimit) : null,
    limit_public_results: draft.limitPublicResults,
  };
};

export const applyFinaleRevealPreset = (
  draft: LeaderboardControlsDraft,
  enable: boolean,
): LeaderboardControlsDraft => ({
  ...draft,
  showCompetitionGrades: enable,
  showCompetitionPoints: enable,
  showAllGradeWinners: enable,
  showCandidatePointsGrades: enable,
  showIndividualRankings: enable,
  showCategoryTopScorers: enable,
  showCompetitionPointsGrades: enable,
});

export const validateLeaderboardDraft = (draft: LeaderboardControlsDraft): string | null => {
  if (draft.rankingMode === 'LIMITED' && parsePositiveInt(draft.itemLimit) === null) {
    return 'Enter a whole number greater than 0 for the Unit Ranking item limit before saving.';
  }
  return null;
};

export const getChangedSettingLabels = (
  draft: LeaderboardControlsDraft,
  saved: Partial<LeaderboardSettings> | null | undefined,
): string[] => {
  const next = buildLeaderboardSettingsPayload(draft);
  const base = normalizeSavedLeaderboardSettings(saved);
  const changed: string[] = [];

  if (next.is_public_visible !== base.is_public_visible) changed.push('Public Visibility');
  if (next.show_individual_rankings !== base.show_individual_rankings) changed.push('Public Individual Rankings');
  if (next.public_festival_name !== base.public_festival_name) changed.push('Public Festival Name');

  const invalidLimited = draft.rankingMode === 'LIMITED' && parsePositiveInt(draft.itemLimit) === null;
  if (
    invalidLimited ||
    next.ranking_mode !== base.ranking_mode ||
    next.item_limit !== base.item_limit
  ) {
    changed.push('Unit Ranking Publish Logic');
  }
  if (next.limit_public_results !== base.limit_public_results) {
    changed.push('Apply Limit to Public Results & Posters');
  }
  if (next.team_point_status !== base.team_point_status) changed.push('Official Team Point Status');
  if (next.auto_refresh_enabled !== base.auto_refresh_enabled) changed.push('Auto Refresh');
  if (next.auto_refresh_interval !== base.auto_refresh_interval) changed.push('Refresh Interval');
  if (next.is_frozen !== base.is_frozen) changed.push('Freeze Leaderboard');
  if (next.preview_visibility !== base.preview_visibility) changed.push('Preview Mode');
  if (next.show_timestamps !== base.show_timestamps) changed.push('Show Timestamps');
  if (next.show_grade_summary !== base.show_grade_summary) changed.push('Grade Summary');
  if (next.show_competition_grades !== base.show_competition_grades) {
    changed.push('Competition Grades (1st/2nd/3rd)');
  }
  if (next.show_competition_points !== base.show_competition_points) {
    changed.push('Competition Points (1st/2nd/3rd)');
  }
  if (next.show_all_grade_winners !== base.show_all_grade_winners) {
    changed.push('All Grade Winners (Popup)');
  }
  if (next.show_candidate_points_grades !== base.show_candidate_points_grades) {
    changed.push('Candidate Profile Points & Grades');
  }
  if (next.show_category_top_scorers !== base.show_category_top_scorers) {
    changed.push('Category Toppers (1st/2nd/3rd)');
  }
  if (next.show_competition_points_grades !== base.show_competition_points_grades) {
    changed.push('Legacy Competition Points & Grades');
  }
  if (next.poster_enabled !== base.poster_enabled) changed.push('Poster Generation');
  if (next.poster_top_count !== base.poster_top_count) changed.push('Poster Top Rank Limit');
  if (next.certificate_enabled !== base.certificate_enabled) changed.push('Certificate Generation');
  if (next.show_rank_movement !== base.show_rank_movement) changed.push('Rank Movement');

  return changed;
};

export const buildSavedSettingsFingerprint = (
  festivalId: string | null | undefined,
  saved: Partial<LeaderboardSettings> | null | undefined,
): string => JSON.stringify([festivalId ?? null, normalizeSavedLeaderboardSettings(saved)]);

const compareTimestampAscNullsLast = (a: string | null, b: string | null): number => {
  if (a && b) {
    const ta = Date.parse(a);
    const tb = Date.parse(b);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
    if (a !== b) return a.localeCompare(b);
    return 0;
  }
  if (a && !b) return -1;
  if (!a && b) return 1;
  return 0;
};

const isNewerRow = (candidate: PreviewResultInput, current: PreviewResultInput): boolean => {
  const ca = candidate.published_at ? Date.parse(candidate.published_at) : NaN;
  const cu = current.published_at ? Date.parse(current.published_at) : NaN;
  if (Number.isFinite(ca) && Number.isFinite(cu) && ca !== cu) return ca > cu;
  if (Number.isFinite(ca) && !Number.isFinite(cu)) return true;
  if (!Number.isFinite(ca) && Number.isFinite(cu)) return false;
  return String(candidate.result_id ?? '') > String(current.result_id ?? '');
};

export const computeDraftPreviewAnalytics = ({
  results,
  items,
  categories,
  rankingMode,
  itemLimit,
  generalCategoryEnabled = true,
}: {
  results: PreviewResultInput[];
  items: PreviewItemInput[];
  categories: PreviewCategoryInput[];
  rankingMode: 'ALL' | 'LIMITED';
  itemLimit: number | null;
  generalCategoryEnabled?: boolean;
}): DraftPreviewAnalytics => {
  const itemMap = new Map<string, PreviewItemInput>();
  items.forEach((item) => {
    if (item?.id) itemMap.set(item.id, item);
  });

  const getItemCategories = (itemId: string): string[] => {
    const rawCodes = itemMap.get(itemId)?.category_codes;
    const normalized = Array.from(
      new Set(
        (Array.isArray(rawCodes) ? rawCodes : [])
          .map((code) => normalizeCategoryCode(code))
          .filter(Boolean),
      ),
    );
    return normalized.length > 0 ? normalized : ['UNASSIGNED'];
  };

  // Track core-published items vs publicly-visible items
  const corePublishedItemIds = new Set<string>();
  const publicRawByItem = new Map<string, PreviewResultInput[]>();

  results.forEach((row) => {
    const itemId = row?.item_id;
    if (!itemId || row.published !== true) return;
    const status = String(row.result_status || 'published').toLowerCase();
    if (status === 'published' || status === 'ready') {
      corePublishedItemIds.add(itemId);
    }
    if (row.public_visible === true && status === 'published') {
      const list = publicRawByItem.get(itemId);
      if (list) list.push(row);
      else publicRawByItem.set(itemId, [row]);
    }
  });

  // Build deduplicated public item summaries sorted identically to SQL:
  // ORDER BY MIN(published_at) ASC NULLS LAST, item_id ASC
  const rawPublicSummaries: Omit<PreviewIncludedItemRow, 'publishOrder' | 'includedInDraft'>[] = [];

  publicRawByItem.forEach((rows, itemId) => {
    let firstPublishedAt: string | null = null;
    let latestPublishedAt: string | null = null;
    const deduped = new Map<string, PreviewResultInput>();

    rows.forEach((row) => {
      if (row.published_at) {
        if (!firstPublishedAt || compareTimestampAscNullsLast(row.published_at, firstPublishedAt) < 0) {
          firstPublishedAt = row.published_at;
        }
        if (!latestPublishedAt || compareTimestampAscNullsLast(latestPublishedAt, row.published_at) < 0) {
          latestPublishedAt = row.published_at;
        }
      }
      const dedupeKey = `${row.registration_id || row.result_id}::${itemId}`;
      const existing = deduped.get(dedupeKey);
      if (!existing || isNewerRow(row, existing)) {
        deduped.set(dedupeKey, row);
      }
    });

    let totalPoints = 0;
    let firstPlaceCount = 0;
    deduped.forEach((row) => {
      totalPoints += Number(row.points_awarded ?? 0);
      if (Number(row.rank) === 1) firstPlaceCount += 1;
    });

    const itemMeta = itemMap.get(itemId);
    const firstRow = rows[0];
    rawPublicSummaries.push({
      itemId,
      itemCode: String(itemMeta?.item_code ?? '').trim(),
      itemName: String(itemMeta?.item_name_en || firstRow?.item_name || '').trim() || 'Competition Item',
      itemNameMl: String(itemMeta?.item_name_ml || firstRow?.item_name_ml || '').trim(),
      isGroup:
        itemMeta?.participation_type != null
          ? itemMeta.participation_type === 'group'
          : Boolean(firstRow?.is_group),
      categoryCodes: getItemCategories(itemId),
      resultCount: deduped.size,
      totalPoints,
      firstPlaceCount,
      firstPublishedAt,
      latestPublishedAt,
    });
  });

  rawPublicSummaries.sort((a, b) => {
    const byTime = compareTimestampAscNullsLast(a.firstPublishedAt, b.firstPublishedAt);
    if (byTime !== 0) return byTime;
    return a.itemId.localeCompare(b.itemId);
  });

  const publicItems: PreviewIncludedItemRow[] = rawPublicSummaries.map((item, idx) => {
    const publishOrder = idx + 1;
    const includedInDraft =
      rankingMode === 'LIMITED'
        ? itemLimit !== null && itemLimit > 0 && publishOrder <= itemLimit
        : true;
    return {
      ...item,
      publishOrder,
      includedInDraft,
    };
  });

  // Build ordered category map
  const categoryMap = new Map<string, CategoryPreviewStat>();
  const ensureCategory = (code: string, name?: string, sortOrder?: number): CategoryPreviewStat => {
    const normalized = normalizeCategoryCode(code) || 'UNASSIGNED';
    const existing = categoryMap.get(normalized);
    if (existing) return existing;
    const defaultName =
      normalized === 'GENERAL'
        ? 'General'
        : normalized === 'UNASSIGNED'
          ? 'Unassigned'
          : name?.trim() || normalized;
    const created: CategoryPreviewStat = {
      code: normalized,
      name: defaultName,
      sortOrder: sortOrder ?? 999,
      totalFestivalItems: 0,
      corePublishedItems: 0,
      publicVisibleItems: 0,
      includedItems: 0,
      heldBackItems: 0,
      pendingAdminItems: 0,
      includedResultsCount: 0,
      includedPoints: 0,
      includedOrders: [],
    };
    categoryMap.set(normalized, created);
    return created;
  };

  [...categories]
    .filter((cat) => cat && cat.is_active !== false && String(cat.code ?? '').trim())
    .sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999) || a.name.localeCompare(b.name))
    .forEach((cat, index) => {
      ensureCategory(cat.code, cat.name, cat.sort_order ?? index + 1);
    });

  if (generalCategoryEnabled && !categoryMap.has('GENERAL')) {
    ensureCategory('GENERAL', 'General', 900);
  }

  // Count total configured items per category
  items.forEach((item) => {
    if (!item?.id) return;
    const codes = getItemCategories(item.id);
    codes.forEach((code) => {
      if (code === 'UNASSIGNED' && codes.length > 0 && !corePublishedItemIds.has(item.id) && !publicRawByItem.has(item.id)) {
        // Avoid cluttering with Unassigned if only unconfigured placeholder items lack categories
        return;
      }
      const stat = ensureCategory(code);
      stat.totalFestivalItems += 1;
    });
  });

  // Count core-published items per category
  corePublishedItemIds.forEach((itemId) => {
    getItemCategories(itemId).forEach((code) => {
      const stat = ensureCategory(code);
      stat.corePublishedItems += 1;
    });
  });

  // Count public & draft-included items per category
  let includedItemsCount = 0;
  let includedResultsCount = 0;
  let includedPointsFromItems = 0;

  publicItems.forEach((pubItem) => {
    if (pubItem.includedInDraft) {
      includedItemsCount += 1;
      includedResultsCount += pubItem.resultCount;
      includedPointsFromItems += pubItem.totalPoints;
    }
    pubItem.categoryCodes.forEach((code) => {
      const stat = ensureCategory(code);
      stat.publicVisibleItems += 1;
      if (pubItem.includedInDraft) {
        stat.includedItems += 1;
        stat.includedResultsCount += pubItem.resultCount;
        stat.includedPoints += pubItem.totalPoints;
        stat.includedOrders.push(pubItem.publishOrder);
      } else {
        stat.heldBackItems += 1;
      }
    });
  });

  const orderedCategories = Array.from(categoryMap.values())
    .map((stat) => ({
      ...stat,
      totalFestivalItems: Math.max(stat.totalFestivalItems, stat.corePublishedItems, stat.publicVisibleItems),
      pendingAdminItems: Math.max(0, stat.corePublishedItems - stat.publicVisibleItems),
    }))
    .filter((stat) => stat.code !== 'UNASSIGNED' || stat.publicVisibleItems > 0 || stat.corePublishedItems > 0)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  const totalPublicVisibleItems = publicItems.length;
  const totalCorePublishedItems = corePublishedItemIds.size;

  return {
    totalFestivalItems: items.length,
    totalCorePublishedItems,
    totalPublicVisibleItems,
    includedItemsCount,
    heldBackItemsCount: Math.max(0, totalPublicVisibleItems - includedItemsCount),
    pendingAdminItemsCount: Math.max(0, totalCorePublishedItems - totalPublicVisibleItems),
    includedResultsCount,
    includedPointsFromItems,
    categories: orderedCategories,
    publicItems,
  };
};
