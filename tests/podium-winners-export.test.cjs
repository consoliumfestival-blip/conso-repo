const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildPodiumWinnerRows, parsePodiumRank } = require('../src/utils/podiumWinnersExport.ts');

test('parsePodiumRank accepts numeric and ordinal 1st/2nd/3rd ranks and rejects others', () => {
  assert.equal(parsePodiumRank(1), 1);
  assert.equal(parsePodiumRank(2), 2);
  assert.equal(parsePodiumRank(3), 3);
  assert.equal(parsePodiumRank('1st'), 1);
  assert.equal(parsePodiumRank('2ND'), 2);
  assert.equal(parsePodiumRank('3rd'), 3);
  assert.equal(parsePodiumRank(4), null);
  assert.equal(parsePodiumRank('4'), null);
  assert.equal(parsePodiumRank(null), null);
});

const sampleItems = [
  { id: 'item-solo', item_code: '101', item_name_en: 'Elocution', category_codes: ['SR'], participation_type: 'individual' },
  { id: 'item-group', item_code: '201', item_name_en: 'Oppana', category_codes: ['SR'], participation_type: 'group' },
];

const sampleParticipants = [
  { id: 'p1', name: 'Amina', chest_number: '205', category_code: 'SR', organisation_id: 'team-b', organisation_name: 'Beta' },
  { id: 'p2', name: 'Bilal', chest_number: '12', category_code: 'SR', organisation_id: 'team-a', organisation_name: 'Alpha' },
  { id: 'p3', name: 'Zaid', chest_number: '104', category_code: 'SR', organisation_id: 'team-a', organisation_name: 'Alpha' },
  { id: 'p4', name: 'Noor', chest_number: '102', category_code: 'SR', organisation_id: 'team-a', organisation_name: 'Alpha' },
  { id: 'p5', name: 'Fathima', chest_number: '301', category_code: 'SR', organisation_id: 'team-b', organisation_name: 'Beta' },
];

const sampleAssignments = [
  { registration_id: 'reg-1', participant_id: 'p1', item_id: 'item-solo', is_group: false, registration_status: 'approved', organisation_id: 'team-b', organisation_name: 'Beta' },
  { registration_id: 'reg-2', participant_id: 'p2', item_id: 'item-solo', is_group: false, registration_status: 'approved', organisation_id: 'team-a', organisation_name: 'Alpha' },
  { registration_id: 'reg-3', participant_id: 'p3', item_id: 'item-group', is_group: true, entry_chest_number: '150', registration_status: 'approved', organisation_id: 'team-a', organisation_name: 'Alpha' },
  { registration_id: 'reg-3', participant_id: 'p4', item_id: 'item-group', is_group: true, entry_chest_number: '150', registration_status: 'approved', organisation_id: 'team-a', organisation_name: 'Alpha' },
  { registration_id: 'reg-4', participant_id: 'p5', item_id: 'item-solo', is_group: false, registration_status: 'approved', organisation_id: 'team-b', organisation_name: 'Beta' },
];

const sampleResults = [
  { registration_id: 'reg-1', item_id: 'item-solo', rank: 1, grade: 'A', points_awarded: 10 },
  { registration_id: 'reg-2', item_id: 'item-solo', rank: 2, grade: 'A', points_awarded: 8 },
  { registration_id: 'reg-3', item_id: 'item-group', rank: '3rd', grade: 'B', points_awarded: 12 },
  { registration_id: 'reg-4', item_id: 'item-solo', rank: 4, grade: 'B', points_awarded: 3 },
];

test('buildPodiumWinnerRows keeps only 1st/2nd/3rd, aggregates group members, and sorts team-wise by chest number', () => {
  const rows = buildPodiumWinnerRows({
    selectedItemIds: ['item-solo', 'item-group'],
    participants: sampleParticipants,
    items: sampleItems,
    assignments: sampleAssignments,
    results: sampleResults,
    orderBy: 'team',
  });

  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((r) => [r.teamName, r.chestNumber, r.placeLabel, r.isGroup]),
    [
      ['Alpha', '12', '2nd', false],
      ['Alpha', '150', '3rd', true],
      ['Beta', '205', '1st', false],
    ],
  );
  assert.equal(rows[1].winnerDisplay, 'Group (Alpha): Noor (102), Zaid (104)');
});

test('buildPodiumWinnerRows sorts numerically by chest number across all teams when orderBy is chest', () => {
  const rows = buildPodiumWinnerRows({
    selectedItemIds: ['item-solo', 'item-group'],
    participants: sampleParticipants,
    items: sampleItems,
    assignments: sampleAssignments,
    results: sampleResults,
    orderBy: 'chest',
  });

  assert.deepEqual(
    rows.map((r) => [r.chestNumber, r.teamName, r.placeLabel]),
    [
      ['12', 'Alpha', '2nd'],
      ['150', 'Alpha', '3rd'],
      ['205', 'Beta', '1st'],
    ],
  );
});
