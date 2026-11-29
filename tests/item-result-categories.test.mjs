import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildItemResultCategorySelectOptions,
  formatFallbackCategoryLabel,
  resolveItemCategoryLabels,
} from '../src/core/utils/itemResultCategories.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relPath) => fs.readFileSync(path.join(root, relPath), 'utf8');

test('resolveItemCategoryLabels prefers festival category names including archived categories', () => {
  const festivalCategories = [
    { code: 'senior', name: 'Senior', is_active: true },
    { code: 'off_campus', name: 'Off Campus', is_active: true },
    { code: 'legacy_wing', name: 'Legacy Wing', is_active: false },
  ];

  assert.deepEqual(
    resolveItemCategoryLabels(['OFF_CAMPUS', 'senior', 'off_campus', 'legacy_wing'], festivalCategories),
    ['Off Campus', 'Senior', 'Legacy Wing'],
  );
});

test('resolveItemCategoryLabels falls back to standard and formatted category labels', () => {
  assert.deepEqual(
    resolveItemCategoryLabels(['LP', 'sub_junior', 'custom_zone', 'CA', ''], []),
    ['Lower Primary', 'Sub Junior', 'Custom Zone', 'Campus'],
  );
  assert.equal(formatFallbackCategoryLabel('HSS'), 'Higher Secondary');
  assert.equal(formatFallbackCategoryLabel('cat_a'), 'Cat A');
  assert.equal(formatFallbackCategoryLabel('A1'), 'A1');
});

test('buildItemResultCategorySelectOptions lists only active categories with readable labels', () => {
  const options = buildItemResultCategorySelectOptions([
    { code: 'junior', name: 'Junior', is_active: true },
    { code: 'archived_cat', name: 'Archived', is_active: false },
    { code: 'off_campus', name: 'Off Campus', is_active: true },
    { code: 'OFF_CAMPUS', name: 'Duplicate', is_active: true },
  ]);

  assert.deepEqual(options, [
    { value: 'all', label: 'All Categories' },
    { value: 'junior', label: 'Junior' },
    { value: 'off_campus', label: 'Off Campus' },
  ]);
});

test('admin Item Results renders category badges in table view, cards view, and preview modal', () => {
  const source = read('src/app/(admin)/settings/leaderboard/item-results.tsx');
  assert.match(source, /useSelectableItems\(festivalId\)/);
  assert.match(source, /useFestivalCategories\(festivalId,\s*false\)/);
  assert.equal((source.match(/style=\{styles\.categoryBadge\}/g) ?? []).length, 3);
  assert.equal((source.match(/style=\{styles\.categoryBadgeText\}/g) ?? []).length, 3);
});

test('public results page formats category labels for chips, cards, and popups', () => {
  const source = read('public/festival-pages.js');
  assert.match(source, /function formatCategoryLabel\(code\)/);
  assert.match(source, /function formatCategoryList\(codes\)/);
  assert.match(source, /formatCategoryLabel\(c\) \|\| c/);
  assert.match(source, /formatCategoryList\(first\.item_category_codes\)/);
});
