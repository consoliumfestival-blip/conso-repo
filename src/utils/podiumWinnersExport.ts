export type PodiumOrder = 'team' | 'chest';

export type PodiumParticipant = {
  id: string;
  name: string;
  chest_number?: string | null;
  category_code?: string | null;
  organisation_id?: string | null;
  organisation_name?: string | null;
};

export type PodiumItem = {
  id: string;
  item_code?: string | null;
  item_name_en?: string | null;
  item_name_ml?: string | null;
  category_codes?: string[] | null;
  participation_type?: string | null;
};

export type PodiumAssignment = {
  registration_id?: string | null;
  participant_id: string;
  item_id: string;
  entry_kind?: string | null;
  entry_chest_number?: string | null;
  is_group?: boolean;
  registration_status?: string | null;
  organisation_id?: string | null;
  organisation_name?: string | null;
};

export type PodiumResult = {
  registration_id: string;
  item_id: string;
  points_awarded: number | null;
  rank: number | string | null;
  grade: string | null;
};

export type PodiumWinnerRow = {
  registrationId: string;
  itemId: string;
  teamKey: string;
  teamName: string;
  chestNumber: string;
  winnerDisplay: string;
  programLabel: string;
  categoryLabel: string;
  rankNum: 1 | 2 | 3;
  placeLabel: '1st' | '2nd' | '3rd';
  grade: string;
  points: string;
  isGroup: boolean;
};

const safeText = (value?: string | number | null) => String(value ?? '').trim();

const isActiveAssignment = (row: PodiumAssignment) =>
  !['rejected', 'cancelled', 'canceled'].includes(safeText(row.registration_status).toLowerCase());

/** Parse a stored rank into podium place 1, 2, or 3; returns null for non-podium ranks. */
export function parsePodiumRank(rank: number | string | null | undefined): 1 | 2 | 3 | null {
  if (rank === null || rank === undefined) return null;
  if (typeof rank === 'number') {
    return rank === 1 || rank === 2 || rank === 3 ? rank : null;
  }
  const normalized = safeText(rank).toLowerCase().replace(/(st|nd|rd)$/i, '');
  if (normalized === '1') return 1;
  if (normalized === '2') return 2;
  if (normalized === '3') return 3;
  return null;
}

export function formatPlaceLabel(rank: 1 | 2 | 3): '1st' | '2nd' | '3rd' {
  if (rank === 1) return '1st';
  if (rank === 2) return '2nd';
  return '3rd';
}

function compareChestNumbers(a: string, b: string): number {
  const aEmpty = !a || a === '—';
  const bEmpty = !b || b === '—';
  if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Build and sort 1st, 2nd, and 3rd place winner rows, aggregating group item
 * members into a single winner row per registration.
 */
export function buildPodiumWinnerRows(args: {
  selectedItemIds: string[];
  participants: PodiumParticipant[];
  items: PodiumItem[];
  assignments: PodiumAssignment[];
  results: PodiumResult[];
  orderBy: PodiumOrder;
  teamNameFallback?: string;
}): PodiumWinnerRow[] {
  const selectedItems = new Set(args.selectedItemIds);
  const people = new Map(args.participants.map((person) => [person.id, person]));
  const items = new Map(args.items.map((item) => [item.id, item]));
  const results = new Map(args.results.map((result) => [`${result.registration_id}:${result.item_id}`, result]));

  type EntryBucket = {
    registrationId: string;
    item: PodiumItem;
    teamKey: string;
    teamName: string;
    isGroup: boolean;
    entryChestNumber: string;
    members: PodiumParticipant[];
    result: PodiumResult;
    rankNum: 1 | 2 | 3;
  };

  const buckets = new Map<string, EntryBucket>();

  for (const assignment of args.assignments) {
    if (!isActiveAssignment(assignment) || !assignment.registration_id) continue;
    if (!selectedItems.has(assignment.item_id)) continue;

    const item = items.get(assignment.item_id);
    const participant = people.get(assignment.participant_id);
    if (!item || !participant) continue;

    const resultKey = `${assignment.registration_id}:${assignment.item_id}`;
    const result = results.get(resultKey);
    const rankNum = parsePodiumRank(result?.rank);
    if (!result || rankNum === null) continue;

    const existing = buckets.get(resultKey);
    if (existing) {
      if (!existing.members.some((member) => member.id === participant.id)) {
        existing.members.push(participant);
      }
      if (!existing.entryChestNumber && safeText(assignment.entry_chest_number)) {
        existing.entryChestNumber = safeText(assignment.entry_chest_number);
      }
      continue;
    }

    const teamName =
      safeText(assignment.organisation_name)
      || safeText(participant.organisation_name)
      || safeText(args.teamNameFallback)
      || 'Unassigned team';
    const teamKey = safeText(assignment.organisation_id) || safeText(participant.organisation_id) || teamName;
    const isGroup =
      assignment.is_group === true
      || assignment.entry_kind === 'general_team'
      || ['group', 'general', 'general_team'].includes(safeText(item.participation_type).toLowerCase());

    buckets.set(resultKey, {
      registrationId: assignment.registration_id,
      item,
      teamKey,
      teamName,
      isGroup,
      entryChestNumber: safeText(assignment.entry_chest_number),
      members: [participant],
      result,
      rankNum,
    });
  }

  const rows: PodiumWinnerRow[] = [];
  for (const bucket of buckets.values()) {
    const sortedMembers = [...bucket.members].sort(
      (a, b) => compareChestNumbers(safeText(a.chest_number), safeText(b.chest_number))
        || safeText(a.name).localeCompare(safeText(b.name)),
    );

    const primaryChest = bucket.isGroup
      ? bucket.entryChestNumber || safeText(sortedMembers[0]?.chest_number) || '—'
      : safeText(sortedMembers[0]?.chest_number) || '—';

    const winnerDisplay = bucket.isGroup
      ? `Group (${bucket.teamName}): ${sortedMembers
          .map((member) => {
            const chest = safeText(member.chest_number);
            const name = safeText(member.name) || 'Unnamed participant';
            return chest ? `${name} (${chest})` : name;
          })
          .join(', ')}`
      : safeText(sortedMembers[0]?.name) || 'Unnamed participant';

    const itemName = safeText(bucket.item.item_name_en) || safeText(bucket.item.item_name_ml) || 'Unnamed program';
    const itemCode = safeText(bucket.item.item_code);
    const programLabel = itemCode ? `${itemCode} · ${itemName}` : itemName;

    const categoryLabel = bucket.isGroup
      ? safeText(bucket.item.category_codes?.join(', ')) || safeText(sortedMembers[0]?.category_code) || '—'
      : safeText(sortedMembers[0]?.category_code) || safeText(bucket.item.category_codes?.join(', ')) || '—';

    rows.push({
      registrationId: bucket.registrationId,
      itemId: bucket.item.id,
      teamKey: bucket.teamKey,
      teamName: bucket.teamName,
      chestNumber: primaryChest,
      winnerDisplay,
      programLabel,
      categoryLabel,
      rankNum: bucket.rankNum,
      placeLabel: formatPlaceLabel(bucket.rankNum),
      grade: safeText(bucket.result.grade) || '—',
      points: typeof bucket.result.points_awarded === 'number' ? String(bucket.result.points_awarded) : '—',
      isGroup: bucket.isGroup,
    });
  }

  return rows.sort((a, b) => {
    if (args.orderBy === 'team') {
      return (
        a.teamName.localeCompare(b.teamName, undefined, { sensitivity: 'base' })
        || a.teamKey.localeCompare(b.teamKey)
        || compareChestNumbers(a.chestNumber, b.chestNumber)
        || a.programLabel.localeCompare(b.programLabel, undefined, { numeric: true })
        || a.rankNum - b.rankNum
      );
    }
    return (
      compareChestNumbers(a.chestNumber, b.chestNumber)
      || a.programLabel.localeCompare(b.programLabel, undefined, { numeric: true })
      || a.rankNum - b.rankNum
      || a.teamName.localeCompare(b.teamName, undefined, { sensitivity: 'base' })
    );
  });
}
