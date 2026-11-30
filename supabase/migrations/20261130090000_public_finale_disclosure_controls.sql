-- Public Finale & Full Disclosure Controls
-- Adds 5 independent, default-OFF disclosure toggles to festival_leaderboard_settings
-- so admins can reveal competition grades, competition points, non-podium grade winners,
-- candidate profile scores/grades, public individual rankings, and 1-2-3 category toppers
-- strictly via Admin -> Leaderboard Controls -> Save Settings.

ALTER TABLE public.festival_leaderboard_settings
  ADD COLUMN IF NOT EXISTS show_competition_grades boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS show_competition_points boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS show_all_grade_winners boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS show_category_top_scorers boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS show_candidate_points_grades boolean NOT NULL DEFAULT false;

-- 1. Expose all 5 new control flags from get_public_leaderboard_settings
DROP FUNCTION IF EXISTS public.get_public_leaderboard_settings(uuid, uuid);
CREATE FUNCTION public.get_public_leaderboard_settings(
  p_tenant_id uuid DEFAULT NULL::uuid,
  p_festival_id uuid DEFAULT NULL::uuid
)
RETURNS TABLE(
  festival_id uuid,
  festival_level text,
  is_public_visible boolean,
  show_individual_rankings boolean,
  show_competition_points_grades boolean,
  team_point_status text,
  public_festival_name text,
  theme_config jsonb,
  ranking_mode text,
  item_limit integer,
  limit_public_results boolean,
  show_competition_grades boolean,
  show_competition_points boolean,
  show_all_grade_winners boolean,
  show_category_top_scorers boolean,
  show_candidate_points_grades boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_festival_id uuid;
BEGIN
  IF p_festival_id IS NOT NULL THEN
    v_festival_id := p_festival_id;
  ELSE
    SELECT id INTO v_festival_id
    FROM festival_calendar
    WHERE is_active IS TRUE
      AND (p_tenant_id IS NULL OR tenant_id = p_tenant_id)
    ORDER BY festival_year DESC, start_date DESC NULLS LAST
    LIMIT 1;
  END IF;

  IF v_festival_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    fc.id AS festival_id,
    fc.level AS festival_level,
    COALESCE(settings.is_public_visible, false) AS is_public_visible,
    COALESCE(settings.show_individual_rankings, true) AS show_individual_rankings,
    COALESCE(settings.show_competition_points_grades, false) AS show_competition_points_grades,
    settings.team_point_status AS team_point_status,
    COALESCE(
      NULLIF(trim(settings.public_festival_name), ''),
      NULLIF(trim(fc.custom_name), ''),
      'Festival'
    ) AS public_festival_name,
    settings.theme_config AS theme_config,
    COALESCE(settings.ranking_mode, 'ALL') AS ranking_mode,
    settings.item_limit AS item_limit,
    COALESCE(settings.limit_public_results, false) AS limit_public_results,
    COALESCE(settings.show_competition_grades, false) AS show_competition_grades,
    COALESCE(settings.show_competition_points, false) AS show_competition_points,
    COALESCE(settings.show_all_grade_winners, false) AS show_all_grade_winners,
    COALESCE(settings.show_category_top_scorers, false) AS show_category_top_scorers,
    COALESCE(settings.show_candidate_points_grades, false) AS show_candidate_points_grades
  FROM festival_calendar fc
  LEFT JOIN festival_leaderboard_settings settings
    ON settings.festival_id = fc.id
  WHERE fc.id = v_festival_id
    AND (p_tenant_id IS NULL OR fc.tenant_id = p_tenant_id)
    AND COALESCE(settings.is_public_visible, false) IS TRUE;
END;
$$;

ALTER FUNCTION public.get_public_leaderboard_settings(uuid, uuid) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.get_public_leaderboard_settings(uuid, uuid)
  TO anon, authenticated, service_role;

-- 2. Gate grade and points_awarded independently inside get_public_published_results
CREATE OR REPLACE FUNCTION public.get_public_published_results(
  p_tenant_id uuid DEFAULT NULL::uuid,
  p_festival_id uuid DEFAULT NULL::uuid,
  p_include_participant_details boolean DEFAULT true
)
RETURNS TABLE(
  result_id uuid,
  registration_id uuid,
  item_id uuid,
  item_name text,
  item_name_ml text,
  is_group boolean,
  item_category_codes text[],
  organisation_id uuid,
  organisation_name text,
  organisation_type text,
  participant_id uuid,
  participant_name text,
  participant_profile_slug text,
  chest_number text,
  participant_category_code text,
  rank integer,
  grade text,
  points_awarded integer,
  published_at timestamp with time zone,
  festival_level text,
  public_result_no integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_festival_id uuid;
  v_festival_tenant_id uuid;
  v_festival_level text;
  v_is_public_visible boolean := false;
  v_caller_is_admin boolean := false;
  v_show_competition_grades boolean := false;
  v_show_competition_points boolean := false;
  v_show_all_grade_winners boolean := false;
  v_limit_public_results boolean := false;
  v_ranking_mode text := 'ALL';
  v_item_limit integer := NULL;
  v_enforce_result_limit boolean := false;
  v_limited_item_ids uuid[] := NULL;
BEGIN
  IF p_festival_id IS NOT NULL THEN
    v_festival_id := p_festival_id;
  ELSE
    SELECT id INTO v_festival_id
    FROM festival_calendar
    WHERE is_active IS TRUE
      AND (p_tenant_id IS NULL OR tenant_id = p_tenant_id)
    ORDER BY festival_year DESC, start_date DESC NULLS LAST
    LIMIT 1;
  END IF;

  IF v_festival_id IS NULL THEN
    RETURN;
  END IF;

  SELECT tenant_id, level
  INTO v_festival_tenant_id, v_festival_level
  FROM festival_calendar
  WHERE id = v_festival_id;

  IF NOT public.tenant_module_section_enabled(v_festival_tenant_id, 'public_page', 'results') THEN
    RETURN;
  END IF;

  SELECT
    COALESCE(is_public_visible, false),
    COALESCE(show_competition_grades, false),
    COALESCE(show_competition_points, false),
    COALESCE(show_all_grade_winners, false),
    COALESCE(limit_public_results, false),
    COALESCE(ranking_mode, 'ALL'),
    item_limit
  INTO
    v_is_public_visible,
    v_show_competition_grades,
    v_show_competition_points,
    v_show_all_grade_winners,
    v_limit_public_results,
    v_ranking_mode,
    v_item_limit
  FROM festival_leaderboard_settings
  WHERE festival_id = v_festival_id
  LIMIT 1;

  SELECT (p_tenant_id IS NOT NULL OR p_festival_id IS NOT NULL) AND EXISTS (
    SELECT 1
    FROM profiles
    WHERE id = auth.uid()
      AND role IN ('super_admin', 'tenant_admin', 'festival_admin', 'admin')
  ) INTO v_caller_is_admin;

  IF (v_is_public_visible IS NOT TRUE) AND (NOT v_caller_is_admin) THEN
    RETURN;
  END IF;

  v_enforce_result_limit := (
    COALESCE(v_limit_public_results, false) IS TRUE
    AND COALESCE(v_ranking_mode, 'ALL') = 'LIMITED'
    AND v_item_limit IS NOT NULL
    AND v_item_limit > 0
  );

  IF v_enforce_result_limit THEN
    SELECT COALESCE(array_agg(li.item_id), ARRAY[]::uuid[])
    INTO v_limited_item_ids
    FROM public.get_public_leaderboard_included_item_ids(v_festival_id) AS li;
  END IF;

  RETURN QUERY
  WITH scoped_orgs AS MATERIALIZED (
    SELECT o.id
    FROM organisations o
    WHERE o.tenant_id = v_festival_tenant_id
       OR o.parent_id IN (SELECT p_org.id FROM organisations p_org WHERE p_org.tenant_id = v_festival_tenant_id)
       OR o.tenant_id IN (
         SELECT DISTINCT o2.tenant_id
         FROM organisations o2
         WHERE o2.parent_id IN (SELECT p_org2.id FROM organisations p_org2 WHERE p_org2.tenant_id = v_festival_tenant_id)
       )
  ),
  published_results AS (
    SELECT DISTINCT ON (COALESCE(res.registration_id, res.id), res.item_id)
      res.id,
      res.registration_id,
      res.item_id,
      res.rank,
      res.grade,
      COALESCE(res.points_awarded, 0) AS points_awarded,
      res.published_at,
      res.festival_id,
      res.public_result_no
    FROM results res
    LEFT JOIN registrations reg ON reg.id = res.registration_id
    WHERE res.festival_id = v_festival_id
      AND res.published IS TRUE
      AND COALESCE(res.result_status, 'draft') = 'published'
      AND COALESCE(res.public_visible, false) IS TRUE
      AND reg.status IS DISTINCT FROM 'rejected'
      AND (
        NOT v_enforce_result_limit
        OR (res.item_id IS NOT NULL AND res.item_id = ANY(v_limited_item_ids))
      )
    ORDER BY COALESCE(res.registration_id, res.id), res.item_id,
             res.published_at DESC NULLS LAST, res.id DESC
  )
  SELECT
    res.id AS result_id,
    res.registration_id,
    res.item_id,
    COALESCE(itm.item_name_en, '') AS item_name,
    COALESCE(itm.item_name_ml, '') AS item_name_ml,
    (
      lower(btrim(COALESCE(itm.participation_type, ''))) = 'group'
      OR reg.entry_kind = 'general_team'
      OR COALESCE(reg.is_group_registration, false) IS TRUE
    ) AS is_group,
    COALESCE(itm.category_codes, ARRAY[]::text[]) AS item_category_codes,
    org.id AS organisation_id,
    COALESCE(org.name, 'Unassigned') AS organisation_name,
    org.org_type AS organisation_type,
    CASE WHEN p_include_participant_details THEN participant.id ELSE NULL END AS participant_id,
    CASE WHEN NOT p_include_participant_details THEN '' WHEN participant.id IS NOT NULL THEN COALESCE(participant.name, '') WHEN reg.entry_kind = 'general_team' THEN group_entry_private.display_name(reg) ELSE '' END AS participant_name,
    CASE WHEN p_include_participant_details AND COALESCE(participant.public_profile_enabled, true) THEN participant.profile_slug ELSE NULL END AS participant_profile_slug,
    CASE WHEN NOT p_include_participant_details THEN '' WHEN participant.id IS NOT NULL THEN COALESCE(participant.chest_number, '') WHEN reg.entry_kind = 'general_team' THEN COALESCE(group_entry_private.chest_number(reg), '') ELSE '' END AS chest_number,
    CASE WHEN p_include_participant_details AND participant.id IS NOT NULL THEN participant.category_code WHEN p_include_participant_details AND reg.entry_kind = 'general_team' THEN group_entry_private.category_code(reg) ELSE NULL END AS participant_category_code,
    res.rank,
    CASE WHEN (v_show_competition_grades OR (v_show_all_grade_winners AND (res.rank IS NULL OR res.rank > 3))) THEN res.grade ELSE NULL END,
    CASE WHEN v_show_competition_points THEN res.points_awarded ELSE NULL END,
    res.published_at,
    v_festival_level AS festival_level,
    res.public_result_no
  FROM published_results res
  LEFT JOIN public.result_team_awards award ON award.result_id = res.id
  LEFT JOIN registrations reg ON reg.id = res.registration_id
  LEFT JOIN items itm ON itm.id = res.item_id
  LEFT JOIN participants participant ON participant.id = reg.participant_id
  LEFT JOIN organisations org
    ON org.id = COALESCE(award.organisation_id, reg.organisation_id, participant.organisation_id)
  WHERE org.id IS NOT NULL
    AND (participant.id IS NOT NULL OR (reg.entry_kind = 'general_team' AND EXISTS (SELECT 1 FROM public.group_members gm WHERE gm.registration_id = reg.id)))
    AND org.id IN (SELECT so.id FROM scoped_orgs so)
  ORDER BY res.published_at DESC NULLS LAST, res.item_id, res.rank NULLS LAST, res.id DESC;
END;
$$;

ALTER FUNCTION public.get_public_published_results(uuid, uuid, boolean) OWNER TO postgres;

-- 3. Dedicated lightweight RPC for Public Individual Standings & Category Toppers.
--    Runs strictly when show_individual_rankings OR show_category_top_scorers is enabled,
--    independently of per-competition point/grade visibility, and strictly excludes group items.
CREATE OR REPLACE FUNCTION public.get_public_individual_standings_scoped(
  p_tenant_id uuid,
  p_festival_id uuid
)
RETURNS TABLE(
  participant_id uuid,
  participant_name text,
  chest_number text,
  organisation_id uuid,
  organisation_name text,
  category_code text,
  profile_slug text,
  total_points bigint,
  result_count bigint,
  first_places bigint,
  second_places bigint,
  third_places bigint,
  grade_a_plus_count bigint,
  grade_a_count bigint,
  grade_b_count bigint,
  grade_c_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_festival_tenant_id uuid;
  v_is_public_visible boolean := false;
  v_show_individual_rankings boolean := false;
  v_show_category_top_scorers boolean := false;
  v_limit_public_results boolean := false;
  v_ranking_mode text := 'ALL';
  v_item_limit integer := NULL;
  v_enforce_result_limit boolean := false;
  v_limited_item_ids uuid[] := NULL;
BEGIN
  IF p_tenant_id IS NULL OR p_festival_id IS NULL THEN
    RETURN;
  END IF;

  SELECT fc.tenant_id INTO v_festival_tenant_id
  FROM festival_calendar fc
  WHERE fc.id = p_festival_id
    AND fc.tenant_id = p_tenant_id;

  IF v_festival_tenant_id IS NULL THEN
    RETURN;
  END IF;

  IF NOT public.tenant_module_enabled(v_festival_tenant_id, 'public_page')
     OR NOT public.tenant_module_enabled(v_festival_tenant_id, 'public_leaderboard')
     OR NOT public.tenant_module_section_enabled(v_festival_tenant_id, 'public_page', 'results') THEN
    RETURN;
  END IF;

  SELECT
    COALESCE(is_public_visible, false),
    COALESCE(show_individual_rankings, false),
    COALESCE(show_category_top_scorers, false),
    COALESCE(limit_public_results, false),
    COALESCE(ranking_mode, 'ALL'),
    item_limit
  INTO
    v_is_public_visible,
    v_show_individual_rankings,
    v_show_category_top_scorers,
    v_limit_public_results,
    v_ranking_mode,
    v_item_limit
  FROM festival_leaderboard_settings
  WHERE festival_id = p_festival_id
  LIMIT 1;

  IF v_is_public_visible IS NOT TRUE
     OR (v_show_individual_rankings IS NOT TRUE AND v_show_category_top_scorers IS NOT TRUE) THEN
    RETURN;
  END IF;

  v_enforce_result_limit := (
    COALESCE(v_limit_public_results, false) IS TRUE
    AND COALESCE(v_ranking_mode, 'ALL') = 'LIMITED'
    AND v_item_limit IS NOT NULL
    AND v_item_limit > 0
  );

  IF v_enforce_result_limit THEN
    SELECT COALESCE(array_agg(li.item_id), ARRAY[]::uuid[])
    INTO v_limited_item_ids
    FROM public.get_public_leaderboard_included_item_ids(p_festival_id) AS li;
  END IF;

  RETURN QUERY
  WITH scoped_orgs AS MATERIALIZED (
    SELECT o.id
    FROM organisations o
    WHERE o.tenant_id = v_festival_tenant_id
       OR o.parent_id IN (SELECT p_org.id FROM organisations p_org WHERE p_org.tenant_id = v_festival_tenant_id)
       OR o.tenant_id IN (
         SELECT DISTINCT o2.tenant_id
         FROM organisations o2
         WHERE o2.parent_id IN (SELECT p_org2.id FROM organisations p_org2 WHERE p_org2.tenant_id = v_festival_tenant_id)
       )
  ),
  dedup_individual AS (
    SELECT DISTINCT ON (reg.participant_id, res.item_id)
      reg.participant_id,
      res.item_id,
      res.rank,
      res.grade,
      COALESCE(res.points_awarded, 0) AS points_awarded,
      COALESCE(award.organisation_id, reg.organisation_id, p.organisation_id) AS organisation_id
    FROM results res
    JOIN registrations reg ON reg.id = res.registration_id
    JOIN participants p ON p.id = reg.participant_id
    JOIN items itm ON itm.id = res.item_id
    LEFT JOIN public.result_team_awards award ON award.result_id = res.id
    WHERE res.festival_id = p_festival_id
      AND res.published IS TRUE
      AND COALESCE(res.result_status, 'draft') = 'published'
      AND COALESCE(res.public_visible, false) IS TRUE
      AND reg.status IS DISTINCT FROM 'rejected'
      AND COALESCE(p.is_terminated, false) IS NOT TRUE
      AND lower(btrim(COALESCE(itm.participation_type, ''))) <> 'group'
      AND reg.entry_kind IS DISTINCT FROM 'general_team'
      AND COALESCE(reg.is_group_registration, false) IS NOT TRUE
      AND (
        NOT v_enforce_result_limit
        OR (res.item_id IS NOT NULL AND res.item_id = ANY(v_limited_item_ids))
      )
    ORDER BY reg.participant_id, res.item_id,
             res.published_at DESC NULLS LAST, res.id DESC
  )
  SELECT
    p.id AS participant_id,
    COALESCE(p.name, '') AS participant_name,
    COALESCE(p.chest_number, '') AS chest_number,
    org.id AS organisation_id,
    COALESCE(org.name, 'Unassigned') AS organisation_name,
    p.category_code AS category_code,
    CASE WHEN COALESCE(p.public_profile_enabled, true) THEN p.profile_slug ELSE NULL END AS profile_slug,
    COALESCE(SUM(di.points_awarded), 0)::bigint AS total_points,
    COUNT(*)::bigint AS result_count,
    COUNT(*) FILTER (WHERE di.rank = 1)::bigint AS first_places,
    COUNT(*) FILTER (WHERE di.rank = 2)::bigint AS second_places,
    COUNT(*) FILTER (WHERE di.rank = 3)::bigint AS third_places,
    COUNT(*) FILTER (WHERE di.grade = 'A+')::bigint AS grade_a_plus_count,
    COUNT(*) FILTER (WHERE di.grade = 'A')::bigint AS grade_a_count,
    COUNT(*) FILTER (WHERE di.grade = 'B')::bigint AS grade_b_count,
    COUNT(*) FILTER (WHERE di.grade = 'C')::bigint AS grade_c_count
  FROM dedup_individual di
  JOIN participants p ON p.id = di.participant_id
  LEFT JOIN organisations org ON org.id = COALESCE(p.organisation_id, di.organisation_id)
  WHERE org.id IS NOT NULL
    AND org.id IN (SELECT so.id FROM scoped_orgs so)
  GROUP BY p.id, p.name, p.chest_number, org.id, org.name, p.category_code, p.public_profile_enabled, p.profile_slug
  HAVING COALESCE(SUM(di.points_awarded), 0) > 0
      OR COUNT(*) FILTER (WHERE di.rank IN (1, 2, 3) OR di.grade IS NOT NULL) > 0
  ORDER BY
    total_points DESC,
    first_places DESC,
    second_places DESC,
    third_places DESC,
    participant_name ASC,
    p.id ASC;
END;
$$;

ALTER FUNCTION public.get_public_individual_standings_scoped(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_public_individual_standings_scoped(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_individual_standings_scoped(uuid, uuid)
  TO anon, authenticated, service_role;

-- 4. Update get_public_candidate_profile with independent show_candidate_points_grades gate,
--    strict latest-result deduplication, chest_number, and is_group flag.
CREATE OR REPLACE FUNCTION public.get_public_candidate_profile(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $$
DECLARE
  v_participant record;
  v_participated_items jsonb;
  v_published_results jsonb;
  v_show_candidate_points_grades boolean := false;
BEGIN
  SELECT
    p.id,
    p.tenant_id,
    p.festival_id,
    p.profile_slug,
    p.name,
    p.chest_number,
    p.photo_url,
    p.category_code,
    p.profile_bio,
    p.public_profile_enabled,
    p.show_organisation_public,
    org.name AS organisation_name,
    org.org_type AS organisation_type
  INTO v_participant
  FROM public.participants p
  LEFT JOIN public.organisations org ON org.id = p.organisation_id
  WHERE p.profile_slug = p_slug
    AND COALESCE(p.public_profile_enabled, true) IS TRUE
  LIMIT 1;

  IF v_participant.id IS NULL
     OR NOT public.tenant_module_section_enabled(v_participant.tenant_id, 'public_page', 'results')
     OR NOT public.tenant_module_section_enabled(v_participant.tenant_id, 'public_page', 'participant_results') THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(s.show_candidate_points_grades, false)
  INTO v_show_candidate_points_grades
  FROM public.festival_leaderboard_settings s
  WHERE s.festival_id = COALESCE(
    v_participant.festival_id,
    (
      SELECT fc.id
      FROM public.festival_calendar fc
      WHERE fc.tenant_id = v_participant.tenant_id AND fc.is_active IS TRUE
      ORDER BY fc.festival_year DESC, fc.start_date DESC NULLS LAST
      LIMIT 1
    )
  )
  LIMIT 1;

  WITH participated_regs AS (
    SELECT reg.id, reg.entry_kind, reg.item_id, reg.status, reg.festival_id, reg.organisation_id, reg.participant_id
    FROM public.registrations reg
    WHERE reg.participant_id = v_participant.id
      AND reg.status IS DISTINCT FROM 'rejected'
    UNION
    SELECT reg.id, reg.entry_kind, reg.item_id, reg.status, reg.festival_id, reg.organisation_id, reg.participant_id
    FROM public.group_members gm
    JOIN public.registrations reg ON reg.id = gm.registration_id
    WHERE gm.participant_id = v_participant.id
      AND reg.entry_kind = 'general_team'
      AND reg.participant_id IS NULL
      AND reg.status IS DISTINCT FROM 'rejected'
      AND (v_participant.festival_id IS NULL OR reg.festival_id = v_participant.festival_id)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'registration_id', reg.id,
        'entry_kind', reg.entry_kind,
        'entry_chest_number', group_entry_private.chest_number(full_reg),
        'item_id', itm.id,
        'item_name', COALESCE(itm.item_name_en, ''),
        'item_name_ml', COALESCE(itm.item_name_ml, ''),
        'category_codes', COALESCE(itm.category_codes, ARRAY[]::text[]),
        'participation_type', COALESCE(itm.participation_type, 'individual'),
        'status', COALESCE(reg.status, 'registered')
      )
      ORDER BY COALESCE(itm.item_name_ml, itm.item_name_en, '')
    ),
    '[]'::jsonb
  )
  INTO v_participated_items
  FROM participated_regs reg
  JOIN public.registrations full_reg ON full_reg.id = reg.id
  LEFT JOIN public.items itm ON itm.id = reg.item_id;

  WITH cand_result_regs AS MATERIALIZED (
    SELECT reg.id AS registration_id, reg.item_id AS reg_item_id, reg.entry_kind, reg.is_group_registration
    FROM public.registrations reg
    WHERE reg.participant_id = v_participant.id
      AND reg.status IS DISTINCT FROM 'rejected'
    UNION
    SELECT reg.id AS registration_id, reg.item_id AS reg_item_id, reg.entry_kind, reg.is_group_registration
    FROM public.group_members gm
    JOIN public.registrations reg ON reg.id = gm.registration_id
    WHERE gm.participant_id = v_participant.id
      AND reg.entry_kind = 'general_team'
      AND reg.status IS DISTINCT FROM 'rejected'
  ),
  raw_results AS MATERIALIZED (
    SELECT DISTINCT ON (res.registration_id, COALESCE(res.item_id, cr.reg_item_id))
      res.id AS result_id,
      res.festival_id,
      res.item_id AS res_item_id,
      itm.id AS itm_id,
      COALESCE(res.item_id, itm.id, cr.reg_item_id) AS eff_item_id,
      COALESCE(itm.item_name_en, '') AS item_name,
      COALESCE(itm.item_name_ml, '') AS item_name_ml,
      COALESCE(itm.category_codes, ARRAY[]::text[]) AS category_codes,
      (
        lower(btrim(COALESCE(itm.participation_type, ''))) = 'group'
        OR cr.entry_kind = 'general_team'
        OR COALESCE(cr.is_group_registration, false) IS TRUE
      ) AS is_group,
      cr.entry_kind,
      res.rank,
      res.grade,
      COALESCE(res.points_awarded, 0) AS points_awarded,
      res.published_at
    FROM cand_result_regs cr
    JOIN public.results res ON res.registration_id = cr.registration_id
    LEFT JOIN public.items itm ON itm.id = COALESCE(res.item_id, cr.reg_item_id)
    WHERE res.published IS TRUE
      AND COALESCE(res.result_status, 'draft') = 'published'
      AND COALESCE(res.public_visible, false) IS TRUE
    ORDER BY res.registration_id, COALESCE(res.item_id, cr.reg_item_id),
             res.published_at DESC NULLS LAST, res.id DESC
  ),
  festival_flags AS MATERIALIZED (
    SELECT
      f.festival_id,
      COALESCE(s.show_candidate_points_grades, false) AS show_candidate_points_grades,
      (
        COALESCE(s.limit_public_results, false) IS TRUE
        AND COALESCE(s.ranking_mode, 'ALL') = 'LIMITED'
        AND s.item_limit IS NOT NULL
        AND s.item_limit > 0
      ) AS enforce_limit
    FROM (SELECT DISTINCT r.festival_id FROM raw_results r WHERE r.festival_id IS NOT NULL) f
    LEFT JOIN public.festival_leaderboard_settings s ON s.festival_id = f.festival_id
  ),
  limited_items_by_festival AS MATERIALIZED (
    SELECT ff.festival_id, li.item_id
    FROM festival_flags ff
    CROSS JOIN LATERAL public.get_public_leaderboard_included_item_ids(ff.festival_id) AS li
    WHERE ff.enforce_limit IS TRUE
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'result_id', r.result_id,
        'item_id', r.itm_id,
        'item_name', r.item_name,
        'item_name_ml', r.item_name_ml,
        'category_codes', r.category_codes,
        'is_group', r.is_group,
        'entry_kind', r.entry_kind,
        'rank', r.rank,
        'grade', CASE WHEN COALESCE(ff.show_candidate_points_grades, false) THEN r.grade ELSE NULL END,
        'points_awarded', CASE WHEN COALESCE(ff.show_candidate_points_grades, false) THEN r.points_awarded ELSE NULL END,
        'published_at', r.published_at
      )
      ORDER BY r.rank NULLS LAST, r.published_at DESC NULLS LAST
    ),
    '[]'::jsonb
  )
  INTO v_published_results
  FROM raw_results r
  LEFT JOIN festival_flags ff ON ff.festival_id = r.festival_id
  WHERE NOT COALESCE(ff.enforce_limit, false)
     OR (
       r.eff_item_id IS NOT NULL
       AND EXISTS (
         SELECT 1
         FROM limited_items_by_festival lfi
         WHERE lfi.festival_id = r.festival_id
           AND lfi.item_id = r.eff_item_id
       )
     );

  RETURN jsonb_build_object(
    'show_candidate_points_grades', COALESCE(v_show_candidate_points_grades, false),
    'profile', jsonb_build_object(
      'id', v_participant.id,
      'slug', v_participant.profile_slug,
      'name', v_participant.name,
      'chest_number', COALESCE(v_participant.chest_number, ''),
      'photo_url', v_participant.photo_url,
      'category_code', v_participant.category_code,
      'bio', COALESCE(v_participant.profile_bio, ''),
      'organisation_name', CASE WHEN COALESCE(v_participant.show_organisation_public, true) THEN v_participant.organisation_name ELSE NULL END,
      'organisation_type', CASE WHEN COALESCE(v_participant.show_organisation_public, true) THEN v_participant.organisation_type ELSE NULL END
    ),
    'participated_items', COALESCE(v_participated_items, '[]'::jsonb),
    'published_results', COALESCE(v_published_results, '[]'::jsonb)
  );
END;
$$;

ALTER FUNCTION public.get_public_candidate_profile(text) OWNER TO postgres;
