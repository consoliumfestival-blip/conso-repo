import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { supabase } from '@/core/config/supabase';
import { applyMonochromePdfTheme } from '@/utils/pdfTheme';
import { buildPodiumWinnerRows, type PodiumOrder } from '@/utils/podiumWinnersExport';

export type ExportParticipant = {
  id: string;
  name: string;
  chest_number?: string | null;
  category_code?: string | null;
  gender?: string | null;
  age?: string | number | null;
  status?: string | null;
  created_at?: string | null;
  registered_by?: string | null;
  organisation_id?: string | null;
  organisation_name?: string | null;
};

export type ExportItem = {
  id: string;
  item_code?: string | null;
  item_name_en?: string | null;
  item_name_ml?: string | null;
  category_codes?: string[] | null;
  item_type?: 'stage' | 'offstage' | string | null;
  participation_type?: string | null;
};

export type ExportAssignment = {
  registration_id?: string | null;
  participant_id: string;
  item_id: string;
  entry_kind?: string | null;
  entry_chest_number?: string | null;
  is_group?: boolean;
  registration_status?: string | null;
  is_verified?: boolean | null;
  organisation_id?: string | null;
  organisation_name?: string | null;
};

export type ExportSort = 'team' | 'chest';

export type TeamLeaderParticipantExportRow = {
  participant_id: string;
  participant_name: string;
  gender: string | null;
  category_code: string | null;
  chest_number: string | null;
  participant_status: string | null;
  organisation_id: string;
  team_name: string;
  item_id: string | null;
  item_code: string | null;
  item_name_en: string | null;
  item_name_ml: string | null;
  item_category_codes: string[] | null;
  participation_type: string | null;
  entry_kind: string | null;
  registration_id: string | null;
  registration_status: string | null;
  is_verified: boolean | null;
};

/** Group entries have no participant_id on the registration; resolve members in one query. */
export async function loadAdminGroupMembers(registrations: { id: string; participant_id?: string | null }[]) {
  const registrationIds = registrations.filter((row) => !row.participant_id).map((row) => row.id);
  if (!registrationIds.length) return [] as { registration_id: string; participant_id: string }[];
  const { data, error } = await supabase
    .from('group_members')
    .select('registration_id, participant_id')
    .in('registration_id', registrationIds);
  if (error) throw error;
  return (data ?? []) as { registration_id: string; participant_id: string }[];
}

type AdminScheduleAttendanceRegistration = {
  id: string;
  item_id: string;
  participant_id: string | null;
  organisation_id: string | null;
  festival_id: string;
  entry_kind: string | null;
  status: string | null;
  is_verified: boolean | null;
  checkin_cancelled: boolean | null;
};

/** Load only the assignment roster needed for completed schedule attendance exports. */
export async function loadAdminScheduleAttendanceData(festivalId: string, itemIds: string[]) {
  const scopedItemIds = Array.from(new Set(itemIds.filter(Boolean)));
  if (!festivalId || !scopedItemIds.length) {
    return { registrations: [] as AdminScheduleAttendanceRegistration[], groupMembers: [], participants: [] as ExportParticipant[], organisations: [] as { id: string; name: string | null }[] };
  }

  const registrations: AdminScheduleAttendanceRegistration[] = [];
  for (let itemOffset = 0; itemOffset < scopedItemIds.length; itemOffset += 50) {
    const itemBatch = scopedItemIds.slice(itemOffset, itemOffset + 50);
    let lastId: string | null = null;
    while (true) {
      let query = supabase
        .from('registrations')
        .select('id, item_id, participant_id, organisation_id, festival_id, entry_kind, status, is_verified, checkin_cancelled')
        .eq('festival_id', festivalId)
        .in('item_id', itemBatch)
        .order('id', { ascending: true })
        .limit(500);
      if (lastId) query = query.gt('id', lastId);
      const { data, error } = await query;
      if (error) throw error;
      if (!data?.length) break;
      registrations.push(...(data as AdminScheduleAttendanceRegistration[]));
      const nextId = data[data.length - 1].id;
      if (!nextId || nextId === lastId) throw new Error('Attendance export registration pagination did not advance.');
      lastId = nextId;
      if (data.length < 500) break;
    }
  }

  const groupMembers: { registration_id: string; participant_id: string }[] = [];
  const groupRegistrationIds = registrations
    .filter((row) => row.status !== 'rejected' && row.entry_kind === 'general_team')
    .map((row) => row.id);
  for (let offset = 0; offset < groupRegistrationIds.length; offset += 100) {
    const registrationBatch = groupRegistrationIds.slice(offset, offset + 100);
    let lastMemberId: string | null = null;
    while (true) {
      let query = supabase
        .from('group_members')
        .select('id, registration_id, participant_id')
        .in('registration_id', registrationBatch)
        .order('id', { ascending: true })
        .limit(500);
      if (lastMemberId) query = query.gt('id', lastMemberId);
      const { data, error } = await query;
      if (error) throw error;
      if (!data?.length) break;
      groupMembers.push(...data.map(({ registration_id, participant_id }) => ({ registration_id, participant_id })));
      const nextId = data[data.length - 1].id;
      if (!nextId || nextId === lastMemberId) throw new Error('Attendance export group roster pagination did not advance.');
      lastMemberId = nextId;
      if (data.length < 500) break;
    }
  }

  const participantIds = Array.from(new Set([
    ...registrations.filter((row) => row.status !== 'rejected').map((row) => row.participant_id).filter(Boolean),
    ...groupMembers.map((row) => row.participant_id),
  ])) as string[];
  const participants: ExportParticipant[] = [];
  for (let offset = 0; offset < participantIds.length; offset += 100) {
    const { data, error } = await supabase
      .from('participants')
      .select('id, name, chest_number, category_code, gender, status, organisation_id, organisations(id, name)')
      .in('id', participantIds.slice(offset, offset + 100));
    if (error) throw error;
    participants.push(...((data ?? []).map((row: any) => ({
      ...row,
      organisation_name: row.organisations?.name ?? null,
    })) as ExportParticipant[]));
  }

  const foundParticipantIds = new Set(participants.map((row) => row.id));
  const missingParticipantIds = participantIds.filter((id) => !foundParticipantIds.has(id));
  if (missingParticipantIds.length) {
    throw new Error('Some assigned participants could not be loaded. The attendance PDF was not generated to avoid an incomplete roster.');
  }

  const groupMemberCounts = new Map<string, number>();
  groupMembers.forEach(({ registration_id }) => groupMemberCounts.set(registration_id, (groupMemberCounts.get(registration_id) || 0) + 1));
  if (registrations.some((row) => row.status !== 'rejected' && row.entry_kind === 'general_team'
    && !groupMemberCounts.get(row.id))) {
    throw new Error('A group entry has no member roster. Fix the group roster before generating an attendance PDF.');
  }

  const organisationIds = Array.from(new Set([
    ...registrations.filter((row) => row.status !== 'rejected').map((row) => row.organisation_id),
    ...participants.map((row) => row.organisation_id),
  ].filter(Boolean))) as string[];
  const organisations: { id: string; name: string | null }[] = [];
  for (let offset = 0; offset < organisationIds.length; offset += 100) {
    const { data, error } = await supabase
      .from('organisations')
      .select('id, name')
      .in('id', organisationIds.slice(offset, offset + 100));
    if (error) throw error;
    organisations.push(...((data ?? []) as { id: string; name: string | null }[]));
  }
  const foundOrganisationIds = new Set(organisations.filter((row) => row.name?.trim()).map((row) => row.id));
  if (organisationIds.some((id) => !foundOrganisationIds.has(id))) {
    throw new Error('Some assigned team names could not be loaded. The attendance PDF was not generated to avoid an unclear team roster.');
  }

  return { registrations, groupMembers, participants, organisations };
}

const INK: [number, number, number] = [0, 0, 0];
const GRID: [number, number, number] = [0, 0, 0];
const MUTED: [number, number, number] = [0, 0, 0];
const PAGE_WIDTH = 210;
const PAGE_HEIGHT_F4 = 330;
const PRINT_MARGIN = 10;

const safeText = (value?: string | number | null) => String(value ?? '').trim();
const MAX_PDF_HEADER_LINES = 2;

function wrappedHeaderLines(doc: jsPDF, value: string, maxWidth: number) {
  const lines = doc.splitTextToSize(value, maxWidth) as string[];
  if (lines.length <= MAX_PDF_HEADER_LINES) return lines;
  const visible = lines.slice(0, MAX_PDF_HEADER_LINES);
  visible[MAX_PDF_HEADER_LINES - 1] = `${visible[MAX_PDF_HEADER_LINES - 1].replace(/[.\s]+$/, '')}…`;
  return visible;
}

function drawRepeatedHeader(doc: jsPDF, value: string) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...INK);
  doc.text(wrappedHeaderLines(doc, value, PAGE_WIDTH - PRINT_MARGIN * 2), PRINT_MARGIN, 6);
}
const registrationIsActive = (row: ExportAssignment) => !['rejected', 'cancelled', 'canceled'].includes(safeText(row.registration_status).toLowerCase());
const itemLabel = (item?: ExportItem) => {
  if (!item) return 'Unnamed item';
  return item.item_name_en || item.item_name_ml || 'Unnamed item';
};

function requireWebPdf() {
  if (Platform.OS !== 'web') throw new Error('PDF download is available in the browser portal.');
}

function createMonochromePdf(doc: jsPDF) {
  return applyMonochromePdfTheme(doc);
}

function sortParticipants(rows: ExportParticipant[]) {
  return [...rows].sort((a, b) =>
    safeText(a.chest_number).localeCompare(safeText(b.chest_number), undefined, { numeric: true })
      || safeText(a.name).localeCompare(safeText(b.name)),
  );
}

function pageFooter(doc: jsPDF, pageHeight: number) {
  const total = doc.getNumberOfPages();
  for (let page = 1; page <= total; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(`Page ${page} of ${total}`, PAGE_WIDTH - PRINT_MARGIN, pageHeight - 5, { align: 'right' });
  }
}

/** A4 cut-out slips, 3 or 4 per page depending on the longest competition list. */
export function downloadTeamParticipantSlipsPdf(args: {
  teamName: string;
  participants: ExportParticipant[];
  items: ExportItem[];
  assignments: ExportAssignment[];
}) {
  requireWebPdf();
  if (!args.participants.length) throw new Error('This team has no participants to export.');

  const itemMap = new Map(args.items.map((item) => [item.id, item]));
  const itemsByParticipant = new Map<string, ExportItem[]>();
  args.assignments.filter(registrationIsActive).forEach((assignment) => {
    const item = itemMap.get(assignment.item_id);
    if (!item) return;
    const list = itemsByParticipant.get(assignment.participant_id) ?? [];
    if (!list.some((candidate) => candidate.id === item.id)) list.push(item);
    itemsByParticipant.set(assignment.participant_id, list);
  });

  const participants = sortParticipants(args.participants);
  const maxItems = Math.max(0, ...participants.map((person) => (itemsByParticipant.get(person.id) ?? []).length));
  const slotsPerPage = maxItems > 24 ? 3 : 4;
  const doc = createMonochromePdf(new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }));
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const slotHeight = (pageHeight - PRINT_MARGIN * 2) / slotsPerPage;
  const slipWidth = pageWidth - PRINT_MARGIN * 2;

  participants.forEach((participant, index) => {
    const slot = index % slotsPerPage;
    if (index && slot === 0) doc.addPage();
    const top = PRINT_MARGIN + slot * slotHeight;
    const bottom = top + slotHeight;
    const assignedItems = [...(itemsByParticipant.get(participant.id) ?? [])].sort((a, b) => itemLabel(a).localeCompare(itemLabel(b)));
    doc.setDrawColor(...GRID);
    doc.setLineWidth(0.3);
    doc.rect(PRINT_MARGIN, top, slipWidth, slotHeight);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...INK);
    doc.setFontSize(12.5);
    doc.text(doc.splitTextToSize(safeText(participant.name) || 'Unnamed participant', slipWidth - 54).slice(0, 2), PRINT_MARGIN + 4, top + 7);
    doc.setFontSize(9);
    doc.text(`Chest No: ${safeText(participant.chest_number) || '—'}`, pageWidth - PRINT_MARGIN - 4, top + 7, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Team: ${safeText(args.teamName) || '—'}`, PRINT_MARGIN + 4, top + 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(`COMPETITIONS (${assignedItems.length})`, PRINT_MARGIN + 4, top + 20);

    if (!assignedItems.length) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text('No active competitions', PRINT_MARGIN + 4, top + 26);
      return;
    }
    const columns: ExportItem[][] = [[], [], []];
    const perColumn = Math.ceil(assignedItems.length / 3);
    assignedItems.forEach((item, itemIndex) => columns[Math.min(2, Math.floor(itemIndex / perColumn))].push(item));
    const gap = 4;
    const columnWidth = (slipWidth - 8 - gap * 2) / 3;
    const lineHeight = assignedItems.length > 24 ? 3.4 : 3.8;
    const fontSize = assignedItems.length > 24 ? 6.2 : 7;
    let overflow = false;
    columns.forEach((column, columnIndex) => {
      let y = top + 25;
      column.forEach((item, itemIndex) => {
        const number = columnIndex * perColumn + itemIndex + 1;
        const lines = doc.splitTextToSize(`${number}. ${itemLabel(item)}`, columnWidth - 1) as string[];
        if (y + lines.length * lineHeight > bottom - 3) { overflow = true; return; }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(fontSize);
        doc.setTextColor(...INK);
        doc.text(lines, PRINT_MARGIN + 4 + columnIndex * (columnWidth + gap), y);
        y += Math.max(lineHeight, lines.length * lineHeight);
      });
    });
    if (overflow) throw new Error(`The competition list for ${safeText(participant.name)} is too long to fit clearly on a slip.`);
  });

  const safeTeam = (safeText(args.teamName) || 'team').replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '');
  doc.save(`participant-slips-${safeTeam}.pdf`);
  return { participantCount: participants.length, slotsPerPage };
}

/** Team report: one F4 PDF, with participant rows grouped by item. */
export function downloadTeamItemParticipantsPdf(args: {
  selectedItemIds: string[];
  teamName: string;
  teamId: string;
  participants: ExportParticipant[];
  items: ExportItem[];
  assignments: ExportAssignment[];
}) {
  requireWebPdf();
  const people = new Map(args.participants.map((person) => [person.id, person]));
  const itemMap = new Map(args.items.map((item) => [item.id, item]));
  const groups = new Map<string, { item: ExportItem; rows: { chest: string; category: string; name: string }[] }>();

  const selectedItems = new Set(args.selectedItemIds);
  if (!selectedItems.size) throw new Error('Select at least one competition to export.');
  args.assignments.filter(registrationIsActive).forEach((assignment) => {
    if (!selectedItems.has(assignment.item_id)) return;
    if (assignment.organisation_id && assignment.organisation_id !== args.teamId) return;
    const person = people.get(assignment.participant_id);
    const item = itemMap.get(assignment.item_id);
    if (!person || !item) return;
    const group = groups.get(item.id) ?? { item, rows: [] };
    group.rows.push({
      chest: safeText(person.chest_number) || '—',
      category: safeText(person.category_code) || '—',
      name: safeText(person.name) || 'Unnamed participant',
    });
    groups.set(item.id, group);
  });
  if (!groups.size) throw new Error('No active assignments were found for the selected competitions in this team.');

  const doc = createMonochromePdf(new jsPDF({ orientation: 'portrait', unit: 'mm', format: [PAGE_WIDTH, PAGE_HEIGHT_F4] }));
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...INK);
  doc.text('TEAM ITEM PARTICIPANT REPORT', PAGE_WIDTH / 2, 18, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Team: ${safeText(args.teamName) || '—'}`, PRINT_MARGIN, 25);
  let cursorY = 31;

  [...groups.values()].sort((a, b) => itemLabel(a.item).localeCompare(itemLabel(b.item))).forEach(({ item, rows }) => {
    if (cursorY > PAGE_HEIGHT_F4 - 30) { doc.addPage(); cursorY = PRINT_MARGIN + 8; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...INK);
    const titleLines = doc.splitTextToSize(itemLabel(item), PAGE_WIDTH - PRINT_MARGIN * 2) as string[];
    doc.text(titleLines, PRINT_MARGIN, cursorY);
    cursorY += Math.max(5, titleLines.length * 4.2 + 1);
    autoTable(doc, {
      startY: cursorY,
      head: [['Sl. No.', 'Chest No.', 'Category', 'Participant Name']],
      body: rows.sort((a, b) => a.chest.localeCompare(b.chest, undefined, { numeric: true }) || a.name.localeCompare(b.name)).map((row, index) => [String(index + 1), row.chest, row.category, row.name]),
      margin: { left: PRINT_MARGIN, right: PRINT_MARGIN, top: 16, bottom: PRINT_MARGIN + 4 },
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, textColor: INK, lineColor: GRID, lineWidth: 0.2, cellPadding: 1.8, overflow: 'linebreak', minCellHeight: 6 },
      headStyles: { fillColor: [255, 255, 255], textColor: INK, fontStyle: 'bold', lineWidth: 0.3 },
      columnStyles: {
        0: { cellWidth: 14, halign: 'center' },
        1: { cellWidth: 30, halign: 'center' },
        2: { cellWidth: 24, halign: 'center' },
        3: { cellWidth: 122 },
      },
      didParseCell: (hook) => {
        if (hook.section === 'body' && hook.column.index === 3) hook.cell.styles.fontSize = 9;
      },
      rowPageBreak: 'avoid',
      didDrawPage: (hook) => {
        if (hook.pageNumber > 1) drawRepeatedHeader(doc, `${safeText(args.teamName)} · ${itemLabel(item)}`);
      },
    });
    cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY + 10) + 7;
  });
  pageFooter(doc, PAGE_HEIGHT_F4);
  const safeTeam = (safeText(args.teamName) || 'team').replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '');
  doc.save(`team-items-${safeTeam}.pdf`);
  return { itemCount: groups.size };
}

export type ExportItemResult = {
  registration_id: string;
  item_id: string;
  points_awarded: number | null;
  points_calculation?: { grade_points?: number; rank_points?: number } | null;
  rank: number | string | null;
  grade: string | null;
  published_at?: string | null;
};

/** Item IDs with results published in Leaderboard Management (public visibility is independent). */
export async function loadAdminLeaderboardPublishedItemIds(input: {
  festivalId: string;
  tenantId: string;
}): Promise<string[]> {
  const itemIds = new Set<string>();
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('results')
      .select('item_id')
      .eq('tenant_id', input.tenantId)
      .eq('festival_id', input.festivalId)
      .eq('published', true)
      .or('result_status.is.null,result_status.eq.published')
      .not('item_id', 'is', null)
      .order('id')
      .range(offset, offset + 499);
    if (error) throw error;
    const rows = (data ?? []) as { item_id: string | null }[];
    rows.forEach((row) => { if (row.item_id) itemIds.add(row.item_id); });
    if (rows.length < 500) return [...itemIds];
  }
}

/** Load published result snapshots for the exact team roster (or all teams) and selected items. */
export async function loadAdminPublishedItemResults(input: {
  festivalId: string;
  tenantId: string;
  registrationIds?: string[] | null;
  itemIds: string[];
}): Promise<ExportItemResult[]> {
  const itemIds = Array.from(new Set(input.itemIds.filter(Boolean)));
  if (!itemIds.length) return [];

  const registrationIds = input.registrationIds
    ? Array.from(new Set(input.registrationIds.filter(Boolean)))
    : null;
  if (registrationIds && !registrationIds.length) return [];

  const registrationBatches: (string[] | null)[] = registrationIds
    ? Array.from({ length: Math.ceil(registrationIds.length / 100) }, (_, i) => registrationIds.slice(i * 100, (i + 1) * 100))
    : [null];

  const rows: ExportItemResult[] = [];
  for (const registrationBatch of registrationBatches) {
    for (let itemOffset = 0; itemOffset < itemIds.length; itemOffset += 100) {
      const itemBatch = itemIds.slice(itemOffset, itemOffset + 100);
      let offset = 0;
      while (true) {
        let query = supabase.from('results')
          .select('id,registration_id,item_id,points_awarded,points_calculation,rank,grade,published_at,result_status')
          .eq('tenant_id', input.tenantId)
          .eq('festival_id', input.festivalId)
          .eq('published', true)
          .in('item_id', itemBatch)
          .or('result_status.is.null,result_status.eq.published')
          .order('published_at', { ascending: false, nullsFirst: false })
          .order('id', { ascending: false })
          .range(offset, offset + 499);
        if (registrationBatch) {
          query = query.in('registration_id', registrationBatch);
        }
        const { data, error } = await query;
        if (error) throw error;
        const batch = (data ?? []) as ExportItemResult[];
        rows.push(...batch);
        if (batch.length < 500) break;
        offset += 500;
      }
    }
  }

  const latestByAssignment = new Map<string, ExportItemResult>();
  rows.forEach((row) => {
    const key = `${row.registration_id}:${row.item_id}`;
    if (!latestByAssignment.has(key)) latestByAssignment.set(key, row);
  });
  return Array.from(latestByAssignment.values());
}

/** Selected-team results, using stored published marks only. */
export function downloadTeamSelectedResultsPdf(args: {
  teamName?: string;
  groupByTeam?: boolean;
  festivalName?: string | null;
  selectedItemIds: string[];
  participants: ExportParticipant[];
  items: ExportItem[];
  assignments: ExportAssignment[];
  results: ExportItemResult[];
}) {
  requireWebPdf();
  const selectedItemIds = new Set(args.selectedItemIds);
  if (!selectedItemIds.size) throw new Error('Select at least one program for this report.');
  const people = new Map(args.participants.map((person) => [person.id, person]));
  const items = new Map(args.items.map((item) => [item.id, item]));
  const results = new Map(args.results.map((result) => [`${result.registration_id}:${result.item_id}`, result]));
  type ResultRow = { name: string; category: string; chest: string; gradePoints: string; rankPoints: string; points: string; rank: string; grade: string; general: string; sortKey: string; group: boolean; member: boolean };
  const groups = new Map<string, { teamKey: string; teamName: string; item: ExportItem; rows: ResultRow[] }>();
  const shownGroupRegistrations = new Set<string>();

  args.assignments.filter(registrationIsActive).forEach((assignment) => {
    if (!selectedItemIds.has(assignment.item_id) || !assignment.registration_id) return;
    const participant = people.get(assignment.participant_id);
    const item = items.get(assignment.item_id);
    if (!participant || !item) return;
    const result = results.get(`${assignment.registration_id}:${assignment.item_id}`);
    const teamName = args.teamName || assignment.organisation_name || participant.organisation_name || 'Unassigned team';
    const teamKey = assignment.organisation_id || participant.organisation_id || teamName;
    const groupKey = args.groupByTeam ? `${teamKey}:${item.id}` : item.id;
    const group = groups.get(groupKey) ?? { teamKey, teamName, item, rows: [] };
    const groupEntry = assignment.is_group === true;
    const groupSortKey = groupEntry ? assignment.registration_id : safeText(participant.chest_number) || safeText(participant.name);
    if (groupEntry && !shownGroupRegistrations.has(assignment.registration_id)) {
      group.rows.push({
        name: `Team: ${safeText(teamName)}`, category: safeText(item.category_codes?.join(', ')) || '—', chest: '—',
        gradePoints: typeof result?.points_calculation?.grade_points === 'number' ? String(result.points_calculation.grade_points) : '—',
        rankPoints: typeof result?.points_calculation?.rank_points === 'number' ? String(result.points_calculation.rank_points) : '—',
        points: typeof result?.points_awarded === 'number' ? String(result.points_awarded) : '—',
        rank: result?.rank == null ? '—' : String(result.rank), grade: safeText(result?.grade) || '—',
        general: assignment.entry_kind === 'general_team' ? 'Yes' : 'No', sortKey: groupSortKey, group: true, member: false,
      });
      shownGroupRegistrations.add(assignment.registration_id);
    }
    group.rows.push({
      name: `${groupEntry ? '  Member: ' : ''}${safeText(participant.name) || 'Unnamed participant'}`,
      category: safeText(participant.category_code) || '—',
      chest: safeText(participant.chest_number) || '—',
      gradePoints: groupEntry ? '—' : typeof result?.points_calculation?.grade_points === 'number' ? String(result.points_calculation.grade_points) : '—',
      rankPoints: groupEntry ? '—' : typeof result?.points_calculation?.rank_points === 'number' ? String(result.points_calculation.rank_points) : '—',
      points: groupEntry || typeof result?.points_awarded !== 'number' ? '—' : String(result.points_awarded),
      rank: groupEntry || result?.rank == null ? '—' : String(result.rank),
      grade: groupEntry ? '—' : safeText(result?.grade) || '—',
      general: assignment.entry_kind === 'general_team' ? 'Yes' : 'No',
      sortKey: groupSortKey, group: groupEntry, member: groupEntry,
    });
    groups.set(groupKey, group);
  });
  if (!groups.size) throw new Error('No active team assignments match the selected programs.');

  const doc = createMonochromePdf(new jsPDF({ orientation: 'portrait', unit: 'mm', format: [PAGE_WIDTH, PAGE_HEIGHT_F4] }));
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...INK);
  doc.text('TEAM PROGRAM RESULTS', PAGE_WIDTH / 2, 16, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(args.groupByTeam ? 'Teams: All permitted teams' : `Team: ${safeText(args.teamName) || '—'}`, PRINT_MARGIN, 22);
  doc.text(`Festival: ${safeText(args.festivalName) || '—'}`, PAGE_WIDTH - PRINT_MARGIN, 22, { align: 'right' });
  let cursorY = 27;

  let previousTeamKey = '';
  [...groups.values()].sort((a, b) => (args.groupByTeam ? a.teamName.localeCompare(b.teamName) || a.teamKey.localeCompare(b.teamKey) : 0) || itemLabel(a.item).localeCompare(itemLabel(b.item))).forEach(({ teamKey, teamName, item, rows }) => {
    if (args.groupByTeam && teamKey !== previousTeamKey) {
      if (cursorY > PAGE_HEIGHT_F4 - 30) { doc.addPage(); cursorY = PRINT_MARGIN + 7; }
      if (previousTeamKey) cursorY += 3;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...INK);
      doc.text(`TEAM: ${safeText(teamName)}`, PRINT_MARGIN, cursorY);
      cursorY += 6;
      previousTeamKey = teamKey;
    }
    if (cursorY > PAGE_HEIGHT_F4 - 24) { doc.addPage(); cursorY = PRINT_MARGIN + 7; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    const title = item.item_code ? `${item.item_code} · ${itemLabel(item)}` : itemLabel(item);
    const titleLines = doc.splitTextToSize(title, PAGE_WIDTH - PRINT_MARGIN * 2) as string[];
    doc.text(titleLines, PRINT_MARGIN, cursorY);
    cursorY += Math.max(5, titleLines.length * 3.8 + 1);
    autoTable(doc, {
      startY: cursorY,
      head: [['Team / Participant', 'Category', 'Chest', 'Grade Pts', 'Rank Pts', 'Points', 'Rank', 'Grade', 'General?']],
      body: rows.sort((a, b) => Number(b.group) - Number(a.group) || a.sortKey.localeCompare(b.sortKey, undefined, { numeric: true }) || Number(a.member) - Number(b.member) || a.chest.localeCompare(b.chest, undefined, { numeric: true }))
        .map((row) => [row.name, row.category, row.chest, row.gradePoints, row.rankPoints, row.points, row.rank, row.grade, row.general]),
      margin: { left: PRINT_MARGIN, right: PRINT_MARGIN, top: 13, bottom: PRINT_MARGIN + 4 },
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7.1, textColor: INK, lineColor: GRID, lineWidth: 0.2, cellPadding: 1.4, overflow: 'linebreak', minCellHeight: 5.2, valign: 'middle' },
      headStyles: { fillColor: [255, 255, 255], textColor: INK, fontStyle: 'bold', lineWidth: 0.3 },
      columnStyles: {
        0: { cellWidth: 52 }, 1: { cellWidth: 20 }, 2: { cellWidth: 18, halign: 'center' },
        3: { cellWidth: 16, halign: 'center' }, 4: { cellWidth: 16, halign: 'center' },
        5: { cellWidth: 17, halign: 'center' }, 6: { cellWidth: 12, halign: 'center' },
        7: { cellWidth: 16, halign: 'center' }, 8: { cellWidth: 13, halign: 'center' },
      },
      rowPageBreak: 'avoid',
      didDrawPage: (hook) => { if (hook.pageNumber > 1) drawRepeatedHeader(doc, `${safeText(args.teamName || teamName)} · ${title}`); },
    });
    cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY + 10) + 5;
  });

  pageFooter(doc, PAGE_HEIGHT_F4);
  const safeTeam = (safeText(args.teamName) || (args.groupByTeam ? 'all-teams' : 'team')).replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '');
  doc.save(`team-results-${safeTeam}.pdf`);
  return { itemCount: groups.size };
}

/** 1st, 2nd, and 3rd place winners PDF (including group items) ordered by team or chest number. */
export function downloadPodiumWinnersPdf(args: {
  teamName?: string;
  festivalName?: string | null;
  selectedItemIds: string[];
  participants: ExportParticipant[];
  items: ExportItem[];
  assignments: ExportAssignment[];
  results: ExportItemResult[];
  orderBy: PodiumOrder;
}) {
  requireWebPdf();
  if (!args.selectedItemIds.length) throw new Error('Select at least one program for this report.');

  const winnerRows = buildPodiumWinnerRows({
    selectedItemIds: args.selectedItemIds,
    participants: args.participants,
    items: args.items,
    assignments: args.assignments,
    results: args.results,
    orderBy: args.orderBy,
    teamNameFallback: args.teamName,
  });

  if (!winnerRows.length) {
    throw new Error('No 1st, 2nd, or 3rd place published winners match the selected filters.');
  }

  const doc = createMonochromePdf(new jsPDF({ orientation: 'portrait', unit: 'mm', format: [PAGE_WIDTH, PAGE_HEIGHT_F4] }));
  const orderLabel = args.orderBy === 'team' ? 'Team-wise (Chest No. order)' : 'Chest Number order';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...INK);
  doc.text('1ST, 2ND & 3RD PLACE WINNERS', PAGE_WIDTH / 2, 16, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Order: ${orderLabel} · Scope: ${safeText(args.teamName) || 'All teams'}`, PRINT_MARGIN, 22);
  doc.text(`Festival: ${safeText(args.festivalName) || '—'}`, PAGE_WIDTH - PRINT_MARGIN, 22, { align: 'right' });

  let cursorY = 27;

  if (args.orderBy === 'team') {
    const teamGroups = new Map<string, { teamName: string; rows: typeof winnerRows }>();
    winnerRows.forEach((row) => {
      const existing = teamGroups.get(row.teamKey) ?? { teamName: row.teamName, rows: [] };
      existing.rows.push(row);
      teamGroups.set(row.teamKey, existing);
    });

    for (const { teamName, rows } of teamGroups.values()) {
      if (cursorY > PAGE_HEIGHT_F4 - 30) {
        doc.addPage();
        cursorY = PRINT_MARGIN + 7;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...INK);
      doc.text(`TEAM: ${safeText(teamName)} (${rows.length})`, PRINT_MARGIN, cursorY);
      cursorY += 5;

      autoTable(doc, {
        startY: cursorY,
        head: [['Chest No.', 'Winner / Group Members', 'Program', 'Category', 'Place', 'Grade', 'Points']],
        body: rows.map((row) => [row.chestNumber, row.winnerDisplay, row.programLabel, row.categoryLabel, row.placeLabel, row.grade, row.points]),
        margin: { left: PRINT_MARGIN, right: PRINT_MARGIN, top: 13, bottom: PRINT_MARGIN + 4 },
        theme: 'grid',
        styles: { font: 'helvetica', fontSize: 7.3, textColor: INK, lineColor: GRID, lineWidth: 0.2, cellPadding: 1.6, overflow: 'linebreak', minCellHeight: 5.5, valign: 'middle' },
        headStyles: { fillColor: [255, 255, 255], textColor: INK, fontStyle: 'bold', lineWidth: 0.3 },
        columnStyles: {
          0: { cellWidth: 20, halign: 'center' },
          1: { cellWidth: 66 },
          2: { cellWidth: 46 },
          3: { cellWidth: 20, halign: 'center' },
          4: { cellWidth: 13, halign: 'center', fontStyle: 'bold' },
          5: { cellWidth: 12, halign: 'center' },
          6: { cellWidth: 13, halign: 'center' },
        },
        rowPageBreak: 'avoid',
        didDrawPage: (hook) => {
          if (hook.pageNumber > 1) drawRepeatedHeader(doc, `1st, 2nd & 3rd Winners · ${safeText(teamName)}`);
        },
      });
      cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY + 10) + 6;
    }
  } else {
    autoTable(doc, {
      startY: cursorY,
      head: [['Chest No.', 'Winner / Group Members', 'Team', 'Program', 'Cat.', 'Place', 'Grade', 'Pts']],
      body: winnerRows.map((row) => [row.chestNumber, row.winnerDisplay, row.teamName, row.programLabel, row.categoryLabel, row.placeLabel, row.grade, row.points]),
      margin: { left: PRINT_MARGIN, right: PRINT_MARGIN, top: 13, bottom: PRINT_MARGIN + 4 },
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7.1, textColor: INK, lineColor: GRID, lineWidth: 0.2, cellPadding: 1.5, overflow: 'linebreak', minCellHeight: 5.5, valign: 'middle' },
      headStyles: { fillColor: [255, 255, 255], textColor: INK, fontStyle: 'bold', lineWidth: 0.3 },
      columnStyles: {
        0: { cellWidth: 18, halign: 'center' },
        1: { cellWidth: 54 },
        2: { cellWidth: 30 },
        3: { cellWidth: 38 },
        4: { cellWidth: 16, halign: 'center' },
        5: { cellWidth: 12, halign: 'center', fontStyle: 'bold' },
        6: { cellWidth: 11, halign: 'center' },
        7: { cellWidth: 11, halign: 'center' },
      },
      rowPageBreak: 'avoid',
      didDrawPage: (hook) => {
        if (hook.pageNumber > 1) drawRepeatedHeader(doc, `1st, 2nd & 3rd Winners · ${safeText(args.teamName) || 'All teams'}`);
      },
    });
  }

  pageFooter(doc, PAGE_HEIGHT_F4);
  const safeScope = (safeText(args.teamName) || 'all-teams').replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '');
  doc.save(`podium-winners-${safeScope}-${args.orderBy}.pdf`);
  return { winnerCount: winnerRows.length };
}

/** Item verification report shared by Admin and Team Leader scopes. */
export function downloadItemVerificationPdf(args: {
  festivalName?: string | null;
  item: ExportItem;
  participants: ExportParticipant[];
  assignments: ExportAssignment[];
  sortBy: ExportSort;
  teamId?: string;
}) {
  requireWebPdf();
  const people = new Map(args.participants.map((person) => [person.id, person]));
  const rows = args.assignments
    .filter((assignment) => assignment.item_id === args.item.id && (!args.teamId || assignment.organisation_id === args.teamId))
    .flatMap((assignment) => {
      const participant = people.get(assignment.participant_id);
      if (!participant) return [];
      const registrationStatus = safeText(assignment.registration_status).toLowerCase();
      const status = registrationStatus === 'rejected'
        ? 'Rejected'
        : ['cancelled', 'canceled'].includes(registrationStatus)
          ? 'Cancelled'
          : assignment.is_verified === true ? 'Verified' : 'Not Verified';
      return [{ participant, status }];
    });
  if (!rows.length) throw new Error('No assigned participants were found for this item.');

  rows.sort((a, b) => args.sortBy === 'team'
    ? safeText(a.participant.organisation_name).localeCompare(safeText(b.participant.organisation_name))
      || safeText(a.participant.chest_number).localeCompare(safeText(b.participant.chest_number), undefined, { numeric: true })
    : safeText(a.participant.chest_number).localeCompare(safeText(b.participant.chest_number), undefined, { numeric: true })
      || safeText(a.participant.name).localeCompare(safeText(b.participant.name)));

  const doc = createMonochromePdf(new jsPDF({ orientation: 'portrait', unit: 'mm', format: [PAGE_WIDTH, PAGE_HEIGHT_F4] }));
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...INK);
  doc.text('ITEM PARTICIPANT VERIFICATION REPORT', PAGE_WIDTH / 2, 17, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  if (args.festivalName) doc.text(safeText(args.festivalName), PAGE_WIDTH / 2, 23, { align: 'center' });

  autoTable(doc, {
    startY: args.festivalName ? 27 : 23,
    head: [],
    body: [[
      { content: 'ITEM', styles: { fontStyle: 'bold', halign: 'center' } }, itemLabel(args.item),
      { content: 'TOTAL PARTICIPANTS', styles: { fontStyle: 'bold', halign: 'center' } },
      { content: String(rows.length), styles: { halign: 'center' } },
    ]],
    margin: { left: PRINT_MARGIN, right: PRINT_MARGIN },
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 7.5, textColor: INK, lineColor: GRID, lineWidth: 0.2, cellPadding: 1.6, minCellHeight: 7, overflow: 'linebreak' },
    columnStyles: { 0: { cellWidth: 18 }, 1: { cellWidth: 95 }, 2: { cellWidth: 42 }, 3: { cellWidth: 35 } },
    didDrawCell: (hook) => {
      if (hook.section !== 'body' || hook.column.index !== 1) return;
      const category = (args.item.category_codes ?? []).map(safeText).filter(Boolean).join(', ');
      if (!category) return;
      const name = itemLabel(args.item);
      const textX = hook.cell.x + hook.cell.padding('left');
      const textY = hook.cell.y + hook.cell.height / 2 + 1.1;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      const nameWidth = doc.getTextWidth(name);
      const categoryWidth = doc.getTextWidth(`  ${category}`);
      if (nameWidth + categoryWidth <= hook.cell.width - hook.cell.padding('horizontal')) {
        doc.setFont('helvetica', 'bold');
        doc.text(category, textX + nameWidth + 2, textY);
      } else {
        doc.setFont('helvetica', 'bold');
        doc.text(category, textX, hook.cell.y + hook.cell.height - 1.2);
      }
    },
  });
  const headerY = ((doc as any).lastAutoTable?.finalY ?? 31) + 4;
  autoTable(doc, {
    startY: headerY,
    head: [['Sl. No.', 'Chest No.', 'Participant Name', 'System Status']],
    body: rows.map(({ participant, status }, index) => [String(index + 1), safeText(participant.chest_number) || '—', safeText(participant.name) || 'Unnamed participant', status]),
    margin: { left: PRINT_MARGIN, right: PRINT_MARGIN, top: PRINT_MARGIN, bottom: PRINT_MARGIN + 4 },
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8, textColor: INK, lineColor: GRID, lineWidth: 0.2, cellPadding: 2.1, minCellHeight: 7.2, overflow: 'linebreak', valign: 'middle' },
    headStyles: { fillColor: [255, 255, 255], textColor: INK, fontStyle: 'bold', lineWidth: 0.35 },
    columnStyles: { 0: { cellWidth: 18, halign: 'center' }, 1: { cellWidth: 30, halign: 'center' }, 2: { cellWidth: 95 }, 3: { cellWidth: 47, halign: 'center' } },
    didParseCell: (hook) => {
      if (hook.section === 'body' && hook.column.index === 2) hook.cell.styles.fontSize = 9;
      if (hook.section === 'body' && hook.column.index === 3 && ['Rejected', 'Cancelled'].includes(String(hook.cell.raw))) {
        hook.cell.styles.fillColor = [255, 255, 255];
        hook.cell.styles.fontStyle = 'bold';
      }
    },
    rowPageBreak: 'avoid',
    didDrawPage: (hook) => {
      if (hook.pageNumber > 1) drawRepeatedHeader(doc, itemLabel(args.item));
    },
  });
  pageFooter(doc, PAGE_HEIGHT_F4);
  const safeItem = (safeText(args.item.item_name_en) || safeText(args.item.item_name_ml) || 'item').replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '');
  doc.save(`item-verification-${safeItem}.pdf`);
  return { participantCount: rows.length };
}

function csvCell(value: unknown) {
  let text = String(value ?? '').trim();
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export async function downloadParticipantsCsv(participants: ExportParticipant[]) {
  if (!participants.length) throw new Error('No participants are available to export.');
  const columns: [string, (participant: ExportParticipant) => unknown][] = [
    ['Participant', (participant) => participant.name],
    ['Chest Number', (participant) => participant.chest_number],
    ['Team', (participant) => participant.organisation_name],
    ['Category', (participant) => participant.category_code],
    ['Gender', (participant) => participant.gender],
    ['Age', (participant) => participant.age],
    ['Status', (participant) => participant.status],
    ['Registered By', (participant) => participant.registered_by],
    ['Created At', (participant) => participant.created_at],
  ];
  const content = `\uFEFF${columns.map(([label]) => csvCell(label)).join(',')}\r\n${participants.map((participant) => columns.map(([, get]) => csvCell(get(participant))).join(',')).join('\r\n')}`;
  const filename = `participants-${new Date().toISOString().slice(0, 10)}.csv`;
  if (Platform.OS === 'web') {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else {
    const fileUri = `${(FileSystem as any).documentDirectory || ''}${filename}`;
    await FileSystem.writeAsStringAsync(fileUri, content, { encoding: 'utf8' as any });
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(fileUri, { mimeType: 'text/csv' });
    else throw new Error('File sharing is not available on this device.');
  }
  return { participantCount: participants.length };
}

