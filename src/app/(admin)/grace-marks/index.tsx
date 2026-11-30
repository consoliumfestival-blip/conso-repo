import React, { useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { SsfCard } from '../../../components/ui/SsfCard';
import { SsfButton } from '../../../components/ui/SsfButton';
import { SsfInput } from '../../../components/ui/SsfInput';
import { useAuthStore } from '../../../core/store/authStore';
import { useFestival } from '../../../core/hooks/useFestival';
import { graceMarksService, GraceEntries, GraceWorkspace } from '../../../services/graceMarksService';

type Inputs = Record<string, Record<string, string>>;

function clearBrowserPublicSnapshots() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && key.startsWith('conso_pub_snap_v2:')) keys.push(key);
      }
      keys.forEach((key) => storage.removeItem(key));
    } catch {
      // ignore storage access errors
    }
  }
}

export default function GraceMarksScreen() {
  const router = useRouter(), queryClient = useQueryClient();
  const { role, is_superadmin } = useAuthStore();
  const { useActiveFestival } = useFestival();
  const { data: festival, isLoading: festivalLoading } = useActiveFestival();
  const queryKey = ['grace-workspace', festival?.id];
  const query = useQuery({
    queryKey, queryFn: () => graceMarksService.getWorkspace(festival!.id), enabled: !!festival?.id,
    refetchOnWindowFocus: false,
  });
  const [local, setLocal] = useState<Inputs | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const workspace = query.data;
  const savedInputs: Inputs = Object.fromEntries(Object.entries(workspace?.entries ?? {}).map(([id, values]) =>
    [id, Object.fromEntries(Object.entries(values).map(([field, value]) => [field, String(value)]))]));
  const inputs = local ?? savedInputs;
  const teams = workspace?.teams ?? [], fields = workspace?.fields ?? [];
  const currentTeam = teams.find(team => team.id === selected) ?? teams[0];
  const isValid = (team: string, field: { id: string; max_marks: number }) => {
    const value = inputs[team]?.[field.id];
    return value !== undefined && value.trim() !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= 0 && Number(value) <= field.max_marks;
  };
  const teamComplete = (teamId: string) => fields.length > 0 && fields.every(field => isValid(teamId, field));
  const teamTotal = (teamId: string) => fields.reduce((total, field) => total + Number(inputs[teamId]?.[field.id] ?? 0), 0);
  const hasEmptyPending = teams.some(team => fields.some(field => (inputs[team.id]?.[field.id] ?? '').trim() === ''));
  const fillPendingWithZero = () => {
    const next: Inputs = {};
    teams.forEach(team => {
      next[team.id] = { ...(inputs[team.id] ?? {}) };
      fields.forEach(field => {
        if ((next[team.id][field.id] ?? '').trim() === '') {
          next[team.id][field.id] = '0';
        }
      });
    });
    setFailure('');
    setMessage('');
    setLocal(next);
  };
  const completeTeams = teams.filter(team => teamComplete(team.id)).length;
  const complete = teams.length > 0 && fields.length > 0 && completeTeams === teams.length;
  const alreadySubmitted = !local && workspace?.last_submission?.revision === workspace?.revision
    && workspace?.last_submission?.config_version === workspace?.config_version;
  const serialized = (): GraceEntries => {
    const entries: GraceEntries = {};
    teams.forEach(team => {
      fields.forEach(field => {
        const value = inputs[team.id]?.[field.id];
        if (value === undefined || value.trim() === '') return;
        if (!isValid(team.id, field)) throw new Error('Enter whole-number marks within the configured maximum.');
        entries[team.id] ??= {};
        entries[team.id][field.id] = Number(value);
      });
    });
    return entries;
  };
  const invalidateTotals = async () => {
    clearBrowserPublicSnapshots();
    await queryClient.invalidateQueries({ predicate: q => Array.isArray(q.queryKey)
      && [
        'admin-leaderboard',
        'public-leaderboard',
        'public-snapshot',
        'public-snapshot-version',
        'leaderboard',
        'leaderboard-preview',
        'public-published-results',
        'festival-results',
        'team-standings',
        'team-leader-standings',
        'unitProfile',
      ].includes(String(q.queryKey[0])) });
  };
  const save = async (finalize: boolean) => {
    if (!workspace || !festival) return;
    setWorking(true); setFailure(''); setMessage('');
    try {
      let next: GraceWorkspace = workspace;
      if (local || workspace.draft_config_version !== workspace.config_version) {
        next = await graceMarksService.saveDraft(festival.id, workspace.config_version, workspace.revision, serialized());
        queryClient.setQueryData(queryKey, next); setLocal(null);
      }
      if (finalize) {
        if (!complete) throw new Error('Complete all configured fields for every participating team.');
        await graceMarksService.submitAll(festival.id, next.config_version, next.revision);
        await query.refetch(); await invalidateTotals();
        setMessage('All teams submitted. Final grace points are now updated.');
      } else setMessage('Draft saved. Final points have not changed.');
    } catch (error) { setFailure(error instanceof Error ? error.message : 'Could not save grace marks.'); }
    finally { setWorking(false); }
  };
  if (festivalLoading || query.isLoading) return <View className="flex-1 items-center justify-center"><ActivityIndicator /></View>;
  if (role !== 'admin' && !is_superadmin) return <View className="p-5"><Text>Administrator access is required.</Text></View>;
  if (query.error) return <View className="p-5"><Text className="font-poppins text-core-danger-red-700">{query.error.message}</Text>
    <SsfButton label="Retry" onPress={() => query.refetch()} className="mt-3" />
    <SsfButton label="Points Configuration" variant="outline" onPress={() => router.push('/(admin)/settings/points' as any)} className="mt-3" /></View>;
  return <ScrollView className="flex-1 bg-ssf-bg p-4" contentContainerStyle={{ paddingBottom: 36 }}>
    <Text className="font-poppins-black text-2xl text-ui-text">Grace Marks</Text>
    <Text className="font-poppins text-xs text-ui-text-muted mt-1 mb-4">Draft entries reach final points only after All Submit.</Text>
    {!workspace?.enabled || !fields.length ? <SsfCard>
      <Text className="font-poppins text-ui-text mb-3">Enable grace marks and add fields with their maximum marks in Points Configuration.</Text>
      <SsfButton label="Points Configuration" variant="outline" onPress={() => router.push('/(admin)/settings/points' as any)} />
    </SsfCard> : <>
      <View className="flex-row flex-wrap items-center justify-between gap-2 mb-3">
        <View className="flex-row flex-wrap gap-2 flex-1">{teams.map(team => {
          const isSelected = currentTeam?.id === team.id;
          const isTeamDone = teamComplete(team.id);
          return <TouchableOpacity key={team.id} onPress={() => setSelected(team.id)} accessibilityRole="button"
            accessibilityState={{ selected: isSelected }} className={'rounded-lg border px-3 py-2 ' + (isSelected ? 'bg-button-primary border-button-border' : 'bg-core-surface-white border-ui-border')}>
            <Text className={'font-poppins-bold text-xs ' + (isSelected ? 'text-button-foreground' : 'text-ui-text')}>
              {team.name}{isTeamDone ? ` (${teamTotal(team.id)})` : ''}
            </Text>
          </TouchableOpacity>;
        })}</View>
        {hasEmptyPending && teams.length > 0 && (
          <SsfButton size="sm" variant="outline" label="Fill 0 for pending" onPress={fillPendingWithZero} disabled={working} />
        )}
      </View>
      {!teams.length && <Text className="font-poppins text-ui-text-muted mb-4">No participating teams are available.</Text>}
      {currentTeam && <SsfCard className="mb-4"><Text className="font-poppins-bold text-lg text-ui-text mb-4">{currentTeam.name}</Text>
        {fields.map(field => {
          const value = inputs[currentTeam.id]?.[field.id] ?? '';
          return <View key={field.id} className="flex-row flex-wrap items-center gap-3 mb-3">
            <View className="flex-1 min-w-[140px]"><Text className="font-poppins-bold text-sm text-ui-text">{field.name}</Text>
              <Text className="font-poppins text-xs text-ui-text-muted">Maximum: {field.max_marks}</Text></View>
            <SsfInput accessibilityLabel={currentTeam.name + ' ' + field.name} keyboardType="numeric" value={value}
              placeholder="0"
              className="w-28 mb-0" style={{ minHeight: 40, minWidth: 0, width: 0, paddingHorizontal: 12 }}
              error={value.trim() !== '' && !isValid(currentTeam.id, field) ? 'Check maximum' : undefined}
              onChangeText={text => { setMessage(''); setLocal({ ...inputs, [currentTeam.id]: { ...inputs[currentTeam.id], [field.id]: text } }); }} />
          </View>;
        })}
      </SsfCard>}
      <SsfCard className="mb-4">
        <View className="flex-row flex-wrap items-center justify-between gap-2 mb-3">
          <Text className="font-poppins-bold text-sm text-ui-text">Completion: {completeTeams}/{teams.length} teams</Text>
          {hasEmptyPending && teams.length > 0 && (
            <Text className="font-poppins text-xs text-ui-text-muted">Tap a team or use "Fill 0 for pending" before All Submit.</Text>
          )}
        </View>
        {teams.map(team => <TouchableOpacity key={team.id} accessibilityRole="button" onPress={() => setSelected(team.id)}
          className="flex-row justify-between items-center gap-3 py-2.5 border-t border-ui-border">
          <Text className={'font-poppins text-xs flex-1 ' + (currentTeam?.id === team.id ? 'font-poppins-bold text-ui-text' : 'text-ui-text')}>{team.name}</Text>
          <Text className="font-poppins text-xs text-ui-text-muted">{teamComplete(team.id)
            ? teamTotal(team.id) + ' draft points' : 'Pending — tap to enter'}</Text>
        </TouchableOpacity>)}
        {workspace.draft_config_version !== workspace.config_version && workspace.revision > 0 &&
          <Text className="font-poppins text-xs text-core-warning-amber-800 mt-3">Configuration changed. Review the fields and save the draft again before submission.</Text>}
        {!!workspace.last_submission && <Text className="font-poppins text-xs text-ui-text-muted mt-3">Last final submission: {new Date(workspace.last_submission.created_at).toLocaleString()}</Text>}
      </SsfCard>
      {!!failure && <Text accessibilityRole="alert" className="font-poppins text-sm text-core-danger-red-700 mb-3">{failure}</Text>}
      {!!message && <Text accessibilityRole="alert" className="font-poppins text-sm text-core-success-green-800 mb-3">{message}</Text>}
      <View className="flex-row flex-wrap gap-3">
        <SsfButton label="Save draft" variant="outline" onPress={() => save(false)} disabled={working || !local || !teams.length} />
        <SsfButton label={alreadySubmitted ? 'All submitted' : 'All Submit'} onPress={() => save(true)}
          disabled={working || !complete || alreadySubmitted} isLoading={working} />
      </View>
    </>}
  </ScrollView>;
}
