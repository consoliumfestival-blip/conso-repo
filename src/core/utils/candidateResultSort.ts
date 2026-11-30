export type CandidatePublishedResultSortable = {
  rank?: number | null;
  grade?: string | null;
  points_awarded?: number | null;
  published_at?: string | null;
};

const GRADE_PRIORITY: Record<string, number> = {
  'A+': 1,
  A: 2,
  'A-': 3,
  'B+': 4,
  B: 5,
  'B-': 6,
  'C+': 7,
  C: 8,
  'C-': 9,
  D: 10,
};

function normalizeGrade(grade?: string | null): string {
  return String(grade ?? '').trim().toUpperCase();
}

function getGradePriority(normalizedGrade: string): number {
  if (!normalizedGrade) return Number.POSITIVE_INFINITY;
  return GRADE_PRIORITY[normalizedGrade] ?? 100;
}

function hasPositiveRank(rank?: number | null): rank is number {
  return typeof rank === 'number' && Number.isFinite(rank) && rank > 0;
}

function parsePublishedTimestamp(value?: string | null): number {
  if (!value) return Number.NEGATIVE_INFINITY;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
}

function getResultTier(item: CandidatePublishedResultSortable): number {
  if (hasPositiveRank(item.rank)) return 0;
  if (normalizeGrade(item.grade).length > 0) return 1;
  return 2;
}

export function sortCandidatePublishedResults<T extends CandidatePublishedResultSortable>(
  results: readonly T[] | null | undefined,
): T[] {
  if (!results || results.length === 0) return [];

  return results
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const tierA = getResultTier(a.item);
      const tierB = getResultTier(b.item);
      if (tierA !== tierB) return tierA - tierB;

      if (tierA === 0) {
        const rankDiff = (a.item.rank as number) - (b.item.rank as number);
        if (rankDiff !== 0) return rankDiff;
      }

      const gradeA = normalizeGrade(a.item.grade);
      const gradeB = normalizeGrade(b.item.grade);
      const gradePriorityDiff = getGradePriority(gradeA) - getGradePriority(gradeB);
      if (gradePriorityDiff !== 0) return gradePriorityDiff;

      if (gradeA !== gradeB) {
        const gradeLex = gradeA.localeCompare(gradeB);
        if (gradeLex !== 0) return gradeLex;
      }

      const pointsA = Number(a.item.points_awarded ?? Number.NEGATIVE_INFINITY);
      const pointsB = Number(b.item.points_awarded ?? Number.NEGATIVE_INFINITY);
      if (Number.isFinite(pointsA) || Number.isFinite(pointsB)) {
        const safeA = Number.isFinite(pointsA) ? pointsA : Number.NEGATIVE_INFINITY;
        const safeB = Number.isFinite(pointsB) ? pointsB : Number.NEGATIVE_INFINITY;
        if (safeA !== safeB) return safeB - safeA;
      }

      const timeA = parsePublishedTimestamp(a.item.published_at);
      const timeB = parsePublishedTimestamp(b.item.published_at);
      if (timeA !== timeB) return timeB - timeA;

      return a.index - b.index;
    })
    .map((entry) => entry.item);
}
