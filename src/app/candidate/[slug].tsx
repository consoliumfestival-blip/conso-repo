import React, { useEffect, useMemo, useState } from 'react';
import Head from 'expo-router/head';
import {
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Building2,
  ChevronDown,
  ChevronUp,
  Hash,
  LogOut,
  Medal,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserRound,
  XCircle,
} from 'lucide-react-native';
import { usePublicCandidateProfile } from '../../core/hooks/useParticipants';
import {
  FestivalAccentBar,
  getPublicRankBadgeStyle,
  PUBLIC_GLASS_THEME,
  PublicGlassBackdrop,
  webGlassSurface,
  webPrimaryGradient,
} from '../../components/publicLanding/PublicGlassBackdrop';
import {
  DEFAULT_PUBLIC_TENANT_ID,
  LEGACY_PUBLIC_TENANT_ALIAS,
  PublicFestivalMenu,
  navigateBackFromCandidateProfile,
} from '../../components/publicLanding/PublicFestivalMenu';
import { CandidateAppBanner, CandidateStandaloneLogin } from '../../components/publicLanding/CandidateAppControls';
import {
  clearPinnedCandidate,
  disableCandidatePushNotifications,
  isCandidateLoggedOut,
  isCandidateStandaloneMode,
  readPinnedCandidate,
  updateCandidateManifestMetadata,
  writePinnedCandidate,
} from '../../core/utils/candidateWebPush';
import { sortCandidatePublishedResults } from '../../core/utils/candidateResultSort';
import { resolveCandidateTeamTheme } from '../../core/utils/candidateTeamTheme';

const nativeFont = (fontFamily: string) => ({ fontFamily });

const premiumCardShadow = (accentRgb?: string | null) =>
  Platform.OS === 'web'
    ? ({
        backdropFilter: 'blur(22px) saturate(1.3)',
        WebkitBackdropFilter: 'blur(22px) saturate(1.3)',
        boxShadow: accentRgb
          ? `0 22px 48px -22px rgba(${accentRgb}, 0.24), 0 12px 28px -16px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.05), inset 0 1px 0 rgba(255, 255, 255, 1)`
          : '0 20px 44px -22px rgba(15, 23, 42, 0.18), 0 8px 20px -10px rgba(15, 23, 42, 0.08), 0 2px 6px rgba(15, 23, 42, 0.04), inset 0 1px 0 rgba(255, 255, 255, 1)',
      } as any)
    : {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.10,
        shadowRadius: 20,
        elevation: 6,
      };

const formatDate = (value: string | null) => {
  if (!value) return 'Published';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
};

export default function PublicCandidateProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const slug = Array.isArray(params.slug) ? params.slug[0] : params.slug;
  const routeTenant = Array.isArray(params.tenant_id) ? params.tenant_id[0] : params.tenant_id;
  const festivalId = Array.isArray(params.festival_id) ? params.festival_id[0] : params.festival_id;
  const installedPortalParam = Array.isArray(params.installedPortal)
    ? params.installedPortal[0]
    : params.installedPortal;
  const effectiveTenantId =
    routeTenant && routeTenant !== LEGACY_PUBLIC_TENANT_ALIAS
      ? routeTenant
      : DEFAULT_PUBLIC_TENANT_ID;
  const isStandalone = isCandidateStandaloneMode(installedPortalParam);
  const [loggedOutInApp, setLoggedOutInApp] = useState(() => isStandalone && isCandidateLoggedOut());
  const [mobileParticipatedOpen, setMobileParticipatedOpen] = useState(false);
  const [mobileResultsOpen, setMobileResultsOpen] = useState(false);
  const { width } = useWindowDimensions();
  const isDesktop = (width || 0) >= 1024;
  const isTablet = (width || 0) >= 640;
  const isMobile = (width || 0) < 640;

  const handleBack = () =>
    navigateBackFromCandidateProfile(router, {
      tenantId: routeTenant,
      festivalId,
    });

  const handleLogout = () => {
    void disableCandidatePushNotifications();
    clearPinnedCandidate();
    setLoggedOutInApp(true);
  };

  const handleSwitchCandidate = (nextSlug: string, nextName: string) => {
    writePinnedCandidate({
      slug: nextSlug,
      name: nextName,
      tenant_id: routeTenant || null,
      festival_id: festivalId || null,
    });
    setLoggedOutInApp(false);
    router.replace({
      pathname: '/candidate/[slug]',
      params: {
        slug: nextSlug,
        installedPortal: 'candidate',
        ...(routeTenant ? { tenant_id: routeTenant } : {}),
        ...(festivalId ? { festival_id: festivalId } : {}),
      },
    } as any);
  };

  const profileQuery = usePublicCandidateProfile(slug);
  const candidate = profileQuery.data;

  useEffect(() => {
    if (!slug) return;
    updateCandidateManifestMetadata({
      slug,
      name: candidate?.profile?.name || null,
      tenantId: routeTenant || null,
      festivalId: festivalId || null,
    });
    if (candidate?.profile && !isCandidateLoggedOut()) {
      writePinnedCandidate({
        slug: candidate.profile.slug,
        name: candidate.profile.name,
        tenant_id: routeTenant || null,
        festival_id: festivalId || null,
      });
    }
  }, [slug, candidate?.profile, routeTenant, festivalId]);

  useEffect(() => {
    if (!isStandalone || loggedOutInApp) return;
    const pinned = readPinnedCandidate();
    if (pinned && pinned.slug && pinned.slug !== slug) {
      router.replace({
        pathname: '/candidate/[slug]',
        params: {
          slug: pinned.slug,
          installedPortal: 'candidate',
          ...(pinned.tenant_id ? { tenant_id: pinned.tenant_id } : {}),
          ...(pinned.festival_id ? { festival_id: pinned.festival_id } : {}),
        },
      } as any);
      return;
    }
    if (!pinned && candidate?.profile) {
      writePinnedCandidate({
        slug: candidate.profile.slug,
        name: candidate.profile.name,
        tenant_id: routeTenant || null,
        festival_id: festivalId || null,
      });
    }
  }, [isStandalone, loggedOutInApp, slug, candidate?.profile, routeTenant, festivalId, router]);

  const cancelledItems = useMemo(() => {
    const items = candidate?.participated_items ?? [];
    if (items.length === 0) return [];
    const hasExplicitFlag = items.some((item) => typeof item.checkin_cancelled === 'boolean');
    if (hasExplicitFlag) {
      return items.filter((item) => item.checkin_cancelled === true);
    }
    const results = candidate?.published_results ?? [];
    if (results.length === 0) return [];
    const publishedKeys = new Set(
      results.map((r) => r.item_id || `${r.item_name}|${r.item_name_ml}`)
    );
    return items.filter((item) => {
      const key = item.item_id || `${item.item_name}|${item.item_name_ml}`;
      return !publishedKeys.has(key);
    });
  }, [candidate]);

  const stats = useMemo(() => {
    const results = candidate?.published_results ?? [];
    return [
      {
        id: 'items',
        label: 'Participated Items',
        value: `${candidate?.participated_items.length ?? 0}`,
        icon: BookOpen,
        tone: PUBLIC_GLASS_THEME.greenText,
        bg: PUBLIC_GLASS_THEME.greenSoft,
        border: PUBLIC_GLASS_THEME.greenBorder,
        cardGradient: 'linear-gradient(135deg, rgba(16, 185, 129, 0.13), rgba(255, 255, 255, 0.80))',
      },
      {
        id: 'results',
        label: 'Published Results',
        value: `${results.length}`,
        icon: ShieldCheck,
        tone: PUBLIC_GLASS_THEME.blueText,
        bg: PUBLIC_GLASS_THEME.blueSoft,
        border: PUBLIC_GLASS_THEME.blueBorder,
        cardGradient: 'linear-gradient(135deg, rgba(37, 99, 235, 0.13), rgba(255, 255, 255, 0.80))',
      },
      {
        id: 'first',
        label: '1st Place',
        value: `${results.filter((result) => result.rank === 1).length}`,
        icon: Trophy,
        tone: '#B45309',
        bg: 'rgba(245, 158, 11, 0.15)',
        border: 'rgba(245, 158, 11, 0.42)',
        cardGradient: 'linear-gradient(135deg, #FEF3C7, rgba(255, 255, 255, 0.84))',
      },
      {
        id: 'second',
        label: '2nd Place',
        value: `${results.filter((result) => result.rank === 2).length}`,
        icon: Medal,
        tone: '#475569',
        bg: 'rgba(148, 163, 184, 0.20)',
        border: 'rgba(100, 116, 139, 0.36)',
        cardGradient: 'linear-gradient(135deg, #E2E8F0, rgba(255, 255, 255, 0.86))',
      },
      {
        id: 'third',
        label: '3rd Place',
        value: `${results.filter((result) => result.rank === 3).length}`,
        icon: Award,
        tone: '#C2410C',
        bg: 'rgba(234, 88, 12, 0.14)',
        border: 'rgba(234, 88, 12, 0.34)',
        cardGradient: 'linear-gradient(135deg, #FFEDD5, rgba(255, 255, 255, 0.84))',
      },
    ];
  }, [candidate]);

  const scoreDisclosure = useMemo(() => {
    const enabled = candidate?.show_candidate_points_grades === true;
    const results = candidate?.published_results ?? [];
    if (!enabled) {
      return { enabled: false, individualPoints: 0, hasGroupResults: false, gradeCounts: [] as { grade: string; count: number }[] };
    }
    let individualPoints = 0;
    let hasGroupResults = false;
    const counts: Record<string, number> = { 'A+': 0, A: 0, B: 0, C: 0 };
    for (const result of results) {
      if (result.is_group) {
        hasGroupResults = true;
      } else {
        individualPoints += Number(result.points_awarded ?? 0);
      }
      const g = String(result.grade || '').trim().toUpperCase();
      if (g && g in counts) counts[g] += 1;
    }
    const gradeCounts = (['A+', 'A', 'B', 'C'] as const)
      .filter((g) => counts[g] > 0)
      .map((g) => ({ grade: g, count: counts[g] }));
    return { enabled: true, individualPoints, hasGroupResults, gradeCounts };
  }, [candidate]);

  const sortedPublishedResults = useMemo(
    () => sortCandidatePublishedResults(candidate?.published_results),
    [candidate?.published_results],
  );

  const teamTheme = useMemo(
    () => resolveCandidateTeamTheme(candidate?.profile?.organisation_name),
    [candidate?.profile?.organisation_name],
  );

  if (isStandalone && loggedOutInApp) {
    return (
      <CandidateStandaloneLogin
        tenantId={effectiveTenantId}
        festivalId={festivalId}
        onSelectCandidate={handleSwitchCandidate}
      />
    );
  }

  if (profileQuery.isLoading) {
    return (
      <PublicGlassBackdrop>
        <Head>
          <title>Candidate Profile · Consoulium 2k26</title>
        </Head>
        <View style={styles.gradientBgCenter}>
          <View style={[styles.stateCard, webGlassSurface(18), { minWidth: 280 }]}>
            <FestivalAccentBar height={5} />
            <View style={styles.stateCardBody}>
              <ActivityIndicator color={PUBLIC_GLASS_THEME.blue} size="large" />
              <Text style={styles.centerText}>Loading candidate profile...</Text>
            </View>
          </View>
        </View>
      </PublicGlassBackdrop>
    );
  }

  if (profileQuery.isError || !candidate?.profile) {
    const isLoadError = profileQuery.isError;
    return (
      <PublicGlassBackdrop>
        <Head>
          <title>{isLoadError ? 'Could Not Load Profile' : 'Profile Not Available'} · Consoulium 2k26</title>
        </Head>
        <View style={styles.gradientBgCenter}>
          <View style={[styles.stateCard, webGlassSurface(18), styles.emptyStateCard]}>
            <FestivalAccentBar height={5} />
            <View style={styles.stateCardBody}>
              <View style={styles.emptyIcon}>
                <UserRound size={30} color={PUBLIC_GLASS_THEME.blue} />
              </View>
              <Text style={styles.emptyTitle}>
                {isLoadError ? 'Could not load candidate profile' : 'Profile not available'}
              </Text>
              <Text style={styles.emptyMessage}>
                {isLoadError
                  ? 'Please check your connection and try again.'
                  : 'This candidate profile may be disabled or not published for public viewing.'}
              </Text>
              <View style={styles.emptyActionsRow}>
                {isLoadError ? (
                  <TouchableOpacity onPress={() => void profileQuery.refetch()} style={[styles.backButton, webPrimaryGradient]}>
                    <Text style={styles.backButtonText}>Try again</Text>
                  </TouchableOpacity>
                ) : null}
                {isStandalone ? (
                  <TouchableOpacity
                    onPress={handleLogout}
                    style={[isLoadError ? styles.secondaryActionButton : styles.backButton, !isLoadError && webPrimaryGradient]}
                  >
                    <LogOut size={16} color={isLoadError ? PUBLIC_GLASS_THEME.redText : '#FFFFFF'} />
                    <Text style={isLoadError ? styles.logoutButtonText : styles.backButtonText}>Log out</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    onPress={handleBack}
                    style={[isLoadError ? styles.secondaryActionButton : styles.backButton, !isLoadError && webPrimaryGradient]}
                  >
                    <ArrowLeft size={16} color={isLoadError ? PUBLIC_GLASS_THEME.ink : '#FFFFFF'} />
                    <Text style={isLoadError ? styles.topBackText : styles.backButtonText}>Go back</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>
        </View>
        {!isStandalone ? (
          <PublicFestivalMenu currentId="candidate-profile" tenantId={routeTenant} festivalId={festivalId} />
        ) : null}
      </PublicGlassBackdrop>
    );
  }

  const { profile, participated_items } = candidate;

  return (
    <PublicGlassBackdrop teamColorRgb={teamTheme?.rgb}>
      <Head>
        <title>{profile.name} · Consoulium 2k26</title>
      </Head>
      <ScrollView
        showsVerticalScrollIndicator={false}
        className="no-scrollbar"
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          isDesktop && styles.contentDesktop,
          isMobile && styles.contentMobile,
        ]}
      >
        <View style={styles.topNavRow}>
          {isStandalone ? (
            <View style={[styles.brandPill, premiumCardShadow()]}>
              <Image source={require('@/assets/images/consolium-crest.png')} resizeMode="contain" accessibilityLabel="Consolium logo" style={styles.brandLogo} />
              <Text style={styles.brandLabel}>CONSOULIUM 2K26</Text>
            </View>
          ) : (
            <TouchableOpacity onPress={handleBack} style={[styles.topBack, premiumCardShadow()]}>
              <ArrowLeft size={16} color={PUBLIC_GLASS_THEME.ink} />
              <Text style={styles.topBackText}>Back to Portal</Text>
            </TouchableOpacity>
          )}
          {isStandalone ? (
            <TouchableOpacity onPress={handleLogout} style={[styles.logoutButton, premiumCardShadow()]}>
              <LogOut size={15} color={PUBLIC_GLASS_THEME.redText} />
              <Text style={styles.logoutButtonText}>Log out</Text>
            </TouchableOpacity>
          ) : (
            <View style={[styles.brandPill, premiumCardShadow()]}>
              <Image source={require('@/assets/images/consolium-crest.png')} resizeMode="contain" accessibilityLabel="Consolium logo" style={styles.brandLogo} />
              <Text style={styles.brandLabel}>CONSOULIUM 2K26</Text>
            </View>
          )}
        </View>

        <View
          style={[
            styles.hero,
            premiumCardShadow(teamTheme?.rgb),
            teamTheme
              ? {
                  borderColor: teamTheme.softBorder,
                  backgroundColor: 'rgba(255, 255, 255, 0.92)',
                  ...(Platform.OS === 'web'
                    ? {
                        backgroundImage: `linear-gradient(135deg, rgba(255, 255, 255, 0.97) 0%, rgba(255, 255, 255, 0.90) 58%, rgba(${teamTheme.rgb}, 0.08) 100%)`,
                      } as any
                    : {}),
                }
              : null,
          ]}
        >
          <FestivalAccentBar height={4} />
          <View style={[styles.heroBody, isDesktop && styles.heroBodyDesktop]}>
            <View style={styles.heroMain}>
              <Text style={[styles.name, isMobile && styles.nameMobile]}>{profile.name}</Text>
              {profile.category_code || profile.organisation_name || profile.chest_number ? (
                <View style={styles.metaRow}>
                  {profile.chest_number ? (
                    <View style={styles.metaPill}>
                      <Hash size={13} color={PUBLIC_GLASS_THEME.blueText} />
                      <Text style={styles.metaPillText}>{profile.chest_number}</Text>
                    </View>
                  ) : null}
                  {profile.category_code ? (
                    <View style={styles.metaPill}>
                      <Award size={14} color={PUBLIC_GLASS_THEME.blueText} />
                      <Text style={styles.metaPillText}>{profile.category_code}</Text>
                    </View>
                  ) : null}
                  {profile.organisation_name ? (
                    <View
                      style={[
                        styles.metaPillUnit,
                        teamTheme
                          ? { backgroundColor: teamTheme.softBg, borderColor: teamTheme.softBorder }
                          : null,
                      ]}
                    >
                      <Building2 size={14} color={teamTheme ? teamTheme.inkText : PUBLIC_GLASS_THEME.amberText} />
                      <Text
                        style={[
                          styles.metaPillUnitText,
                          teamTheme ? { color: teamTheme.inkText } : null,
                        ]}
                        numberOfLines={1}
                      >
                        {profile.organisation_name}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              {profile.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
            </View>
          </View>
        </View>

        <CandidateAppBanner
          slug={slug || profile.slug}
          candidateName={profile.name}
          tenantId={effectiveTenantId}
          festivalId={festivalId}
          isStandalone={isStandalone}
        />

        {scoreDisclosure.enabled ? (
          <View style={[styles.scoreSummaryCard, premiumCardShadow()]}>
            <View style={styles.scoreSummaryLeft}>
              <View style={styles.scoreSummaryIcon}>
                <Sparkles size={19} color={PUBLIC_GLASS_THEME.blueText} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.scoreSummaryEyebrow}>Individual Points</Text>
                <View style={styles.scoreSummaryValueRow}>
                  <Text style={styles.scoreSummaryValue}>{scoreDisclosure.individualPoints}</Text>
                  <Text style={styles.scoreSummaryUnit}>pts</Text>
                </View>
                {scoreDisclosure.hasGroupResults ? (
                  <Text style={styles.scoreSummaryHint}>
                    Individual events only · Group event points count toward team totals
                  </Text>
                ) : null}
              </View>
            </View>
            {scoreDisclosure.gradeCounts.length > 0 ? (
              <View style={styles.scoreSummaryGrades}>
                <Text style={styles.scoreSummaryGradesLabel}>Grades Earned</Text>
                <View style={styles.scoreSummaryGradesRow}>
                  {scoreDisclosure.gradeCounts.map((entry) => (
                    <View key={entry.grade} style={styles.gradeSummaryChip}>
                      <Text style={styles.gradeSummaryChipText}>
                        {entry.count}× {entry.grade}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={isDesktop ? styles.statsGrid : styles.statsStackMobile}>
          {isDesktop ? (
            stats.map((stat) => {
              const Icon = stat.icon;
              return (
                <View
                  key={stat.id}
                  style={[
                    styles.statCard,
                    styles.statCardDesktop,
                    premiumCardShadow(),
                    {
                      backgroundColor: 'rgba(255, 255, 255, 0.92)',
                      borderColor: stat.border,
                      ...(Platform.OS === 'web' ? { backgroundImage: stat.cardGradient } as any : {}),
                    },
                  ]}
                >
                  <View style={styles.statTop}>
                    <View style={[styles.statIcon, { backgroundColor: stat.bg, borderColor: stat.border }]}>
                      <Icon size={19} color={stat.tone} />
                    </View>
                    <Text style={styles.statValue}>{stat.value}</Text>
                  </View>
                  <Text style={styles.statLabel}>{stat.label}</Text>
                </View>
              );
            })
          ) : (
            <>
              <View style={styles.statsRowMobile}>
                {stats.slice(0, 2).map((stat) => {
                  const Icon = stat.icon;
                  return (
                    <View
                      key={stat.id}
                      style={[
                        styles.statCard,
                        styles.statCardMobileHalf,
                        premiumCardShadow(),
                        {
                          backgroundColor: 'rgba(255, 255, 255, 0.92)',
                          borderColor: stat.border,
                          ...(Platform.OS === 'web' ? { backgroundImage: stat.cardGradient } as any : {}),
                        },
                      ]}
                    >
                      <View style={styles.statTop}>
                        <View style={[styles.statIcon, { backgroundColor: stat.bg, borderColor: stat.border }]}>
                          <Icon size={18} color={stat.tone} />
                        </View>
                        <Text style={styles.statValue}>{stat.value}</Text>
                      </View>
                      <Text style={styles.statLabel} numberOfLines={2}>{stat.label}</Text>
                    </View>
                  );
                })}
              </View>
              <View style={styles.statsRowMobile}>
                {stats.slice(2).map((stat) => {
                  const Icon = stat.icon;
                  return (
                    <View
                      key={stat.id}
                      style={[
                        styles.statCard,
                        styles.statCardMobileThird,
                        premiumCardShadow(),
                        {
                          backgroundColor: 'rgba(255, 255, 255, 0.92)',
                          borderColor: stat.border,
                          ...(Platform.OS === 'web' ? { backgroundImage: stat.cardGradient } as any : {}),
                        },
                      ]}
                    >
                      <View style={styles.statTop}>
                        <View style={[styles.statIcon, styles.statIconSmall, { backgroundColor: stat.bg, borderColor: stat.border }]}>
                          <Icon size={16} color={stat.tone} />
                        </View>
                        <Text style={[styles.statValue, styles.statValueSmall]}>{stat.value}</Text>
                      </View>
                      <Text style={styles.statLabel} numberOfLines={1}>{stat.label}</Text>
                    </View>
                  );
                })}
              </View>
            </>
          )}
        </View>

        <View style={[styles.sections, isDesktop && styles.sectionsDesktop]}>
          <View
            style={[
              styles.sectionCard,
              styles.sectionCardGreen,
              premiumCardShadow(),
              isDesktop ? { flex: 1 } : styles.sectionCardFull,
              !isDesktop && !mobileParticipatedOpen && styles.sectionCardShrunk,
            ]}
          >
            {isDesktop ? (
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Participated Items</Text>
                <View style={styles.sectionCountPill}>
                  <Text style={styles.sectionCountText}>{participated_items.length}</Text>
                </View>
              </View>
            ) : (
              <TouchableOpacity
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityState={{ expanded: mobileParticipatedOpen }}
                onPress={() => setMobileParticipatedOpen((prev) => !prev)}
                style={[styles.sectionHeader, !mobileParticipatedOpen && styles.sectionHeaderShrunk]}
              >
                <View style={styles.sectionHeaderLeft}>
                  <View style={[styles.compactRowIcon, { backgroundColor: PUBLIC_GLASS_THEME.greenSoft, borderColor: PUBLIC_GLASS_THEME.greenBorder }]}>
                    <BookOpen size={16} color={PUBLIC_GLASS_THEME.greenText} />
                  </View>
                  <Text style={styles.sectionTitle}>Participated Items</Text>
                </View>
                <View style={styles.sectionHeaderRight}>
                  <View style={styles.sectionCountPill}>
                    <Text style={styles.sectionCountText}>{participated_items.length}</Text>
                  </View>
                  <View style={styles.collapsePill}>
                    {mobileParticipatedOpen ? (
                      <ChevronUp size={15} color={PUBLIC_GLASS_THEME.inkMuted} />
                    ) : (
                      <ChevronDown size={15} color={PUBLIC_GLASS_THEME.inkMuted} />
                    )}
                  </View>
                </View>
              </TouchableOpacity>
            )}

            {(isDesktop || mobileParticipatedOpen) ? (
              participated_items.length === 0 ? (
                <Text style={styles.emptySectionText}>No public participation entries are available.</Text>
              ) : (
                participated_items.map((item, idx) => (
                  <View
                    key={item.registration_id}
                    style={[styles.itemRow, idx === 0 && styles.rowFirst]}
                  >
                    <View style={[styles.itemIcon, { backgroundColor: PUBLIC_GLASS_THEME.greenSoft, borderColor: PUBLIC_GLASS_THEME.greenBorder }]}>
                      <BookOpen size={16} color={PUBLIC_GLASS_THEME.greenText} />
                    </View>
                    <View style={styles.itemMain}>
                      <Text style={styles.itemName} numberOfLines={2}>
                        {item.item_name_ml || item.item_name}
                      </Text>
                      <Text style={styles.itemMeta}>
                        {item.entry_kind === 'general_team'
                          ? `General group · Chest ${item.entry_chest_number || '—'} · Team points only`
                          : `${(item.category_codes || []).join(' / ') || 'General'} · ${item.participation_type}`}
                      </Text>
                    </View>
                  </View>
                ))
              )
            ) : null}
          </View>

          <View
            style={[
              styles.sectionCard,
              styles.sectionCardPurple,
              premiumCardShadow(),
              isDesktop ? { flex: 1 } : styles.sectionCardFull,
              !isDesktop && !mobileResultsOpen && styles.sectionCardShrunk,
            ]}
          >
            {isDesktop ? (
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Published Results</Text>
                <View style={styles.sectionCountPill}>
                  <Text style={styles.sectionCountText}>{sortedPublishedResults.length}</Text>
                </View>
              </View>
            ) : (
              <TouchableOpacity
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityState={{ expanded: mobileResultsOpen }}
                onPress={() => setMobileResultsOpen((prev) => !prev)}
                style={[styles.sectionHeader, !mobileResultsOpen && styles.sectionHeaderShrunk]}
              >
                <View style={styles.sectionHeaderLeft}>
                  <View style={[styles.compactRowIcon, { backgroundColor: PUBLIC_GLASS_THEME.purpleSoft, borderColor: PUBLIC_GLASS_THEME.purpleBorder }]}>
                    <ShieldCheck size={16} color={PUBLIC_GLASS_THEME.purpleText} />
                  </View>
                  <Text style={styles.sectionTitle}>Published Results</Text>
                </View>
                <View style={styles.sectionHeaderRight}>
                  <View style={styles.sectionCountPill}>
                    <Text style={styles.sectionCountText}>{sortedPublishedResults.length}</Text>
                  </View>
                  <View style={styles.collapsePill}>
                    {mobileResultsOpen ? (
                      <ChevronUp size={15} color={PUBLIC_GLASS_THEME.inkMuted} />
                    ) : (
                      <ChevronDown size={15} color={PUBLIC_GLASS_THEME.inkMuted} />
                    )}
                  </View>
                </View>
              </TouchableOpacity>
            )}

            {(isDesktop || mobileResultsOpen) ? (
              sortedPublishedResults.length === 0 ? (
                <Text style={styles.emptySectionText}>No public-visible results are published yet.</Text>
              ) : (
                sortedPublishedResults.map((result, idx) => {
                  const rankVisual = getPublicRankBadgeStyle(result.rank);
                  const pts = Number(result.points_awarded ?? 0);
                  return (
                    <View
                      key={result.result_id}
                      style={[styles.resultRow, idx === 0 && styles.rowFirst]}
                    >
                      <View style={[styles.rankBadge, rankVisual.bg as any, { borderColor: rankVisual.borderColor }]}>
                        <Text style={[styles.rankText, { color: rankVisual.textColor }]}>{result.rank ?? '–'}</Text>
                      </View>
                      <View style={styles.itemMain}>
                        <Text style={styles.itemName} numberOfLines={2}>
                          {result.item_name_ml || result.item_name}
                        </Text>
                        <Text style={styles.itemMeta} numberOfLines={1}>
                          {result.is_group
                            ? `Group · Team Points · ${formatDate(result.published_at)}`
                            : formatDate(result.published_at)}
                        </Text>
                      </View>
                      {scoreDisclosure.enabled && (result.grade || pts > 0 || result.is_group) ? (
                        <View style={styles.resultBadgesCol}>
                          {result.grade ? (
                            <View style={styles.gradePill}>
                              <Text style={styles.gradePillText}>Grade {result.grade}</Text>
                            </View>
                          ) : null}
                          {result.is_group ? (
                            <View style={styles.groupTeamPill}>
                              <Text style={styles.groupTeamPillText}>
                                {pts > 0 ? `+${pts} team` : 'Group'}
                              </Text>
                            </View>
                          ) : pts > 0 ? (
                            <View style={styles.pointsPill}>
                              <Text style={styles.pointsPillText}>+{pts} pts</Text>
                            </View>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  );
                })
              )
            ) : null}
          </View>

          {cancelledItems.length > 0 ? (
            <View style={[styles.sectionCard, styles.sectionCardRed, webGlassSurface(18), isDesktop ? { flex: 1 } : styles.sectionCardFull]}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Cancelled Items</Text>
                <View style={styles.sectionCountPill}>
                  <Text style={styles.sectionCountText}>{cancelledItems.length}</Text>
                </View>
              </View>
              <Text style={styles.sectionNote}>
                Registered items that were cancelled or not participated in.
              </Text>
              {cancelledItems.map((item, idx) => (
                <View
                  key={item.registration_id}
                  style={[styles.itemRow, idx === 0 && styles.rowFirst]}
                >
                  <View style={[styles.itemIcon, { backgroundColor: PUBLIC_GLASS_THEME.redSoft, borderColor: PUBLIC_GLASS_THEME.redBorder }]}>
                    <XCircle size={16} color={PUBLIC_GLASS_THEME.redText} />
                  </View>
                  <View style={styles.itemMain}>
                    <Text style={styles.itemName} numberOfLines={2}>
                      {item.item_name_ml || item.item_name}
                    </Text>
                    <Text style={styles.itemMeta}>
                      {item.entry_kind === 'general_team'
                        ? `General group · Chest ${item.entry_chest_number || '—'} · Non-participated`
                        : `${(item.category_codes || []).join(' / ') || 'General'} · ${item.participation_type}`}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>
      {!isStandalone ? (
        <PublicFestivalMenu currentId="candidate-profile" tenantId={routeTenant} festivalId={festivalId} />
      ) : null}
    </PublicGlassBackdrop>
  );
}

const styles = StyleSheet.create({
  gradientBgCenter: {
    flex: 1,
    minHeight: (Platform.OS === 'web' ? '100vh' : undefined) as any,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  stateCard: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.glassBorderStrong,
    borderRadius: 24,
    backgroundColor: PUBLIC_GLASS_THEME.glassBgStrong,
  },
  stateCardBody: {
    paddingHorizontal: 28,
    paddingVertical: 26,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  emptyStateCard: {
    width: '100%',
    maxWidth: 420,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 20,
    paddingTop: 26,
    paddingBottom: 96,
    maxWidth: 1100,
    width: '100%',
    alignSelf: 'center',
  },
  contentDesktop: {
    padding: 32,
    paddingTop: 32,
    paddingBottom: 96,
  },
  contentMobile: {
    padding: 16,
    paddingTop: 24,
    paddingBottom: 96,
  },
  centerText: {
    ...nativeFont('Outfit_400Regular'),
    color: PUBLIC_GLASS_THEME.inkMuted,
    fontSize: 13.5,
  },
  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 24,
    backgroundColor: PUBLIC_GLASS_THEME.blueSoft,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.blueBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.ink,
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyMessage: {
    ...nativeFont('Outfit_400Regular'),
    color: PUBLIC_GLASS_THEME.inkMuted,
    fontSize: 14,
    lineHeight: 22,
    textAlign: 'center',
    maxWidth: 360,
  },
  backButton: {
    height: 44,
    borderRadius: 999,
    backgroundColor: PUBLIC_GLASS_THEME.ink,
    paddingHorizontal: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  backButtonText: {
    ...nativeFont('Outfit_700Bold'),
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  emptyActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 8,
  },
  secondaryActionButton: {
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.glassBorderStrong,
    backgroundColor: PUBLIC_GLASS_THEME.glassBgStrong,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  topNavRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 20,
  },
  topBack: {
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.glassBorderStrong,
    backgroundColor: PUBLIC_GLASS_THEME.glassBgStrong,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topBackText: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.ink,
    fontSize: 13.5,
    fontWeight: '600',
  },
  logoutButton: {
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.redBorder,
    backgroundColor: PUBLIC_GLASS_THEME.redSoft,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  logoutButtonText: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.redText,
    fontSize: 13.5,
    fontWeight: '700',
  },
  brandPill: {
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.glassBorderStrong,
    backgroundColor: PUBLIC_GLASS_THEME.glassBgStrong,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandLogo: {
    width: 22,
    height: 22,
  },
  brandLabel: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.ink,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  hero: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.blueBorder,
    borderRadius: 22,
    backgroundColor: PUBLIC_GLASS_THEME.blueSoft,
    ...(Platform.OS === 'web'
      ? { backgroundImage: 'linear-gradient(135deg, rgba(37, 99, 235, 0.11), rgba(109, 40, 217, 0.07), rgba(255, 255, 255, 0.84))' } as any
      : {}),
  },
  heroBody: {
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  heroBodyDesktop: {
    paddingHorizontal: 24,
    paddingVertical: 18,
  },
  heroMain: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.ink,
    fontSize: 28,
    lineHeight: 33,
    fontWeight: '700',
    letterSpacing: -0.6,
  },
  nameMobile: {
    fontSize: 23,
    lineHeight: 28,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  metaPill: {
    height: 30,
    borderRadius: 999,
    backgroundColor: PUBLIC_GLASS_THEME.blueSoft,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.blueBorder,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaPillText: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.blueText,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  metaPillUnit: {
    height: 30,
    borderRadius: 999,
    backgroundColor: PUBLIC_GLASS_THEME.amberSoft,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.amberBorder,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
  },
  metaPillUnitText: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.amberText,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    flexShrink: 1,
  },
  bio: {
    ...nativeFont('Outfit_400Regular'),
    color: '#334155',
    fontSize: 14.5,
    lineHeight: 22,
    marginTop: 14,
    maxWidth: 760,
  },
  bioMuted: {
    ...nativeFont('Outfit_400Regular'),
    color: PUBLIC_GLASS_THEME.inkMuted,
    fontSize: 13.5,
    lineHeight: 20,
    marginTop: 12,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 18,
  },
  statsStackMobile: {
    gap: 10,
    marginTop: 16,
  },
  statsRowMobile: {
    flexDirection: 'row',
    gap: 10,
  },
  statCard: {
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.glassBorderStrong,
    borderRadius: 22,
    backgroundColor: PUBLIC_GLASS_THEME.glassBgStrong,
    padding: 18,
    justifyContent: 'space-between',
    gap: 10,
  },
  statCardDesktop: {
    flex: 1,
    minWidth: 0,
    minHeight: 104,
  },
  statCardMobileHalf: {
    flex: 1,
    minWidth: 0,
    minHeight: 94,
    padding: 15,
  },
  statCardMobileFull: {
    width: '100%',
    minHeight: 84,
    padding: 15,
  },
  statCardMobileThird: {
    flex: 1,
    minWidth: 0,
    minHeight: 86,
    padding: 12,
  },
  statIconSmall: {
    width: 32,
    height: 32,
    borderRadius: 10,
  },
  statValueSmall: {
    fontSize: 22,
    lineHeight: 26,
  },
  statTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  statIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.ink,
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    ...nativeFont('Outfit_400Regular'),
    color: PUBLIC_GLASS_THEME.inkMuted,
    fontSize: 12.5,
    fontWeight: '600',
  },
  sections: {
    gap: 18,
    marginTop: 18,
  },
  sectionsDesktop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  sectionCard: {
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.glassBorderStrong,
    borderRadius: 24,
    backgroundColor: PUBLIC_GLASS_THEME.glassBgStrong,
    padding: 20,
    overflow: 'hidden',
  },
  sectionCardGreen: {
    borderColor: PUBLIC_GLASS_THEME.greenBorder,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    ...(Platform.OS === 'web'
      ? { backgroundImage: 'linear-gradient(155deg, rgba(255, 255, 255, 0.96), rgba(16, 185, 129, 0.06))' } as any
      : {}),
  },
  sectionCardPurple: {
    borderColor: PUBLIC_GLASS_THEME.purpleBorder,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    ...(Platform.OS === 'web'
      ? { backgroundImage: 'linear-gradient(155deg, rgba(255, 255, 255, 0.96), rgba(109, 40, 217, 0.06))' } as any
      : {}),
  },
  sectionCardRed: {
    borderColor: PUBLIC_GLASS_THEME.redBorder,
    backgroundColor: PUBLIC_GLASS_THEME.redSoft,
    ...(Platform.OS === 'web'
      ? { backgroundImage: 'linear-gradient(155deg, rgba(225, 29, 72, 0.09), rgba(255, 255, 255, 0.84))' } as any
      : {}),
  },
  sectionNote: {
    ...nativeFont('Outfit_400Regular'),
    color: PUBLIC_GLASS_THEME.inkMuted,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 10,
    marginBottom: 4,
  },
  sectionCardFull: {
    width: '100%',
  },
  sectionCardShrunk: {
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: PUBLIC_GLASS_THEME.hairline,
  },
  sectionHeaderShrunk: {
    paddingBottom: 0,
    borderBottomWidth: 0,
  },
  sectionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  compactRowIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.ink,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  sectionHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  collapsePill: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PUBLIC_GLASS_THEME.surfaceSubtle,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.glassBorder,
  },
  sectionCountPill: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: PUBLIC_GLASS_THEME.surfaceSubtle,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.glassBorder,
  },
  sectionCountText: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.ink,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  emptySectionText: {
    ...nativeFont('Outfit_400Regular'),
    color: PUBLIC_GLASS_THEME.inkMuted,
    fontSize: 13.5,
    paddingTop: 16,
    paddingBottom: 6,
    lineHeight: 20,
  },
  itemRow: {
    minHeight: 62,
    borderTopWidth: 1,
    borderTopColor: PUBLIC_GLASS_THEME.hairline,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  rowFirst: {
    borderTopWidth: 0,
    paddingTop: 14,
  },
  itemIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemMain: {
    flex: 1,
    minWidth: 0,
  },
  itemName: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.ink,
    fontSize: 14.5,
    fontWeight: '700',
  },
  itemMeta: {
    ...nativeFont('Outfit_400Regular'),
    color: PUBLIC_GLASS_THEME.inkMuted,
    fontSize: 12.5,
    marginTop: 3,
  },
  resultRow: {
    minHeight: 66,
    borderTopWidth: 1,
    borderTopColor: PUBLIC_GLASS_THEME.hairline,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  rankBadge: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: {
    ...nativeFont('Outfit_700Bold'),
    fontSize: 13.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  gradePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: PUBLIC_GLASS_THEME.purpleSoft,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.purpleBorder,
  },
  gradePillText: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.purpleText,
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  scoreSummaryCard: {
    marginTop: 18,
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.blueBorder,
    backgroundColor: PUBLIC_GLASS_THEME.glassBgStrong,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  scoreSummaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    flex: 1,
    minWidth: 200,
  },
  scoreSummaryIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: PUBLIC_GLASS_THEME.blueSoft,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.blueBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreSummaryEyebrow: {
    ...nativeFont('Outfit_600SemiBold'),
    fontSize: 11.5,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: PUBLIC_GLASS_THEME.blueText,
  },
  scoreSummaryValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
    marginTop: 2,
  },
  scoreSummaryValue: {
    ...nativeFont('Outfit_700Bold'),
    fontSize: 28,
    fontWeight: '800',
    color: PUBLIC_GLASS_THEME.ink,
    fontVariant: ['tabular-nums'],
  },
  scoreSummaryUnit: {
    ...nativeFont('Outfit_600SemiBold'),
    fontSize: 13.5,
    color: PUBLIC_GLASS_THEME.inkMuted,
  },
  scoreSummaryHint: {
    ...nativeFont('Outfit_400Regular'),
    fontSize: 11.5,
    color: PUBLIC_GLASS_THEME.inkMuted,
    marginTop: 2,
  },
  scoreSummaryGrades: {
    gap: 6,
  },
  scoreSummaryGradesLabel: {
    ...nativeFont('Outfit_600SemiBold'),
    fontSize: 11,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: PUBLIC_GLASS_THEME.inkMuted,
  },
  scoreSummaryGradesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  gradeSummaryChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: PUBLIC_GLASS_THEME.purpleSoft,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.purpleBorder,
  },
  gradeSummaryChipText: {
    ...nativeFont('Outfit_700Bold'),
    fontSize: 12,
    fontWeight: '700',
    color: PUBLIC_GLASS_THEME.purpleText,
    fontVariant: ['tabular-nums'],
  },
  resultBadgesCol: {
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 5,
  },
  pointsPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: PUBLIC_GLASS_THEME.greenSoft,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.greenBorder,
  },
  pointsPillText: {
    ...nativeFont('Outfit_700Bold'),
    color: PUBLIC_GLASS_THEME.greenText,
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  groupTeamPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: PUBLIC_GLASS_THEME.amberSoft,
    borderWidth: 1,
    borderColor: PUBLIC_GLASS_THEME.amberBorder,
  },
  groupTeamPillText: {
    ...nativeFont('Outfit_600SemiBold'),
    color: PUBLIC_GLASS_THEME.amberText,
    fontSize: 11,
    fontWeight: '600',
  },
});
