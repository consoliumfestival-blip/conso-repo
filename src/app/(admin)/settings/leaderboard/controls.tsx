import { coreColor, coreAlpha } from '@/constants/coreTheme';
import { ui } from '@/constants/designSystem';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  CheckCircle2,
  ChevronDown,
  Columns2,
  Copy,
  Eye,
  Layers,
  ListChecks,
  Maximize2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trophy,
} from 'lucide-react-native';
import { useAdminLeaderboard } from '../../../../core/hooks/useAdminLeaderboard';
import { useLeaderboardPreview } from '../../../../core/hooks/useLeaderboard';
import { useFestival } from '../../../../core/hooks/useFestival';
import { useFestivalCategories } from '../../../../core/hooks/useFestivalCategories';
import {
  useGetLeaderboardSettings,
  useUpdateLeaderboardSettings,
} from '../../../../core/hooks/useLeaderboardSettings';
import { useResultVisibility } from '../../../../core/hooks/useResultVisibility';
import { useAuthStore } from '../../../../core/store/authStore';
import {
  applyFinaleRevealPreset,
  buildLeaderboardSettingsPayload,
  buildSavedSettingsFingerprint,
  computeDraftPreviewAnalytics,
  createDraftFromSettings,
  getChangedSettingLabels,
  isPresetItemLimit,
  LeaderboardControlsDraft,
  normalizeSavedLeaderboardSettings,
  parsePositiveInt,
  PRESET_ITEM_LIMITS,
  validateLeaderboardDraft,
} from '../../../../core/utils/leaderboardControlsDraft';

const colors = {
  navy: ui.colors.primaryHover,
  blue: ui.colors.primary,
  cyan: ui.colors.info,
  teal: ui.colors.primary,
  green: ui.colors.success,
  bg: ui.colors.background,
  card: ui.colors.surface,
  border: ui.colors.border,
  text: ui.colors.text,
  muted: ui.colors.textMuted,
  soft: ui.colors.infoSoft,
};

const formatNumber = (value: number) => new Intl.NumberFormat('en-IN').format(value);

const formatDateTime = (value: string | null) => {
  if (!value) return 'Awaiting first publish';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
};

type PreviewSourceMode = 'draft' | 'live';
type PreviewSectionTab = 'all' | 'categories' | 'units' | 'items';

export default function LeaderboardControlsPage() {
  const { tenant_id } = useAuthStore();
  const { width } = useWindowDimensions();
  const isWideSplitCapable = width >= 1320;
  const isDesktopControlsGrid = width >= 920;
  const isMobile = width < 720;

  // Load active festival, items, categories, and admin results for rich draft preview
  const { useActiveFestival, useItems } = useFestival();
  const activeFestivalQuery = useActiveFestival();
  const { data: activeFestival } = activeFestivalQuery;
  const festivalId = activeFestival?.id;

  const { data: festivalItems = [] } = useItems(festivalId);
  const { data: festivalCategories = [] } = useFestivalCategories(festivalId, true);
  const { results: festivalResults = [] } = useResultVisibility(
    festivalId ? tenant_id : null,
    festivalId,
  );

  // Load saved public database settings
  const settingsQuery = useGetLeaderboardSettings(festivalId);
  const { data: settings } = settingsQuery;
  const canEditSettings = Boolean(
    tenant_id &&
      festivalId &&
      !activeFestivalQuery.isLoading &&
      !activeFestivalQuery.isError &&
      !settingsQuery.isLoading &&
      !settingsQuery.isError,
  );
  const updateSettingsMutation = useUpdateLeaderboardSettings(tenant_id ?? '', festivalId ?? '');

  // Local draft state — NEVER persisted to public until Save Settings is clicked
  const [draft, setDraft] = useState<LeaderboardControlsDraft>(() => createDraftFromSettings(null));
  const [isHydrated, setIsHydrated] = useState(false);
  const [publicLinkCopied, setPublicLinkCopied] = useState(false);
  const [saveNotice, setSaveNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [previewSource, setPreviewSource] = useState<PreviewSourceMode>('draft');
  const [previewTab, setPreviewTab] = useState<PreviewSectionTab>('all');
  const [expandPreviewFullWidth, setExpandPreviewFullWidth] = useState(false);

  const patchDraft = (updates: Partial<LeaderboardControlsDraft>) => {
    setDraft((prev) => ({ ...prev, ...updates }));
    setSaveNotice(null);
    setPreviewSource('draft');
  };

  const savedCanonical = useMemo(
    () => normalizeSavedLeaderboardSettings(settings ?? null),
    [settings],
  );
  const changedLabels = useMemo(
    () => (isHydrated ? getChangedSettingLabels(draft, settings ?? null) : []),
    [draft, isHydrated, settings],
  );
  const validationError = useMemo(() => validateLeaderboardDraft(draft), [draft]);
  const hasUnsavedChanges = changedLabels.length > 0;

  const dirtyRef = useRef(false);
  dirtyRef.current = hasUnsavedChanges;
  const lastHydratedFingerprintRef = useRef<string | null>(null);
  const lastHydratedFestivalRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!festivalId || !settingsQuery.isSuccess) return;
    const fingerprint = buildSavedSettingsFingerprint(festivalId, settings ?? null);
    const festivalChanged = lastHydratedFestivalRef.current !== festivalId;
    const savedChangedWhileClean =
      lastHydratedFingerprintRef.current !== fingerprint && !dirtyRef.current;

    if (festivalChanged || savedChangedWhileClean) {
      setDraft(createDraftFromSettings(settings ?? null));
      lastHydratedFestivalRef.current = festivalId;
      lastHydratedFingerprintRef.current = fingerprint;
      setIsHydrated(true);
      if (festivalChanged) setSaveNotice(null);
    }
  }, [festivalId, settings, settingsQuery.isSuccess]);

  // Warn before accidental browser tab close/reload when draft has unsaved toggles
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !hasUnsavedChanges) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  // Read-only preview queries (Draft vs Saved Live — deduplicated by React Query when equal)
  const draftParsedLimit = draft.rankingMode === 'LIMITED' ? parsePositiveInt(draft.itemLimit) : null;
  const draftPreviewReady =
    Boolean(tenant_id && festivalId && settingsQuery.isSuccess) &&
    (draft.rankingMode !== 'LIMITED' || draftParsedLimit !== null);

  const draftPreviewQuery = useLeaderboardPreview(
    tenant_id,
    festivalId,
    draft.rankingMode,
    draftParsedLimit,
    draftPreviewReady,
  );

  const livePreviewQuery = useLeaderboardPreview(
    tenant_id,
    festivalId,
    savedCanonical.ranking_mode,
    savedCanonical.item_limit,
    Boolean(tenant_id && festivalId && settingsQuery.isSuccess),
  );

  const activePreviewMode: 'ALL' | 'LIMITED' =
    previewSource === 'draft' ? draft.rankingMode : savedCanonical.ranking_mode;
  const activePreviewLimit: number | null =
    previewSource === 'draft' ? draftParsedLimit : savedCanonical.item_limit;

  const previewAnalytics = useMemo(
    () =>
      computeDraftPreviewAnalytics({
        results: festivalResults,
        items: festivalItems,
        categories: festivalCategories,
        rankingMode: activePreviewMode,
        itemLimit: activePreviewLimit,
        generalCategoryEnabled: activeFestival?.general_category_enabled !== false,
      }),
    [
      activeFestival?.general_category_enabled,
      activePreviewLimit,
      activePreviewMode,
      festivalCategories,
      festivalItems,
      festivalResults,
    ],
  );

  const activePreviewQuery = previewSource === 'draft' ? draftPreviewQuery : livePreviewQuery;
  const previewRows = useMemo(() => {
    if (previewSource === 'draft' && draft.rankingMode === 'LIMITED' && draftParsedLimit === null) {
      return [];
    }
    return activePreviewQuery.data ?? [];
  }, [activePreviewQuery.data, draft.rankingMode, draftParsedLimit, previewSource]);

  const livePointsByOrg = useMemo(() => {
    const map = new Map<string, { rank: number; points: number }>();
    (livePreviewQuery.data ?? []).forEach((row, index) => {
      if (row.organisation_id) {
        map.set(row.organisation_id, { rank: index + 1, points: row.total_points });
      }
    });
    return map;
  }, [livePreviewQuery.data]);

  const previewTotalPoints = useMemo(
    () => previewRows.reduce((sum, row) => sum + (row.total_points || 0), 0),
    [previewRows],
  );
  const liveTotalPoints = useMemo(
    () => (livePreviewQuery.data ?? []).reduce((sum, row) => sum + (row.total_points || 0), 0),
    [livePreviewQuery.data],
  );
  const pointsDeltaVsLive = previewTotalPoints - liveTotalPoints;
  const activeCategoriesWithItems = useMemo(
    () => previewAnalytics.categories.filter((cat) => cat.includedItems > 0).length,
    [previewAnalytics.categories],
  );

  const DEFAULT_CONSOULIUM_TENANT_ID = '45a0c1a0-bda0-4806-8477-f3fd3d6dfbbe';
  const publicLeaderboardUrl =
    tenant_id && typeof window !== 'undefined'
      ? tenant_id === DEFAULT_CONSOULIUM_TENANT_ID
        ? window.location.origin + '/consoulium'
        : window.location.origin + '/leaderboard?tenant_id=' + tenant_id
      : '';

  const handleCopyPublicLink = async () => {
    if (!publicLeaderboardUrl || typeof navigator === 'undefined' || !navigator.clipboard) {
      setSaveNotice({ tone: 'error', text: 'Tenant-specific public link is not available yet.' });
      return;
    }
    try {
      await navigator.clipboard.writeText(publicLeaderboardUrl);
      setPublicLinkCopied(true);
      setTimeout(() => setPublicLinkCopied(false), 1800);
    } catch {
      setSaveNotice({ tone: 'error', text: 'Could not copy the public link.' });
    }
  };

  const handleDiscardDraft = () => {
    setDraft(createDraftFromSettings(settings ?? null));
    setSaveNotice(null);
  };

  // Single authoritative Save Gate — the ONLY path that writes to public leaderboard settings
  const handleSaveToPublic = async () => {
    if (
      !canEditSettings ||
      !isHydrated ||
      lastHydratedFestivalRef.current !== festivalId ||
      updateSettingsMutation.isPending ||
      !hasUnsavedChanges
    ) {
      return;
    }
    const errorMsg = validateLeaderboardDraft(draft);
    if (errorMsg) {
      setSaveNotice({ tone: 'error', text: errorMsg });
      return;
    }
    setSaveNotice(null);
    try {
      const payload = buildLeaderboardSettingsPayload(draft);
      const saved = await updateSettingsMutation.mutateAsync(payload);
      const nextDraft = createDraftFromSettings(saved);
      setDraft(nextDraft);
      lastHydratedFingerprintRef.current = buildSavedSettingsFingerprint(festivalId, saved);
      setSaveNotice({
        tone: 'success',
        text: 'Settings saved! Public leaderboard configuration is now updated.',
      });
    } catch (err: any) {
      setSaveNotice({
        tone: 'error',
        text: 'Error saving settings: ' + (err?.message || 'Unknown error'),
      });
    }
  };

  const { data: adminBoardRows = [], isRefetching, refetch } = useAdminLeaderboard(
    festivalId ? tenant_id : null,
    festivalId,
  );

  const latestUpdate = adminBoardRows.reduce<string | null>((latest, row) => {
    if (!row.latest_published_at) return latest;
    if (!latest || new Date(row.latest_published_at) > new Date(latest)) {
      return row.latest_published_at;
    }
    return latest;
  }, null);

  // Effective config currently being inspected inside the Preview panel
  const effectivePreviewConfig = useMemo(() => {
    if (previewSource === 'live') {
      return {
        isPublicVisible: savedCanonical.is_public_visible,
        showIndividualRankings: savedCanonical.show_individual_rankings,
        showCompetitionPointsGrades: savedCanonical.show_competition_points_grades,
        showGradeSummary: savedCanonical.show_grade_summary,
        showTimestamps: savedCanonical.show_timestamps,
        isFrozen: savedCanonical.is_frozen,
        posterEnabled: savedCanonical.poster_enabled,
        posterTopCount: savedCanonical.poster_top_count,
        certificateEnabled: savedCanonical.certificate_enabled,
        limitPublicResults: savedCanonical.limit_public_results,
        festivalName:
          savedCanonical.public_festival_name || activeFestival?.custom_name?.trim() || 'Festival',
        teamPointStatus: savedCanonical.team_point_status,
        rankingMode: savedCanonical.ranking_mode,
        itemLimit: savedCanonical.item_limit,
      };
    }
    return {
      isPublicVisible: draft.isPublicVisible,
      showIndividualRankings: draft.showIndividualRankings,
      showCompetitionPointsGrades: draft.showCompetitionPointsGrades,
      showGradeSummary: draft.showGradeSummary,
      showTimestamps: draft.showTimestamps,
      isFrozen: draft.isFrozen,
      posterEnabled: draft.posterEnabled,
      posterTopCount: draft.posterTopCount,
      certificateEnabled: draft.certificateEnabled,
      limitPublicResults: draft.limitPublicResults,
      festivalName:
        draft.publicFestivalName.trim() || activeFestival?.custom_name?.trim() || 'Festival',
      teamPointStatus: draft.teamPointStatus.trim() || null,
      rankingMode: draft.rankingMode,
      itemLimit: draftParsedLimit,
    };
  }, [activeFestival?.custom_name, draft, draftParsedLimit, previewSource, savedCanonical]);

  const useSideBySide = isWideSplitCapable && !expandPreviewFullWidth;
  const isCustomLimitSelected =
    draft.rankingMode === 'LIMITED' &&
    (draft.limitSelectionMode === 'custom' ||
      (Boolean(draft.itemLimit) && !isPresetItemLimit(draft.itemLimit)));

  return (
    <>
      {/* Top Draft vs Public Guard Banner */}
      <View
        style={[
          styles.guardStrip,
          hasUnsavedChanges ? styles.guardStripDirty : styles.guardStripClean,
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.guardTitle}>
            {hasUnsavedChanges
              ? `Draft Mode · ${changedLabels.length} Unsaved Change${changedLabels.length === 1 ? '' : 's'} (Not Public Yet)`
              : 'Synced · All Controls Match Saved Public Settings'}
          </Text>
          <Text style={styles.guardSub}>
            {hasUnsavedChanges
              ? `Changed in draft: ${changedLabels.join(', ')}. Toggling options updates Preview (Draft) only — click Save Settings at the bottom to publish.`
              : `Public status: ${savedCanonical.is_public_visible ? 'Live on Public Page' : 'Paused (Hidden from Public)'}. Toggle any control below to preview in Draft before saving.`}
          </Text>
        </View>
        <View style={styles.guardPills}>
          <View
            style={[
              styles.statusBadge,
              savedCanonical.is_public_visible ? styles.statusBadgeLive : styles.statusBadgePaused,
            ]}
          >
            <Text
              style={[
                styles.statusBadgeText,
                {
                  color: savedCanonical.is_public_visible
                    ? coreColor('#15803D', 'success')
                    : ui.colors.textMuted,
                },
              ]}
            >
              Public: {savedCanonical.is_public_visible ? 'LIVE' : 'PAUSED'}
            </Text>
          </View>
          {isWideSplitCapable && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={
                expandPreviewFullWidth
                  ? 'Switch to split workbench view'
                  : 'Expand Draft Preview to full width'
              }
              onPress={() => setExpandPreviewFullWidth((prev) => !prev)}
              style={styles.layoutToggleBtn}
            >
              {expandPreviewFullWidth ? (
                <Columns2 size={14} color={coreColor(colors.teal, 'primaryText')} />
              ) : (
                <Maximize2 size={14} color={coreColor(colors.teal, 'primaryText')} />
              )}
              <Text style={styles.layoutToggleText}>
                {expandPreviewFullWidth ? 'Split View' : 'Full-Width Preview'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View
        style={[
          styles.workbench,
          useSideBySide ? styles.workbenchDesktop : styles.workbenchStacked,
        ]}
      >
        {/* LEFT / TOP PANEL: LEADERBOARD CONTROLS (DRAFT ONLY UNTIL SAVE) */}
        <View
          style={[
            styles.controlPanel,
            useSideBySide ? styles.settingsPanelDesktop : styles.panelStacked,
          ]}
        >
          <Text style={styles.controlTitle}>Leaderboard Controls</Text>
          <Text style={styles.controlSub}>
            Configure public visibility and display rules in Draft. Nothing is sent to the public
            page until you click Save Settings below.
          </Text>

          {!canEditSettings && (
            <View style={styles.loadNotice}>
              {activeFestivalQuery.isLoading || settingsQuery.isLoading ? (
                <ActivityIndicator size="small" color={coreColor(colors.teal, 'primaryText')} />
              ) : null}
              <Text style={styles.loadNoticeText}>
                {activeFestivalQuery.isError
                  ? 'Could not load the active festival. Retry before changing settings.'
                  : settingsQuery.isError
                    ? 'Could not load saved settings. Editing is paused to avoid overwriting them with defaults.'
                    : activeFestivalQuery.isLoading || settingsQuery.isLoading
                      ? 'Loading festival and saved leaderboard settings…'
                      : !tenant_id
                        ? 'A tenant is required to manage leaderboard settings.'
                        : 'No active festival is available. Select or activate a festival before editing.'}
              </Text>
              {(activeFestivalQuery.isError || settingsQuery.isError) && (
                <TouchableOpacity
                  onPress={() =>
                    activeFestivalQuery.isError
                      ? activeFestivalQuery.refetch()
                      : settingsQuery.refetch()
                  }
                  style={styles.retryAction}
                >
                  <Text style={styles.retryActionText}>Retry</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          <View
            pointerEvents={canEditSettings && !updateSettingsMutation.isPending ? 'auto' : 'none'}
            style={
              !canEditSettings || updateSettingsMutation.isPending
                ? styles.settingsDisabled
                : undefined
            }
          >
            <View style={[styles.controlList, isDesktopControlsGrid && styles.controlListDesktop]}>
              {/* 1. Public Visibility */}
              <View style={[styles.controlRow, isDesktopControlsGrid && styles.controlRowHalf]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.controlLabel}>Public Visibility</Text>
                  <Text style={styles.controlHint}>Show leaderboard &amp; results to the public</Text>
                </View>
                <Switch
                  value={draft.isPublicVisible}
                  onValueChange={(value) => patchDraft({ isPublicVisible: value })}
                  disabled={updateSettingsMutation.isPending}
                  trackColor={{
                    false: coreColor('#CBD5E1', 'primarySoft'),
                    true: coreColor('#99F6E4', 'primarySoft'),
                  }}
                  thumbColor={draft.isPublicVisible ? colors.teal : ui.colors.surface}
                />
              </View>

              {/* 2. Tenant Public Leaderboard Link */}
              <View
                style={[
                  styles.controlRow,
                  styles.controlRowFull,
                  { flexDirection: 'column', alignItems: 'stretch' },
                ]}
              >
                <Text style={styles.controlLabel}>Tenant Public Leaderboard Link</Text>
                <Text style={styles.controlHint}>
                  Use this link so the public board always opens this tenant&apos;s festival and
                  never another tenant&apos;s data.
                </Text>
                <View style={styles.publicLinkRow}>
                  <Text numberOfLines={1} style={styles.publicLinkText}>
                    {publicLeaderboardUrl || 'Create or select a tenant first'}
                  </Text>
                  <TouchableOpacity
                    onPress={handleCopyPublicLink}
                    disabled={!publicLeaderboardUrl}
                    style={[styles.copyLinkAction, !publicLeaderboardUrl && { opacity: 0.5 }]}
                    accessibilityLabel="Copy tenant public leaderboard link"
                  >
                    <Copy size={16} color={coreColor(colors.teal, 'primaryText')} />
                    <Text style={styles.copyLinkText}>{publicLinkCopied ? 'Copied' : 'Copy'}</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* 4. Public Festival Name */}
              <View
                style={[
                  styles.controlRow,
                  isDesktopControlsGrid && styles.controlRowHalf,
                  { flexDirection: 'column', alignItems: 'stretch' },
                ]}
              >
                <View style={{ marginBottom: 8 }}>
                  <Text style={styles.controlLabel}>Public Festival Name</Text>
                  <Text style={styles.controlHint}>
                    Name shown on the public leaderboard (leave empty to use{' '}
                    {activeFestival?.custom_name
                      ? `"${activeFestival.custom_name}"`
                      : 'the active festival name'}
                    )
                  </Text>
                </View>
                <TextInput
                  value={draft.publicFestivalName}
                  onChangeText={(value) => patchDraft({ publicFestivalName: value })}
                  placeholder={activeFestival?.custom_name || 'e.g. Festival 2026'}
                  style={styles.textInput}
                  placeholderTextColor={colors.muted}
                  editable={!updateSettingsMutation.isPending}
                  maxLength={120}
                />
              </View>

              {/* 5. Official Team Point Status */}
              <View
                style={[
                  styles.controlRow,
                  isDesktopControlsGrid && styles.controlRowHalf,
                  { flexDirection: 'column', alignItems: 'stretch' },
                ]}
              >
                <View style={{ marginBottom: 8 }}>
                  <Text style={styles.controlLabel}>Official Team Point Status</Text>
                  <Text style={styles.controlHint}>
                    Banner text to show above public leaderboard (leave empty to hide)
                  </Text>
                </View>
                <TextInput
                  value={draft.teamPointStatus}
                  onChangeText={(value) => patchDraft({ teamPointStatus: value })}
                  placeholder="e.g. After 10 Results, Final Status"
                  style={styles.textInput}
                  placeholderTextColor={colors.muted}
                  editable={!updateSettingsMutation.isPending}
                />
              </View>

              {/* 6. Unit Ranking Publish Logic + Custom Number + Result Limit Sync */}
              <View
                style={[
                  styles.controlRow,
                  styles.controlRowFull,
                  { flexDirection: 'column', alignItems: 'stretch' },
                  isDesktopControlsGrid && styles.rankingRulesDesktop,
                ]}
              >
                <View style={isDesktopControlsGrid && styles.rankingRulesHeader}>
                  <Text style={styles.controlLabel}>Unit Ranking Publish Logic</Text>
                  <Text style={styles.controlHint}>
                    Limit how many published items are included in unit standings (previewed
                    immediately in Draft)
                  </Text>
                </View>

                <TouchableOpacity
                  disabled={!canEditSettings || updateSettingsMutation.isPending}
                  onPress={() =>
                    patchDraft({
                      rankingMode: 'ALL',
                      limitSelectionMode: 'preset',
                      itemLimit: '',
                    })
                  }
                  style={[
                    styles.dropdown,
                    isDesktopControlsGrid && styles.rankingOptionDesktop,
                    draft.rankingMode === 'ALL' && {
                      borderColor: colors.teal,
                      backgroundColor: ui.colors.infoSoft,
                    },
                  ]}
                >
                  <Text style={styles.dropdownValue}>All Completed Items</Text>
                </TouchableOpacity>

                {PRESET_ITEM_LIMITS.map((preset) => {
                  const selected =
                    draft.rankingMode === 'LIMITED' &&
                    draft.limitSelectionMode === 'preset' &&
                    draft.itemLimit === preset;
                  return (
                    <TouchableOpacity
                      key={preset}
                      disabled={!canEditSettings || updateSettingsMutation.isPending}
                      onPress={() =>
                        patchDraft({
                          rankingMode: 'LIMITED',
                          limitSelectionMode: 'preset',
                          itemLimit: preset,
                        })
                      }
                      style={[
                        styles.dropdown,
                        isDesktopControlsGrid && styles.rankingOptionDesktop,
                        selected && {
                          borderColor: colors.teal,
                          backgroundColor: ui.colors.infoSoft,
                        },
                      ]}
                    >
                      <Text style={styles.dropdownValue}>First {preset} Completed Items</Text>
                    </TouchableOpacity>
                  );
                })}

                <View
                  style={[
                    styles.dropdown,
                    isDesktopControlsGrid && styles.rankingOptionDesktop,
                    isCustomLimitSelected && {
                      borderColor: validationError ? ui.colors.danger : colors.teal,
                      backgroundColor: validationError
                        ? ui.colors.dangerSoft
                        : ui.colors.infoSoft,
                    },
                  ]}
                >
                  <TouchableOpacity
                    disabled={!canEditSettings || updateSettingsMutation.isPending}
                    onPress={() =>
                      patchDraft({
                        rankingMode: 'LIMITED',
                        limitSelectionMode: 'custom',
                        itemLimit:
                          draft.limitSelectionMode === 'custom' ? draft.itemLimit : '',
                      })
                    }
                    style={{ flex: 1 }}
                  >
                    <Text style={styles.dropdownValue}>Custom Number</Text>
                  </TouchableOpacity>
                  <TextInput
                    style={[
                      styles.textInput,
                      { height: 34, paddingVertical: 0, width: 88, textAlign: 'center' },
                    ]}
                    placeholder="e.g. 25"
                    placeholderTextColor={colors.muted}
                    editable={canEditSettings && !updateSettingsMutation.isPending}
                    keyboardType="numeric"
                    value={isCustomLimitSelected ? draft.itemLimit : ''}
                    onFocus={() => {
                      if (!isCustomLimitSelected) {
                        patchDraft({
                          rankingMode: 'LIMITED',
                          limitSelectionMode: 'custom',
                          itemLimit: '',
                        });
                      }
                    }}
                    onChangeText={(value) =>
                      patchDraft({
                        rankingMode: 'LIMITED',
                        limitSelectionMode: 'custom',
                        itemLimit: value,
                      })
                    }
                  />
                </View>

                {validationError && (
                  <View style={styles.validationBanner}>
                    <Text style={styles.validationText}>{validationError}</Text>
                  </View>
                )}

                <View
                  style={[
                    styles.rankingLimitSyncRow,
                    draft.limitPublicResults && styles.rankingLimitSyncRowActive,
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.controlLabel}>
                      Apply Limit to Public Results &amp; Posters
                    </Text>
                    <Text style={styles.controlHint}>
                      {draft.rankingMode === 'LIMITED' && draftParsedLimit
                        ? draft.limitPublicResults
                          ? `Draft ON: Public results, profiles & posters will only show the first ${draftParsedLimit} leaderboard items once saved.`
                          : `Draft OFF: Only unit standings are capped at ${draftParsedLimit} items; public results still show all published items.`
                        : 'Select a preset or Custom Number above to cap public results alongside the leaderboard.'}
                    </Text>
                  </View>
                  <Switch
                    value={draft.limitPublicResults}
                    onValueChange={(value) => patchDraft({ limitPublicResults: value })}
                    disabled={updateSettingsMutation.isPending}
                    trackColor={{
                      false: coreColor('#CBD5E1', 'primarySoft'),
                      true: coreColor('#99F6E4', 'primarySoft'),
                    }}
                    thumbColor={draft.limitPublicResults ? colors.teal : ui.colors.surface}
                    accessibilityLabel="Apply unit ranking item limit to public results and posters"
                  />
                </View>
              </View>

              {/* 7. Auto Refresh */}
              <View style={[styles.controlRow, isDesktopControlsGrid && styles.controlRowHalf]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.controlLabel}>Auto Refresh</Text>
                  <Text style={styles.controlHint}>Refresh rankings automatically</Text>
                </View>
                <Switch
                  value={draft.autoRefreshEnabled}
                  onValueChange={(value) => patchDraft({ autoRefreshEnabled: value })}
                  disabled={updateSettingsMutation.isPending}
                  trackColor={{
                    false: coreColor('#CBD5E1', 'primarySoft'),
                    true: coreColor('#BAE6FD', 'primarySoft'),
                  }}
                  thumbColor={draft.autoRefreshEnabled ? colors.cyan : ui.colors.surface}
                />
              </View>

              {draft.autoRefreshEnabled && (
                <TouchableOpacity
                  disabled={!canEditSettings || updateSettingsMutation.isPending}
                  onPress={() => {
                    const nextInterval =
                      draft.autoRefreshInterval === 60
                        ? 300
                        : draft.autoRefreshInterval === 300
                          ? 900
                          : 60;
                    patchDraft({ autoRefreshInterval: nextInterval });
                  }}
                  style={[styles.dropdown, isDesktopControlsGrid && styles.controlRowHalf]}
                >
                  <View>
                    <Text style={styles.controlHint}>Refresh interval</Text>
                    <Text style={styles.dropdownValue}>
                      {draft.autoRefreshInterval >= 60
                        ? `Every ${draft.autoRefreshInterval / 60} minutes`
                        : `Every ${draft.autoRefreshInterval} seconds`}
                    </Text>
                  </View>
                  <ChevronDown size={18} color={colors.muted} />
                </TouchableOpacity>
              )}

              {/* 8. Freeze Leaderboard */}
              <View style={[styles.controlRow, isDesktopControlsGrid && styles.controlRowHalf]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.controlLabel}>Freeze Leaderboard</Text>
                  <Text style={styles.controlHint}>Freeze rankings to pause movement</Text>
                </View>
                <Switch
                  value={draft.isFrozen}
                  onValueChange={(value) => patchDraft({ isFrozen: value })}
                  disabled={updateSettingsMutation.isPending}
                  trackColor={{
                    false: coreColor('#CBD5E1', 'primarySoft'),
                    true: coreColor('#FCA5A5', 'primarySoft'),
                  }}
                  thumbColor={draft.isFrozen ? coreColor('#EF4444', 'primary') : ui.colors.surface}
                />
              </View>

              {/* 9. Preview Mode */}
              <TouchableOpacity
                disabled={!canEditSettings || updateSettingsMutation.isPending}
                onPress={() =>
                  patchDraft({
                    previewVisibility: draft.previewVisibility === 'draft' ? 'public' : 'draft',
                  })
                }
                style={[styles.dropdown, isDesktopControlsGrid && styles.controlRowHalf]}
              >
                <View>
                  <Text style={styles.controlHint}>Preview Mode</Text>
                  <Text style={styles.dropdownValue}>
                    {draft.previewVisibility === 'draft' ? 'Draft Only' : 'Public Access'}
                  </Text>
                </View>
                <ChevronDown size={18} color={colors.muted} />
              </TouchableOpacity>

              {/* 10. Show Timestamps */}
              <View style={[styles.controlRow, isDesktopControlsGrid && styles.controlRowHalf]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.controlLabel}>Show Timestamps</Text>
                  <Text style={styles.controlHint}>Display latest update time</Text>
                </View>
                <Switch
                  value={draft.showTimestamps}
                  onValueChange={(value) => patchDraft({ showTimestamps: value })}
                  disabled={updateSettingsMutation.isPending}
                  trackColor={{
                    false: coreColor('#CBD5E1', 'primarySoft'),
                    true: coreColor('#99F6E4', 'primarySoft'),
                  }}
                  thumbColor={draft.showTimestamps ? colors.teal : ui.colors.surface}
                />
              </View>

              {/* 11. Grade Summary */}
              <View style={[styles.controlRow, isDesktopControlsGrid && styles.controlRowHalf]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.controlLabel}>Grade Summary</Text>
                  <Text style={styles.controlHint}>Display overall grades count</Text>
                </View>
                <Switch
                  value={draft.showGradeSummary}
                  onValueChange={(value) => patchDraft({ showGradeSummary: value })}
                  disabled={updateSettingsMutation.isPending}
                  trackColor={{
                    false: coreColor('#CBD5E1', 'primarySoft'),
                    true: coreColor('#99F6E4', 'primarySoft'),
                  }}
                  thumbColor={draft.showGradeSummary ? colors.teal : ui.colors.surface}
                />
              </View>

              {/* 12. Public Finale & Full Disclosure Controls (6 Independent Switches) */}
              <View
                style={[
                  styles.controlRow,
                  styles.controlRowFull,
                  styles.finaleDisclosureCard,
                ]}
              >
                <View style={styles.finaleDisclosureHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.controlLabel}>
                      Public Finale &amp; Full Disclosure Controls
                    </Text>
                    <Text style={styles.controlHint}>
                      Each public feature has its own independent switch. Toggle only what you want
                      to reveal, then click Save Settings below to push live.
                    </Text>
                  </View>
                  <View style={styles.finalePresetRow}>
                    <TouchableOpacity
                      disabled={!canEditSettings || updateSettingsMutation.isPending}
                      onPress={() =>
                        setDraft((current) => applyFinaleRevealPreset(current, true))
                      }
                      style={[
                        styles.finalePresetBtn,
                        styles.finalePresetBtnPrimary,
                        (!canEditSettings || updateSettingsMutation.isPending) && { opacity: 0.5 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Enable all finale disclosure controls in draft"
                    >
                      <Text style={styles.finalePresetBtnPrimaryText}>Enable All (Draft)</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={!canEditSettings || updateSettingsMutation.isPending}
                      onPress={() =>
                        setDraft((current) => applyFinaleRevealPreset(current, false))
                      }
                      style={[
                        styles.finalePresetBtn,
                        (!canEditSettings || updateSettingsMutation.isPending) && { opacity: 0.5 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Disable all finale disclosure controls in draft"
                    >
                      <Text style={styles.finalePresetBtnText}>Disable All</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.finaleSwitchesList}>
                  {/* Switch 1: Competition Grades (1st/2nd/3rd) */}
                  <View style={styles.finaleSwitchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.controlLabel}>
                        1. Competition Grades (1st / 2nd / 3rd)
                      </Text>
                      <Text style={styles.controlHint}>
                        Show A+, A, B, C grade badges on 1st, 2nd &amp; 3rd place Public Results
                      </Text>
                    </View>
                    <Switch
                      value={draft.showCompetitionGrades}
                      onValueChange={(value) =>
                        patchDraft({
                          showCompetitionGrades: value,
                          showCompetitionPointsGrades: value || draft.showCompetitionPoints,
                        })
                      }
                      disabled={updateSettingsMutation.isPending}
                      trackColor={{
                        false: coreColor('#CBD5E1', 'primarySoft'),
                        true: coreColor('#99F6E4', 'primarySoft'),
                      }}
                      thumbColor={draft.showCompetitionGrades ? colors.teal : ui.colors.surface}
                      accessibilityLabel="Toggle public competition grades for 1st, 2nd and 3rd"
                    />
                  </View>

                  {/* Switch 2: Competition Points (1st/2nd/3rd) */}
                  <View style={styles.finaleSwitchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.controlLabel}>
                        2. Competition Points (1st / 2nd / 3rd)
                      </Text>
                      <Text style={styles.controlHint}>
                        Show points awarded (+pts) on 1st, 2nd &amp; 3rd place Public Results
                      </Text>
                    </View>
                    <Switch
                      value={draft.showCompetitionPoints}
                      onValueChange={(value) =>
                        patchDraft({
                          showCompetitionPoints: value,
                          showCompetitionPointsGrades: value || draft.showCompetitionGrades,
                        })
                      }
                      disabled={updateSettingsMutation.isPending}
                      trackColor={{
                        false: coreColor('#CBD5E1', 'primarySoft'),
                        true: coreColor('#99F6E4', 'primarySoft'),
                      }}
                      thumbColor={draft.showCompetitionPoints ? colors.teal : ui.colors.surface}
                      accessibilityLabel="Toggle public competition points for 1st, 2nd and 3rd"
                    />
                  </View>

                  {/* Switch 3: All Grade Winners in Result Popup */}
                  <View style={styles.finaleSwitchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.controlLabel}>
                        3. All Grade Winners in Result Popup (Scrollable)
                      </Text>
                      <Text style={styles.controlHint}>
                        Show every non-podium participant who earned a grade inside a scrollable
                        list when opening a competition result popup
                      </Text>
                    </View>
                    <Switch
                      value={draft.showAllGradeWinners}
                      onValueChange={(value) => patchDraft({ showAllGradeWinners: value })}
                      disabled={updateSettingsMutation.isPending}
                      trackColor={{
                        false: coreColor('#CBD5E1', 'primarySoft'),
                        true: coreColor('#99F6E4', 'primarySoft'),
                      }}
                      thumbColor={draft.showAllGradeWinners ? colors.teal : ui.colors.surface}
                      accessibilityLabel="Toggle scrollable all grade winners list in result popup"
                    />
                  </View>

                  {/* Switch 4: Candidate Profile Points & All Grades */}
                  <View style={styles.finaleSwitchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.controlLabel}>
                        4. Candidate Profile Points &amp; Full Grades
                      </Text>
                      <Text style={styles.controlHint}>
                        Show Total Individual Points, earned grade summary, and per-item points &amp;
                        grades on every student&apos;s public profile
                      </Text>
                    </View>
                    <Switch
                      value={draft.showCandidatePointsGrades}
                      onValueChange={(value) => patchDraft({ showCandidatePointsGrades: value })}
                      disabled={updateSettingsMutation.isPending}
                      trackColor={{
                        false: coreColor('#CBD5E1', 'primarySoft'),
                        true: coreColor('#99F6E4', 'primarySoft'),
                      }}
                      thumbColor={draft.showCandidatePointsGrades ? colors.teal : ui.colors.surface}
                      accessibilityLabel="Toggle candidate profile points and full grades"
                    />
                  </View>

                  {/* Switch 5: Public Individual Rankings */}
                  <View style={styles.finaleSwitchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.controlLabel}>
                        5. Public Individual Rankings Page &amp; Tab
                      </Text>
                      <Text style={styles.controlHint}>
                        Show the full Individual Rankings leaderboard on /individual &amp; /standings
                        with click-to-open Candidate Profile on every student
                      </Text>
                    </View>
                    <Switch
                      value={draft.showIndividualRankings}
                      onValueChange={(value) => patchDraft({ showIndividualRankings: value })}
                      disabled={updateSettingsMutation.isPending}
                      trackColor={{
                        false: coreColor('#CBD5E1', 'primarySoft'),
                        true: coreColor('#BAE6FD', 'primarySoft'),
                      }}
                      thumbColor={draft.showIndividualRankings ? colors.cyan : ui.colors.surface}
                      accessibilityLabel="Toggle public individual rankings page and tab"
                    />
                  </View>

                  {/* Switch 6: Category Toppers (1st, 2nd, 3rd) */}
                  <View style={[styles.finaleSwitchRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.controlLabel}>
                        6. Category Toppers (1st, 2nd &amp; 3rd per Category)
                      </Text>
                      <Text style={styles.controlHint}>
                        Showcase top 1st, 2nd &amp; 3rd highest-scoring individuals in every category
                        on /individual &amp; /standings (clickable to Candidate Profile)
                      </Text>
                    </View>
                    <Switch
                      value={draft.showCategoryTopScorers}
                      onValueChange={(value) => patchDraft({ showCategoryTopScorers: value })}
                      disabled={updateSettingsMutation.isPending}
                      trackColor={{
                        false: coreColor('#CBD5E1', 'primarySoft'),
                        true: coreColor('#BAE6FD', 'primarySoft'),
                      }}
                      thumbColor={draft.showCategoryTopScorers ? colors.cyan : ui.colors.surface}
                      accessibilityLabel="Toggle category toppers 1st, 2nd and 3rd showcase"
                    />
                  </View>
                </View>
              </View>

              {/* 13. Poster Generation */}
              <View style={[styles.controlRow, isDesktopControlsGrid && styles.controlRowHalf]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.controlLabel}>Poster Generation</Text>
                  <Text style={styles.controlHint}>Allow poster downloads for units</Text>
                </View>
                <Switch
                  value={draft.posterEnabled}
                  onValueChange={(value) => patchDraft({ posterEnabled: value })}
                  disabled={updateSettingsMutation.isPending}
                  trackColor={{
                    false: coreColor('#CBD5E1', 'primarySoft'),
                    true: coreColor('#99F6E4', 'primarySoft'),
                  }}
                  thumbColor={draft.posterEnabled ? colors.teal : ui.colors.surface}
                />
              </View>

              {draft.posterEnabled && (
                <TouchableOpacity
                  disabled={!canEditSettings || updateSettingsMutation.isPending}
                  onPress={() => {
                    const nextCount =
                      draft.posterTopCount === 3 ? 5 : draft.posterTopCount === 5 ? 10 : 3;
                    patchDraft({ posterTopCount: nextCount });
                  }}
                  style={[styles.dropdown, isDesktopControlsGrid && styles.controlRowHalf]}
                >
                  <View>
                    <Text style={styles.controlHint}>Poster Top Rank Limit</Text>
                    <Text style={styles.dropdownValue}>Top {draft.posterTopCount} Units</Text>
                  </View>
                  <ChevronDown size={18} color={colors.muted} />
                </TouchableOpacity>
              )}

              {/* 14. Certificate Generation */}
              <View style={[styles.controlRow, isDesktopControlsGrid && styles.controlRowHalf]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.controlLabel}>Certificate Generation</Text>
                  <Text style={styles.controlHint}>Allow winners certificates</Text>
                </View>
                <Switch
                  value={draft.certificateEnabled}
                  onValueChange={(value) => patchDraft({ certificateEnabled: value })}
                  disabled={updateSettingsMutation.isPending}
                  trackColor={{
                    false: coreColor('#CBD5E1', 'primarySoft'),
                    true: coreColor('#99F6E4', 'primarySoft'),
                  }}
                  thumbColor={draft.certificateEnabled ? colors.teal : ui.colors.surface}
                />
              </View>
            </View>

            {/* AUTHORITATIVE BOTTOM SAVE GATE */}
            <View style={styles.actionBlock}>
              <Text style={styles.blockTitle}>Save &amp; Publish Gate</Text>

              {hasUnsavedChanges ? (
                <View style={styles.unsavedBox}>
                  <Text style={styles.unsavedTitle}>
                    {changedLabels.length} Unsaved Draft Change
                    {changedLabels.length === 1 ? '' : 's'}
                  </Text>
                  <Text style={styles.unsavedList}>{changedLabels.join(' • ')}</Text>
                  <Text style={styles.unsavedSub}>
                    None of these changes have gone to the public page. Click Save Settings below to
                    apply them publicly.
                  </Text>
                </View>
              ) : (
                <View style={styles.syncedBox}>
                  <CheckCircle2 size={15} color={coreColor('#15803D', 'success')} />
                  <Text style={styles.syncedText}>
                    No unsaved changes. Public page reflects your saved settings.
                  </Text>
                </View>
              )}

              {saveNotice && (
                <View
                  accessibilityRole="alert"
                  style={[
                    styles.noticeBox,
                    saveNotice.tone === 'error' ? styles.noticeBoxError : styles.noticeBoxSuccess,
                  ]}
                >
                  <Text
                    style={[
                      styles.noticeText,
                      {
                        color:
                          saveNotice.tone === 'error'
                            ? ui.colors.danger
                            : coreColor('#15803D', 'success'),
                      },
                    ]}
                  >
                    {saveNotice.text}
                  </Text>
                </View>
              )}

              <View style={[styles.saveButtonsRow, isMobile && { flexDirection: 'column' }]}>
                {hasUnsavedChanges && (
                  <TouchableOpacity
                    onPress={handleDiscardDraft}
                    disabled={updateSettingsMutation.isPending}
                    style={[styles.outlineAction, !isMobile && { flex: 0.9 }]}
                    accessibilityRole="button"
                    accessibilityLabel="Discard unsaved draft changes"
                  >
                    <RotateCcw size={17} color={coreColor(colors.teal, 'primaryText')} />
                    <Text style={styles.outlineActionText}>Discard Draft</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  onPress={handleSaveToPublic}
                  style={[
                    styles.primaryAction,
                    !isMobile && { flex: 1.4 },
                    (!hasUnsavedChanges || Boolean(validationError) || updateSettingsMutation.isPending) &&
                      styles.primaryActionDisabled,
                  ]}
                  disabled={
                    updateSettingsMutation.isPending ||
                    !canEditSettings ||
                    !hasUnsavedChanges ||
                    Boolean(validationError)
                  }
                  accessibilityRole="button"
                  accessibilityLabel="Save settings to public leaderboard"
                >
                  <Save size={17} color={ui.colors.onPrimary} />
                  <Text style={styles.primaryActionText}>
                    {updateSettingsMutation.isPending
                      ? 'Saving Settings...'
                      : hasUnsavedChanges
                        ? `Save Settings (${changedLabels.length})`
                        : 'Save Settings'}
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={[styles.blockTitle, { marginTop: 12 }]}>Admin Manual Actions</Text>
              <TouchableOpacity
                onPress={() => {
                  void refetch();
                  void draftPreviewQuery.refetch();
                  void livePreviewQuery.refetch();
                }}
                style={styles.outlineAction}
                disabled={isRefetching || !festivalId || !tenant_id}
              >
                <RefreshCw size={17} color={coreColor(colors.teal, 'primaryText')} />
                <Text style={styles.outlineActionText}>
                  {isRefetching ? 'Recalculating...' : 'Refresh Admin Preview Data'}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.summaryBlock}>
              <Text style={styles.blockTitle}>Saved vs Draft Status</Text>
              <View style={styles.summaryLine}>
                <Text style={styles.summaryLabel}>Saved Public Visibility</Text>
                <Text style={styles.summaryValue}>
                  {savedCanonical.is_public_visible ? 'Live on Public' : 'Paused (Hidden)'}
                </Text>
              </View>
              <View style={styles.summaryLine}>
                <Text style={styles.summaryLabel}>Draft Visibility</Text>
                <Text style={styles.summaryValue}>
                  {draft.isPublicVisible ? 'Live' : 'Paused'}
                  {draft.isPublicVisible !== savedCanonical.is_public_visible ? ' (unsaved)' : ''}
                </Text>
              </View>
              <View style={styles.summaryLine}>
                <Text style={styles.summaryLabel}>Saved Ranking Rule</Text>
                <Text style={styles.summaryValue}>
                  {savedCanonical.ranking_mode === 'LIMITED' && savedCanonical.item_limit
                    ? `First ${savedCanonical.item_limit} Items`
                    : 'All Public Items'}
                </Text>
              </View>
              <View style={styles.summaryLine}>
                <Text style={styles.summaryLabel}>Latest Result Update</Text>
                <Text style={styles.summaryValue}>{formatDateTime(latestUpdate)}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* RIGHT / BOTTOM PANEL: SPACIOUS PREVIEW (DRAFT) WORKBENCH */}
        <View
          style={[
            styles.controlPanel,
            useSideBySide ? styles.previewPanelDesktop : styles.panelStacked,
          ]}
        >
          {/* Preview Header & Draft/Live Mode Switcher */}
          <View style={styles.previewHeaderRow}>
            <View style={{ flex: 1 }}>
              <View style={styles.previewTitleRow}>
                <Eye size={18} color={coreColor(colors.teal, 'primaryText')} />
                <Text style={styles.controlTitle}>
                  {previewSource === 'draft' ? 'Preview (Draft)' : 'Live Public Snapshot'}
                </Text>
                <View
                  style={[
                    styles.previewModeBadge,
                    previewSource === 'draft' && hasUnsavedChanges
                      ? styles.previewModeBadgeDraft
                      : styles.previewModeBadgeSynced,
                  ]}
                >
                  <Text
                    style={[
                      styles.previewModeBadgeText,
                      {
                        color:
                          previewSource === 'draft' && hasUnsavedChanges
                            ? ui.colors.warning
                            : coreColor(colors.teal, 'primaryText'),
                      },
                    ]}
                  >
                    {previewSource === 'draft'
                      ? hasUnsavedChanges
                        ? 'DRAFT · UNSAVED'
                        : 'DRAFT · SYNCED'
                      : 'SAVED LIVE'}
                  </Text>
                </View>
                {activePreviewQuery.isFetching && (
                  <ActivityIndicator size="small" color={coreColor(colors.teal, 'primaryText')} />
                )}
              </View>
              <Text style={styles.previewSubtitle}>
                {previewSource === 'draft'
                  ? 'Admin-only simulation of your current toggles, category item counts, and unit standings. Public visitors do not see unsaved changes.'
                  : 'Standings and category item counts currently active in saved public settings.'}
              </Text>
            </View>

            <View style={styles.sourceSwitchGroup} accessibilityRole="tablist">
              <TouchableOpacity
                accessibilityRole="tab"
                accessibilityState={{ selected: previewSource === 'draft' }}
                onPress={() => setPreviewSource('draft')}
                style={[
                  styles.sourceSwitchBtn,
                  previewSource === 'draft' && styles.sourceSwitchBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.sourceSwitchText,
                    previewSource === 'draft' && styles.sourceSwitchTextActive,
                  ]}
                >
                  Preview (Draft)
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="tab"
                accessibilityState={{ selected: previewSource === 'live' }}
                onPress={() => setPreviewSource('live')}
                style={[
                  styles.sourceSwitchBtn,
                  previewSource === 'live' && styles.sourceSwitchBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.sourceSwitchText,
                    previewSource === 'live' && styles.sourceSwitchTextActive,
                  ]}
                >
                  Saved Live
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Simulated Public Header & Active Control Chips */}
          <View style={styles.simulatedBanner}>
            <View style={styles.simulatedBannerTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.simulatedEyebrow}>PUBLIC BOARD HEADER PREVIEW</Text>
                <Text style={styles.simulatedFestivalTitle}>
                  {effectivePreviewConfig.festivalName}
                </Text>
              </View>
              <View
                style={[
                  styles.statusBadge,
                  effectivePreviewConfig.isPublicVisible
                    ? styles.statusBadgeLive
                    : styles.statusBadgePaused,
                ]}
              >
                <Text
                  style={[
                    styles.statusBadgeText,
                    {
                      color: effectivePreviewConfig.isPublicVisible
                        ? coreColor('#15803D', 'success')
                        : ui.colors.warning,
                    },
                  ]}
                >
                  {effectivePreviewConfig.isPublicVisible
                    ? 'Visible to Public'
                    : 'Hidden on Public (Admin Preview)'}
                </Text>
              </View>
            </View>

            {effectivePreviewConfig.teamPointStatus ? (
              <View style={styles.statusBannerPreview}>
                <Text style={styles.statusBannerLabel}>OFFICIAL STATUS BANNER:</Text>
                <Text style={styles.statusBannerValue}>
                  {effectivePreviewConfig.teamPointStatus}
                </Text>
              </View>
            ) : null}

            <View style={styles.ruleChipsWrap}>
              <View style={styles.ruleChip}>
                <Text style={styles.ruleChipText}>
                  {effectivePreviewConfig.rankingMode === 'LIMITED'
                    ? `Rule: First ${effectivePreviewConfig.itemLimit ?? '?'} Items`
                    : 'Rule: All Public Items'}
                </Text>
              </View>
              <View style={styles.ruleChip}>
                <Text style={styles.ruleChipText}>
                  Results &amp; Posters Cap:{' '}
                  {effectivePreviewConfig.rankingMode === 'LIMITED' &&
                  effectivePreviewConfig.limitPublicResults
                    ? 'ON'
                    : 'OFF'}
                </Text>
              </View>
              <View style={styles.ruleChip}>
                <Text style={styles.ruleChipText}>
                  Individual: {effectivePreviewConfig.showIndividualRankings ? 'ON' : 'OFF'}
                </Text>
              </View>
              <View style={styles.ruleChip}>
                <Text style={styles.ruleChipText}>
                  Points/Grades:{' '}
                  {effectivePreviewConfig.showCompetitionPointsGrades ? 'Shown' : 'Hidden'}
                </Text>
              </View>
              <View style={styles.ruleChip}>
                <Text style={styles.ruleChipText}>
                  Grade Summary: {effectivePreviewConfig.showGradeSummary ? 'ON' : 'OFF'}
                </Text>
              </View>
              {effectivePreviewConfig.isFrozen && (
                <View style={[styles.ruleChip, { backgroundColor: ui.colors.dangerSoft }]}>
                  <Text style={[styles.ruleChipText, { color: ui.colors.danger }]}>Frozen</Text>
                </View>
              )}
              <View style={styles.ruleChip}>
                <Text style={styles.ruleChipText}>
                  Posters:{' '}
                  {effectivePreviewConfig.posterEnabled
                    ? `Top ${effectivePreviewConfig.posterTopCount}`
                    : 'OFF'}
                </Text>
              </View>
            </View>
          </View>

          {/* 4 KPI Summary Cards */}
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Included Items</Text>
              <Text style={styles.kpiValue}>
                {formatNumber(previewAnalytics.includedItemsCount)}
                <Text style={styles.kpiValueMuted}>
                  {' '}
                  / {formatNumber(previewAnalytics.totalPublicVisibleItems)}
                </Text>
              </Text>
              <Text style={styles.kpiSub}>
                {previewAnalytics.heldBackItemsCount > 0
                  ? `${previewAnalytics.heldBackItemsCount} public held back`
                  : `${previewAnalytics.totalCorePublishedItems} core published`}
              </Text>
            </View>

            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Categories</Text>
              <Text style={styles.kpiValue}>
                {formatNumber(activeCategoriesWithItems)}
                <Text style={styles.kpiValueMuted}>
                  {' '}
                  / {formatNumber(previewAnalytics.categories.length)}
                </Text>
              </Text>
              <Text style={styles.kpiSub}>With counted items</Text>
            </View>

            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Units Ranked</Text>
              <Text style={styles.kpiValue}>{formatNumber(previewRows.length)}</Text>
              <Text style={styles.kpiSub}>
                {formatNumber(previewAnalytics.includedResultsCount)} result entries
              </Text>
            </View>

            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Total Points</Text>
              <Text style={styles.kpiValue}>{formatNumber(previewTotalPoints)}</Text>
              <Text style={styles.kpiSub}>
                {previewSource === 'draft' && pointsDeltaVsLive !== 0
                  ? `${pointsDeltaVsLive > 0 ? '+' : ''}${formatNumber(pointsDeltaVsLive)} pts vs Live`
                  : 'Across ranked units'}
              </Text>
            </View>
          </View>

          {/* Preview Section Tabs */}
          <View style={styles.sectionTabsRow} accessibilityRole="tablist">
            {(
              [
                { key: 'all', label: 'All Data', icon: Layers },
                {
                  key: 'categories',
                  label: `Categories (${previewAnalytics.categories.length})`,
                  icon: ListChecks,
                },
                {
                  key: 'units',
                  label: `Unit Standings (${previewRows.length})`,
                  icon: Trophy,
                },
                {
                  key: 'items',
                  label: `Public Items (${previewAnalytics.publicItems.length})`,
                  icon: Eye,
                },
              ] as const
            ).map((tab) => {
              const IconComponent = tab.icon;
              const active = previewTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setPreviewTab(tab.key)}
                  style={[styles.sectionTabBtn, active && styles.sectionTabBtnActive]}
                >
                  <IconComponent
                    size={14}
                    color={active ? ui.colors.onPrimary : colors.muted}
                  />
                  <Text style={[styles.sectionTabText, active && styles.sectionTabTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* CATEGORY BREAKDOWN SECTION ("നിലവിൽ ഏതൊക്കെ കാറ്റഗറിയിൽ എത്ര ഉണ്ട്") */}
          {(previewTab === 'all' || previewTab === 'categories') && (
            <View style={styles.previewSectionBlock}>
              <View style={styles.sectionHeadingRow}>
                <View>
                  <Text style={styles.sectionHeadingTitle}>
                    Category Item &amp; Points Breakdown (
                    {previewSource === 'draft' ? 'Draft' : 'Live'})
                  </Text>
                  <Text style={styles.sectionHeadingSub}>
                    Current count of included items, publicly marked items, core-published items,
                    and points in each category.
                  </Text>
                </View>
              </View>

              {previewAnalytics.categories.length === 0 ? (
                <Text style={styles.previewEmpty}>No categories configured for this festival yet.</Text>
              ) : (
                <View style={styles.categoryGrid}>
                  {previewAnalytics.categories.map((cat) => {
                    const denominator = Math.max(
                      cat.publicVisibleItems,
                      cat.totalFestivalItems,
                      1,
                    );
                    const ratio = Math.min(100, Math.round((cat.includedItems / denominator) * 100));
                    return (
                      <View
                        key={cat.code}
                        style={[
                          styles.categoryStatCard,
                          cat.includedItems > 0 && styles.categoryStatCardActive,
                        ]}
                      >
                        <View style={styles.categoryCardTop}>
                          <View style={styles.categoryCodeBadge}>
                            <Text style={styles.categoryCodeText}>{cat.code}</Text>
                          </View>
                          <Text style={styles.categoryNameText} numberOfLines={1}>
                            {cat.name}
                          </Text>
                          <Text style={styles.categoryPointsText}>
                            {formatNumber(cat.includedPoints)} pts
                          </Text>
                        </View>

                        <View style={styles.categoryNumbersRow}>
                          <View>
                            <Text style={styles.categoryBigCount}>
                              {cat.includedItems}{' '}
                              <Text style={styles.categoryCountUnit}>
                                item{cat.includedItems === 1 ? '' : 's'} in draft
                              </Text>
                            </Text>
                            <Text style={styles.categoryMetaLine}>
                              Public: {cat.publicVisibleItems} • Core: {cat.corePublishedItems} •
                              Total: {cat.totalFestivalItems}
                            </Text>
                          </View>
                          <View style={{ alignItems: 'flex-end' }}>
                            <Text style={styles.categoryEntriesText}>
                              {cat.includedResultsCount} result
                              {cat.includedResultsCount === 1 ? '' : 's'}
                            </Text>
                            {cat.heldBackItems > 0 ? (
                              <View style={styles.heldBackPill}>
                                <Text style={styles.heldBackPillText}>
                                  {cat.heldBackItems} held back
                                </Text>
                              </View>
                            ) : cat.pendingAdminItems > 0 ? (
                              <Text style={styles.categoryPendingText}>
                                {cat.pendingAdminItems} not public
                              </Text>
                            ) : null}
                          </View>
                        </View>

                        <View style={styles.progressTrack}>
                          <View style={[styles.progressFill, { width: `${ratio}%` }]} />
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {/* SPACIOUS UNIT STANDINGS TABLE (DRAFT) */}
          {(previewTab === 'all' || previewTab === 'units') && (
            <View style={styles.previewSectionBlock}>
              <View style={styles.sectionHeadingRow}>
                <View>
                  <Text style={styles.sectionHeadingTitle}>
                    Unit Standings ({previewSource === 'draft' ? 'Draft Preview' : 'Saved Live'})
                  </Text>
                  <Text style={styles.sectionHeadingSub}>
                    {effectivePreviewConfig.rankingMode === 'LIMITED'
                      ? `Calculated from the first ${effectivePreviewConfig.itemLimit ?? 0} publicly published items.`
                      : 'Calculated from all publicly published items.'}
                  </Text>
                </View>
              </View>

              {previewSource === 'draft' && validationError ? (
                <Text style={styles.previewEmpty}>{validationError}</Text>
              ) : activePreviewQuery.isError ? (
                <Text style={styles.previewEmpty}>
                  Preview could not be loaded. Check leaderboard API access and retry.
                </Text>
              ) : previewRows.length === 0 ? (
                <Text style={styles.previewEmpty}>
                  No public unit standings match this configuration yet.
                </Text>
              ) : (
                <View style={styles.standingsTableWrap}>
                  {!isMobile && (
                    <View style={styles.standingsHeader}>
                      <Text style={[styles.standingsTh, { width: 58 }]}>Rank</Text>
                      <Text style={[styles.standingsTh, { flex: 1.8 }]}>Unit / Team</Text>
                      <Text style={[styles.standingsTh, { flex: 1.1 }]}>Podium (1/2/3)</Text>
                      <Text style={[styles.standingsTh, { flex: 1.4 }]}>Grades (A+/A/B/C)</Text>
                      <Text style={[styles.standingsTh, { width: 112, textAlign: 'right' }]}>
                        Points
                      </Text>
                    </View>
                  )}

                  {previewRows.map((row, index) => {
                    const rank = index + 1;
                    const liveEntry = row.organisation_id
                      ? livePointsByOrg.get(row.organisation_id)
                      : undefined;
                    const pointDiff =
                      previewSource === 'draft' && liveEntry
                        ? row.total_points - liveEntry.points
                        : 0;
                    const rankDiff =
                      previewSource === 'draft' && liveEntry ? liveEntry.rank - rank : 0;
                    const gradesVisible =
                      effectivePreviewConfig.showGradeSummary &&
                      effectivePreviewConfig.showCompetitionPointsGrades;

                    return (
                      <View
                        key={row.organisation_id ?? `${row.organisation_name}-${index}`}
                        style={[
                          styles.standingsRow,
                          isMobile && styles.standingsRowMobile,
                          rank <= 3 && styles.standingsRowTop,
                        ]}
                      >
                        <View style={[styles.standingsRankCol, !isMobile && { width: 58 }]}>
                          <View
                            style={[
                              styles.previewRank,
                              rank === 1 && styles.previewRankGold,
                              rank <= 3 && { borderWidth: 1, borderColor: colors.teal },
                            ]}
                          >
                            <Text style={styles.previewRankText}>#{rank}</Text>
                          </View>
                          {rankDiff !== 0 && (
                            <Text
                              style={[
                                styles.rankDeltaText,
                                {
                                  color:
                                    rankDiff > 0
                                      ? coreColor('#15803D', 'success')
                                      : ui.colors.danger,
                                },
                              ]}
                            >
                              {rankDiff > 0 ? `▲${rankDiff}` : `▼${Math.abs(rankDiff)}`}
                            </Text>
                          )}
                        </View>

                        <View style={{ flex: 1.8, minWidth: 140 }}>
                          <Text style={styles.previewOrgName}>{row.organisation_name}</Text>
                          <Text style={styles.standingsMeta}>
                            {row.result_count} result{row.result_count === 1 ? '' : 's'}
                            {row.grace_marks_awarded ? ` • +${row.grace_marks_awarded} grace` : ''}
                            {effectivePreviewConfig.showTimestamps && row.latest_published_at
                              ? ` • ${formatDateTime(row.latest_published_at)}`
                              : ''}
                          </Text>
                        </View>

                        <View style={[styles.podiumRow, !isMobile && { flex: 1.1 }]}>
                          <View style={styles.medalPill}>
                            <Text style={styles.medalPillText}>1st: {row.first_place_count}</Text>
                          </View>
                          <View style={styles.medalPill}>
                            <Text style={styles.medalPillText}>2nd: {row.second_place_count}</Text>
                          </View>
                          <View style={styles.medalPill}>
                            <Text style={styles.medalPillText}>3rd: {row.third_place_count}</Text>
                          </View>
                        </View>

                        <View style={[styles.gradesWrap, !isMobile && { flex: 1.4 }]}>
                          <View style={[styles.gradeChip, !gradesVisible && styles.dimmedChip]}>
                            <Text style={styles.gradeChipText}>A+ {row.grade_a_plus_count}</Text>
                          </View>
                          <View style={[styles.gradeChip, !gradesVisible && styles.dimmedChip]}>
                            <Text style={styles.gradeChipText}>A {row.grade_a_count}</Text>
                          </View>
                          <View style={[styles.gradeChip, !gradesVisible && styles.dimmedChip]}>
                            <Text style={styles.gradeChipText}>B {row.grade_b_count}</Text>
                          </View>
                          <View style={[styles.gradeChip, !gradesVisible && styles.dimmedChip]}>
                            <Text style={styles.gradeChipText}>C {row.grade_c_count}</Text>
                          </View>
                        </View>

                        <View
                          style={[
                            styles.pointsCol,
                            !isMobile && { width: 112, alignItems: 'flex-end' },
                          ]}
                        >
                          <Text style={styles.previewPoints}>
                            {formatNumber(row.total_points)} pts
                          </Text>
                          {pointDiff !== 0 && (
                            <Text
                              style={[
                                styles.pointsDeltaText,
                                {
                                  color:
                                    pointDiff > 0
                                      ? coreColor('#15803D', 'success')
                                      : ui.colors.warning,
                                },
                              ]}
                            >
                              {pointDiff > 0 ? `+${pointDiff}` : pointDiff} vs live
                            </Text>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {/* INCLUDED & HELD-BACK PUBLIC ITEMS LIST */}
          {(previewTab === 'items' ||
            (previewTab === 'all' && effectivePreviewConfig.rankingMode === 'LIMITED')) && (
            <View style={styles.previewSectionBlock}>
              <View style={styles.sectionHeadingRow}>
                <View>
                  <Text style={styles.sectionHeadingTitle}>
                    Public Items Order ({previewAnalytics.includedItemsCount} Included
                    {previewAnalytics.heldBackItemsCount > 0
                      ? ` · ${previewAnalytics.heldBackItemsCount} Held Back`
                      : ''}
                    )
                  </Text>
                  <Text style={styles.sectionHeadingSub}>
                    Ordered by earliest publication time, matching the exact public leaderboard item
                    cap rule.
                  </Text>
                </View>
              </View>

              {previewAnalytics.publicItems.length === 0 ? (
                <Text style={styles.previewEmpty}>
                  No competition items are currently marked Public in Item Results.
                </Text>
              ) : (
                <ScrollView style={styles.itemsListScroll} nestedScrollEnabled>
                  {previewAnalytics.publicItems.map((item) => (
                    <View
                      key={item.itemId}
                      style={[
                        styles.itemPreviewRow,
                        !item.includedInDraft && styles.itemPreviewRowExcluded,
                      ]}
                    >
                      <View
                        style={[
                          styles.itemOrderBadge,
                          !item.includedInDraft && styles.itemOrderBadgeExcluded,
                        ]}
                      >
                        <Text
                          style={[
                            styles.itemOrderText,
                            !item.includedInDraft && { color: colors.muted },
                          ]}
                        >
                          #{item.publishOrder}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.itemPreviewTitle} numberOfLines={1}>
                          {item.itemNameMl || item.itemName}
                          {item.itemCode ? ` (${item.itemCode})` : ''}
                        </Text>
                        <Text style={styles.itemPreviewMeta}>
                          {item.categoryCodes.join(', ')} • {item.isGroup ? 'Group' : 'Individual'}{' '}
                          • {item.resultCount} result{item.resultCount === 1 ? '' : 's'}
                        </Text>
                      </View>
                      <Text style={styles.itemPreviewPoints}>{item.totalPoints} pts</Text>
                      <View
                        style={[
                          styles.itemStatePill,
                          item.includedInDraft
                            ? styles.itemStateIncluded
                            : styles.itemStateExcluded,
                        ]}
                      >
                        <Text
                          style={[
                            styles.itemStateText,
                            {
                              color: item.includedInDraft
                                ? coreColor('#15803D', 'success')
                                : ui.colors.textMuted,
                            },
                          ]}
                        >
                          {item.includedInDraft ? 'Included' : 'Held Back'}
                        </Text>
                      </View>
                    </View>
                  ))}
                </ScrollView>
              )}
            </View>
          )}
        </View>
      </View>

      <View style={styles.infoStrip}>
        <View style={styles.infoIcon}>
          <ShieldCheck size={18} color={coreColor(colors.teal, 'primaryText')} />
        </View>
        <Text style={styles.infoText}>
          Strict Save Rule Active: Toggling switches or editing limits in Leaderboard Controls
          updates Preview (Draft) only. Public pages and snapshots update exclusively when you click
          Save Settings.
        </Text>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  guardStrip: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
  },
  guardStripClean: {
    backgroundColor: ui.colors.surface,
    borderColor: colors.border,
  },
  guardStripDirty: {
    backgroundColor: ui.colors.warningSoft,
    borderColor: ui.colors.warning,
  },
  guardTitle: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 14,
  },
  guardSub: {
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 12,
    marginTop: 2,
    lineHeight: 17,
  },
  guardPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusBadgeLive: {
    backgroundColor: ui.colors.successSoft,
    borderColor: coreColor('#BBF7D0', 'border'),
  },
  statusBadgePaused: {
    backgroundColor: ui.colors.background,
    borderColor: colors.border,
  },
  statusBadgeText: {
    fontFamily: 'Outfit_700Bold',
    fontSize: 11,
  },
  layoutToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.teal,
    backgroundColor: ui.colors.surface,
  },
  layoutToggleText: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 11,
  },
  workbench: {
    gap: 16,
    alignItems: 'flex-start',
    width: '100%',
  },
  workbenchDesktop: {
    flexDirection: 'row',
  },
  workbenchStacked: {
    flexDirection: 'column',
  },
  controlPanel: {
    width: '100%',
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    shadowColor: ui.shadow.shadowColor,
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  settingsPanelDesktop: {
    width: 'auto',
    flex: 0.95,
    minWidth: 420,
  },
  previewPanelDesktop: {
    width: 'auto',
    flex: 1.25,
    minWidth: 520,
  },
  panelStacked: {
    width: '100%',
  },
  controlTitle: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 18,
  },
  controlSub: {
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 12,
    marginTop: 3,
    marginBottom: 16,
    lineHeight: 18,
  },
  controlList: {
    marginBottom: 12,
  },
  controlListDesktop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: 10,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: ui.colors.border,
  },
  controlRowHalf: {
    width: '48%',
    minWidth: 230,
    flexGrow: 1,
    borderWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 9,
    backgroundColor: ui.colors.surface,
  },
  controlRowFull: {
    width: '100%',
  },
  rankingRulesDesktop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: ui.colors.surface,
  },
  rankingRulesHeader: {
    width: '100%',
    marginBottom: 2,
  },
  rankingOptionDesktop: {
    width: '31%',
    minWidth: 170,
    flexGrow: 1,
    marginTop: 0,
    marginBottom: 0,
  },
  validationBanner: {
    width: '100%',
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: ui.colors.dangerSoft,
    borderWidth: 1,
    borderColor: ui.colors.danger,
  },
  validationText: {
    color: ui.colors.danger,
    fontFamily: 'Outfit_600SemiBold',
    fontSize: 12,
  },
  rankingLimitSyncRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: ui.colors.background,
  },
  rankingLimitSyncRowActive: {
    borderColor: colors.teal,
    backgroundColor: ui.colors.infoSoft,
  },
  settingsDisabled: {
    opacity: 0.55,
  },
  loadNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 12,
    padding: 11,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: ui.colors.info,
    backgroundColor: ui.colors.infoSoft,
  },
  loadNoticeText: {
    flex: 1,
    color: colors.text,
    fontFamily: 'Outfit_500Medium',
    fontSize: 12,
    lineHeight: 17,
  },
  retryAction: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 9,
    backgroundColor: ui.colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  retryActionText: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 12,
  },
  controlLabel: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 13,
  },
  controlHint: {
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 11,
    marginTop: 1,
    lineHeight: 15,
  },
  dropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: 12,
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 6,
    marginBottom: 6,
  },
  dropdownValue: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 12,
    marginTop: 2,
  },
  textInput: {
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 13,
  },
  publicLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  publicLinkText: {
    flex: 1,
    minWidth: 0,
    color: colors.muted,
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontFamily: 'Outfit_400Regular',
    fontSize: 11,
  },
  copyLinkAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.teal,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  copyLinkText: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 11,
  },
  actionBlock: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 10,
  },
  blockTitle: {
    color: colors.muted,
    fontFamily: 'Outfit_700Bold',
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 1.1,
    marginBottom: 2,
  },
  unsavedBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: ui.colors.warningSoft,
    borderWidth: 1,
    borderColor: ui.colors.warning,
    gap: 4,
  },
  unsavedTitle: {
    color: ui.colors.warning,
    fontFamily: 'Outfit_700Bold',
    fontSize: 13,
  },
  unsavedList: {
    color: colors.text,
    fontFamily: 'Outfit_600SemiBold',
    fontSize: 12,
    lineHeight: 17,
  },
  unsavedSub: {
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 11,
    lineHeight: 16,
  },
  syncedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 11,
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  syncedText: {
    flex: 1,
    color: colors.muted,
    fontFamily: 'Outfit_500Medium',
    fontSize: 12,
  },
  noticeBox: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
  },
  noticeBoxSuccess: {
    backgroundColor: ui.colors.successSoft,
    borderColor: coreColor('#BBF7D0', 'border'),
  },
  noticeBoxError: {
    backgroundColor: ui.colors.dangerSoft,
    borderColor: ui.colors.danger,
  },
  noticeText: {
    fontFamily: 'Outfit_600SemiBold',
    fontSize: 12,
    lineHeight: 17,
  },
  saveButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'stretch',
  },
  primaryAction: {
    minHeight: 46,
    borderRadius: 13,
    backgroundColor: colors.teal,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    gap: 8,
    shadowColor: colors.teal,
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
  },
  primaryActionDisabled: {
    opacity: 0.5,
  },
  primaryActionText: {
    color: ui.colors.onPrimary,
    fontFamily: 'Outfit_700Bold',
    fontSize: 13,
  },
  outlineAction: {
    minHeight: 44,
    borderRadius: 13,
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    gap: 8,
  },
  outlineActionText: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 13,
  },
  summaryBlock: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 6,
  },
  summaryLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  summaryLabel: {
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 12,
  },
  summaryValue: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 12,
  },

  /* Spacious Preview (Draft) Styles */
  previewHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 14,
  },
  previewTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  previewSubtitle: {
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 12,
    marginTop: 4,
    lineHeight: 17,
  },
  previewModeBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  previewModeBadgeDraft: {
    backgroundColor: ui.colors.warningSoft,
    borderColor: ui.colors.warning,
  },
  previewModeBadgeSynced: {
    backgroundColor: ui.colors.infoSoft,
    borderColor: colors.border,
  },
  previewModeBadgeText: {
    fontFamily: 'Outfit_700Bold',
    fontSize: 10,
    letterSpacing: 0.5,
  },
  sourceSwitchGroup: {
    flexDirection: 'row',
    borderRadius: 11,
    padding: 3,
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  sourceSwitchBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  sourceSwitchBtnActive: {
    backgroundColor: colors.teal,
  },
  sourceSwitchText: {
    color: colors.muted,
    fontFamily: 'Outfit_700Bold',
    fontSize: 12,
  },
  sourceSwitchTextActive: {
    color: ui.colors.onPrimary,
  },
  simulatedBanner: {
    padding: 14,
    borderRadius: 13,
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
    marginBottom: 14,
  },
  simulatedBannerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  simulatedEyebrow: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 10,
    letterSpacing: 1,
  },
  simulatedFestivalTitle: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 16,
    marginTop: 2,
  },
  statusBannerPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: ui.colors.infoSoft,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statusBannerLabel: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 10,
  },
  statusBannerValue: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 12,
  },
  ruleChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  ruleChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: ui.colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  ruleChipText: {
    color: colors.text,
    fontFamily: 'Outfit_600SemiBold',
    fontSize: 11,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  kpiCard: {
    flexGrow: 1,
    flexBasis: 135,
    minWidth: 130,
    padding: 12,
    borderRadius: 12,
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kpiLabel: {
    color: colors.muted,
    fontFamily: 'Outfit_700Bold',
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  kpiValue: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 20,
    marginTop: 4,
  },
  kpiValueMuted: {
    color: colors.muted,
    fontFamily: 'Outfit_600SemiBold',
    fontSize: 13,
  },
  kpiSub: {
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 11,
    marginTop: 2,
  },
  sectionTabsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  sectionTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionTabBtnActive: {
    backgroundColor: colors.teal,
    borderColor: colors.teal,
  },
  sectionTabText: {
    color: colors.muted,
    fontFamily: 'Outfit_700Bold',
    fontSize: 12,
  },
  sectionTabTextActive: {
    color: ui.colors.onPrimary,
  },
  previewSectionBlock: {
    marginBottom: 16,
    padding: 14,
    borderRadius: 14,
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionHeadingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    gap: 8,
  },
  sectionHeadingTitle: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 15,
  },
  sectionHeadingSub: {
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 11,
    marginTop: 2,
    lineHeight: 16,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  categoryStatCard: {
    flexGrow: 1,
    flexBasis: 230,
    minWidth: 210,
    padding: 12,
    borderRadius: 12,
    backgroundColor: ui.colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  categoryStatCardActive: {
    borderColor: coreAlpha(coreColor('#0f766e', 'border'), 0.35),
  },
  categoryCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  categoryCodeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    backgroundColor: colors.soft,
  },
  categoryCodeText: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 11,
  },
  categoryNameText: {
    flex: 1,
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 13,
  },
  categoryPointsText: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 13,
  },
  categoryNumbersRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: 8,
  },
  categoryBigCount: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 18,
  },
  categoryCountUnit: {
    color: colors.muted,
    fontFamily: 'Outfit_500Medium',
    fontSize: 12,
  },
  categoryMetaLine: {
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 11,
    marginTop: 2,
  },
  categoryEntriesText: {
    color: colors.text,
    fontFamily: 'Outfit_600SemiBold',
    fontSize: 11,
  },
  categoryPendingText: {
    color: colors.muted,
    fontFamily: 'Outfit_500Medium',
    fontSize: 10,
    marginTop: 2,
  },
  heldBackPill: {
    marginTop: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: ui.colors.warningSoft,
  },
  heldBackPillText: {
    color: ui.colors.warning,
    fontFamily: 'Outfit_700Bold',
    fontSize: 10,
  },
  progressTrack: {
    height: 5,
    borderRadius: 999,
    backgroundColor: ui.colors.background,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: colors.teal,
  },

  standingsTableWrap: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: ui.colors.surface,
    overflow: 'hidden',
  },
  standingsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: ui.colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  standingsTh: {
    color: colors.muted,
    fontFamily: 'Outfit_700Bold',
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  standingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  standingsRowMobile: {
    flexWrap: 'wrap',
  },
  standingsRowTop: {
    backgroundColor: coreAlpha(coreColor('#0f766e', 'overlay'), 0.03),
  },
  standingsRankCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  previewRank: {
    minWidth: 36,
    height: 32,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.soft,
  },
  previewRankGold: {
    backgroundColor: ui.colors.warningSoft,
  },
  previewRankText: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 12,
  },
  rankDeltaText: {
    fontFamily: 'Outfit_700Bold',
    fontSize: 10,
  },
  previewOrgName: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 14,
  },
  standingsMeta: {
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 11,
    marginTop: 2,
  },
  podiumRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  medalPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  medalPillText: {
    color: colors.text,
    fontFamily: 'Outfit_600SemiBold',
    fontSize: 11,
  },
  gradesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  gradeChip: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    backgroundColor: colors.soft,
  },
  dimmedChip: {
    opacity: 0.4,
  },
  gradeChipText: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 11,
  },
  pointsCol: {
    justifyContent: 'center',
  },
  previewPoints: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 16,
  },
  pointsDeltaText: {
    fontFamily: 'Outfit_700Bold',
    fontSize: 10,
    marginTop: 2,
  },
  previewEmpty: {
    textAlign: 'center',
    padding: 20,
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 13,
  },

  itemsListScroll: {
    maxHeight: 360,
  },
  itemPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: ui.colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 7,
  },
  itemPreviewRowExcluded: {
    opacity: 0.65,
    backgroundColor: ui.colors.background,
  },
  itemOrderBadge: {
    minWidth: 36,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  itemOrderBadgeExcluded: {
    backgroundColor: ui.colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  itemOrderText: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 11,
  },
  itemPreviewTitle: {
    color: colors.text,
    fontFamily: 'Outfit_700Bold',
    fontSize: 13,
  },
  itemPreviewMeta: {
    color: colors.muted,
    fontFamily: 'Outfit_400Regular',
    fontSize: 11,
    marginTop: 2,
  },
  itemPreviewPoints: {
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_700Bold',
    fontSize: 12,
  },
  itemStatePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  itemStateIncluded: {
    backgroundColor: ui.colors.successSoft,
    borderColor: coreColor('#BBF7D0', 'border'),
  },
  itemStateExcluded: {
    backgroundColor: ui.colors.surface,
    borderColor: colors.border,
  },
  itemStateText: {
    fontFamily: 'Outfit_700Bold',
    fontSize: 10,
  },

  infoStrip: {
    marginTop: 20,
    padding: 16,
    borderRadius: 14,
    backgroundColor: coreAlpha(coreColor('#0f766e', 'overlay'), 0.06),
    borderWidth: 1,
    borderColor: coreAlpha(coreColor('#0f766e', 'border'), 0.12),
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  infoIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: ui.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: coreAlpha(coreColor('#0f766e', 'border'), 0.15),
  },
  infoText: {
    flex: 1,
    color: coreColor(colors.teal, 'primaryText'),
    fontFamily: 'Outfit_500Medium',
    fontSize: 12,
    lineHeight: 18,
  },
  finaleDisclosureCard: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 14,
    padding: 16,
    borderRadius: 16,
    backgroundColor: ui.colors.background,
    borderWidth: 1,
    borderColor: ui.colors.border,
  },
  finaleDisclosureHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: ui.colors.border,
  },
  finalePresetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  finalePresetBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: ui.colors.surface,
    borderWidth: 1,
    borderColor: ui.colors.border,
  },
  finalePresetBtnPrimary: {
    backgroundColor: ui.colors.primary,
    borderColor: ui.colors.primary,
  },
  finalePresetBtnPrimaryText: {
    color: ui.colors.surface,
    fontFamily: 'Outfit_600SemiBold',
    fontSize: 12,
  },
  finalePresetBtnText: {
    color: colors.text,
    fontFamily: 'Outfit_600SemiBold',
    fontSize: 12,
  },
  finaleSwitchesList: {
    gap: 0,
  },
  finaleSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: ui.colors.border,
  },
});
