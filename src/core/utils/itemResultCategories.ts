export interface FestivalCategoryOptionSource {
  code: string;
  name?: string | null;
  is_active?: boolean | null;
}

export interface CategorySelectOption {
  value: string;
  label: string;
}

const KNOWN_CATEGORY_LABELS: Record<string, string> = {
  SBJ: 'Sub Junior',
  SUB_JUNIOR: 'Sub Junior',
  LP: 'Lower Primary',
  UP: 'Upper Primary',
  HS: 'High School',
  HSS: 'Higher Secondary',
  JR: 'Junior',
  JNR: 'Junior',
  JUNIOR: 'Junior',
  SR: 'Senior',
  SNR: 'Senior',
  SENIOR: 'Senior',
  GN: 'General',
  GENERAL: 'General',
  CA: 'Campus',
  CAMPUS: 'Campus',
  CG: 'Campus Girls',
  CGP: 'Campus Girls Parallel',
};

export function formatFallbackCategoryLabel(code: string): string {
  const trimmed = String(code ?? '').trim();
  if (!trimmed) return '';

  const normalizedUpper = trimmed.toUpperCase().replace(/[\s-]+/g, '_');
  if (KNOWN_CATEGORY_LABELS[normalizedUpper]) {
    return KNOWN_CATEGORY_LABELS[normalizedUpper];
  }

  if (/^[A-Z0-9]{1,4}$/.test(trimmed)) {
    return trimmed;
  }

  return trimmed
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function resolveItemCategoryLabels(
  categoryCodes: readonly string[] | null | undefined,
  festivalCategories: readonly FestivalCategoryOptionSource[] = [],
): string[] {
  if (!Array.isArray(categoryCodes) || categoryCodes.length === 0) return [];

  const categoryNameByCode = new Map<string, string>();
  for (const category of festivalCategories) {
    const codeKey = String(category?.code ?? '').trim().toLowerCase();
    const name = String(category?.name ?? '').trim();
    if (codeKey && name && !categoryNameByCode.has(codeKey)) {
      categoryNameByCode.set(codeKey, name);
    }
  }

  const seen = new Set<string>();
  const labels: string[] = [];

  for (const rawCode of categoryCodes) {
    const trimmed = String(rawCode ?? '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const resolved = categoryNameByCode.get(key) ?? formatFallbackCategoryLabel(trimmed);
    if (resolved) labels.push(resolved);
  }

  return labels;
}

export function buildItemResultCategorySelectOptions(
  festivalCategories: readonly FestivalCategoryOptionSource[] = [],
): CategorySelectOption[] {
  const seen = new Set<string>();
  const options: CategorySelectOption[] = [{ value: 'all', label: 'All Categories' }];

  for (const category of festivalCategories) {
    if (category?.is_active === false) continue;
    const code = String(category?.code ?? '').trim();
    if (!code) continue;
    const value = code.toLowerCase();
    if (seen.has(value)) continue;
    seen.add(value);

    const name = String(category?.name ?? '').trim();
    options.push({
      value,
      label: name || formatFallbackCategoryLabel(code),
    });
  }

  return options;
}
