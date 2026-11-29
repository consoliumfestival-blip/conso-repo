-- Optimize admin_schedule_overview_page to prevent statement timeout (57014)
-- during workflow status filtering while preserving exact 20261119120000 semantics.

BEGIN;

-- 1. Covering indexes for schedule overview registration, judge mark, and published result lookups.
CREATE INDEX IF NOT EXISTS idx_registrations_festival_item
  ON public.registrations (festival_id, item_id);

CREATE INDEX IF NOT EXISTS idx_registrations_item_code_active
  ON public.registrations (item_id, id)
  WHERE status IS DISTINCT FROM 'rejected' AND code_letter IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mark_entries_schedule_judge_final
  ON public.mark_entries (schedule_id, judge_id, registration_id)
  WHERE is_final IS TRUE;

CREATE INDEX IF NOT EXISTS idx_results_item_published
  ON public.results (item_id)
  WHERE published IS TRUE OR result_status = 'published';

-- 2. Optimize admin_schedule_overview_page:
--    - Replace correlated IN subquery in canonical_judge_finals with direct JOIN.
--    - Only compute the CTEs required for the active workflow filter before paging,
--      then enrich only the final page_rows (up to 100 rows, default 25).
CREATE OR REPLACE FUNCTION public.admin_schedule_overview_page(
  p_tenant_id uuid,
  p_festival_id uuid,
  p_search text DEFAULT NULL,
  p_item_id uuid DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_venue_id uuid DEFAULT NULL,
  p_date date DEFAULT NULL,
  p_workflow_status text DEFAULT NULL,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 25,
  p_timezone text DEFAULT 'Asia/Kolkata',
  p_as_of timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_page_size integer := least(greatest(coalesce(p_page_size, 25), 1), 100);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_category text := nullif(upper(btrim(coalesce(p_category, ''))), '');
  v_workflow text := nullif(lower(btrim(coalesce(p_workflow_status, ''))), '');
  v_timezone text := nullif(btrim(coalesce(p_timezone, '')), '');
  v_now timestamptz := coalesce(p_as_of, statement_timestamp());
  v_needs_reg_filter boolean := false;
  v_needs_pub_filter boolean := false;
  v_needs_marks_filter boolean := false;
  v_is_post_filter boolean := false;
  v_result jsonb;
BEGIN
  IF v_search = '' THEN v_search := NULL; END IF;
  IF v_category IN ('ALL', '') THEN v_category := NULL; END IF;
  IF v_workflow IN ('all', '') THEN v_workflow := NULL; END IF;
  IF v_timezone IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = v_timezone
  ) THEN
    RAISE EXCEPTION 'Invalid schedule timezone' USING ERRCODE = '22023';
  END IF;

  IF auth.uid() IS NULL OR p_tenant_id IS NULL OR p_festival_id IS NULL
    OR NOT (public.is_superadmin() OR p_tenant_id = public.get_my_tenant_id())
    OR NOT EXISTS (
      SELECT 1 FROM public.festival_calendar f
      WHERE f.id = p_festival_id AND f.tenant_id = p_tenant_id
    ) THEN
    RAISE EXCEPTION 'Festival unavailable' USING ERRCODE = '42501';
  END IF;

  IF v_workflow IS NOT NULL AND v_workflow NOT IN (
    'scheduled', 'ongoing', 'completed', 'checkin_pending', 'checkin_done',
    'codes_pending', 'codes_done', 'marks_pending', 'marks_done', 'published', 'unpublished', 'postponed'
  ) THEN
    RAISE EXCEPTION 'Unsupported schedule workflow filter' USING ERRCODE = '22023';
  END IF;

  v_needs_reg_filter := coalesce(v_workflow IN ('checkin_pending', 'checkin_done', 'codes_pending', 'codes_done'), false);
  v_needs_pub_filter := coalesce(v_workflow IN ('published', 'unpublished', 'marks_pending', 'marks_done'), false);
  v_needs_marks_filter := coalesce(v_workflow IN ('marks_pending', 'marks_done'), false);
  v_is_post_filter := v_needs_reg_filter OR v_needs_pub_filter;

  WITH scoped AS MATERIALIZED (
    SELECT s.id, s.tenant_id, s.festival_id, s.item_id, s.venue_id,
      s.start_time, s.end_time, s.status, coalesce(s.is_postponed, false) AS is_postponed, s.is_shuffle_locked,
      s.is_public_visible, s.expected_judge_count,
      v.name AS venue_name,
      i.item_code, i.item_name_en, i.item_name_ml, i.category_codes,
      CASE
        WHEN lower(btrim(coalesce(s.status, 'scheduled'))) IN ('scheduled', 'upcoming') AND coalesce(s.is_postponed, false) IS TRUE THEN 0
        WHEN lower(btrim(coalesce(s.status, 'scheduled'))) IN ('ongoing', 'in_progress', 'live', 'started') THEN 1
        WHEN lower(btrim(coalesce(s.status, 'scheduled'))) IN ('scheduled', 'upcoming') AND s.start_time >= v_now THEN 1
        WHEN lower(btrim(coalesce(s.status, 'scheduled'))) IN ('scheduled', 'upcoming') THEN 2
        WHEN lower(btrim(coalesce(s.status, ''))) IN ('completed', 'complete', 'finished') THEN 4
        ELSE 5
      END AS relevance_bucket
    FROM public.schedules s
    LEFT JOIN public.items i ON i.id = s.item_id
      AND i.tenant_id = p_tenant_id AND i.festival_id = p_festival_id
    LEFT JOIN public.venues v ON v.id = s.venue_id
      AND v.tenant_id = p_tenant_id AND v.festival_id = p_festival_id
    WHERE s.tenant_id = p_tenant_id AND s.festival_id = p_festival_id
      AND (p_item_id IS NULL OR s.item_id = p_item_id)
      AND (p_venue_id IS NULL OR s.venue_id = p_venue_id)
      AND (p_date IS NULL OR (
        s.start_time >= (p_date::timestamp AT TIME ZONE v_timezone)
        AND s.start_time < ((p_date + 1)::timestamp AT TIME ZONE v_timezone)
      ))
      AND (v_search IS NULL OR
        strpos(lower(coalesce(i.item_name_en, '')), lower(v_search)) > 0 OR
        strpos(lower(coalesce(i.item_name_ml, '')), lower(v_search)) > 0 OR
        EXISTS (
          SELECT 1 FROM unnest(coalesce(i.category_codes, ARRAY[]::text[])) c(code)
          WHERE strpos(lower(c.code), lower(v_search)) > 0
        )
      )
      AND (v_category IS NULL OR EXISTS (
        SELECT 1
        FROM unnest(coalesce(i.category_codes, ARRAY[]::text[])) c(code)
        WHERE upper(btrim(c.code)) = ANY (
          CASE v_category
            WHEN 'JUNIOR' THEN ARRAY['JUNIOR','JR']::text[]
            WHEN 'JR' THEN ARRAY['JUNIOR','JR']::text[]
            WHEN 'SENIOR' THEN ARRAY['SENIOR','SR']::text[]
            WHEN 'SR' THEN ARRAY['SENIOR','SR']::text[]
            WHEN 'CAMPUS' THEN ARRAY['CAMPUS','CA']::text[]
            WHEN 'CA' THEN ARRAY['CAMPUS','CA']::text[]
            WHEN 'GENERAL' THEN ARRAY['GENERAL','GN']::text[]
            WHEN 'GN' THEN ARRAY['GENERAL','GN']::text[]
            ELSE ARRAY[v_category]::text[]
          END
        )
      ))
      AND (
        v_workflow IS NULL
        OR v_workflow NOT IN ('scheduled','ongoing','completed','postponed')
        OR (
          v_workflow = 'postponed'
          AND lower(btrim(coalesce(s.status, 'scheduled'))) IN ('scheduled','upcoming')
          AND coalesce(s.is_postponed, false) IS TRUE
        )
        OR (
          v_workflow = 'scheduled'
          AND lower(btrim(coalesce(s.status, 'scheduled'))) IN ('scheduled','upcoming')
          AND coalesce(s.is_postponed, false) IS FALSE
        )
        OR (
          v_workflow IN ('ongoing','completed')
          AND CASE
            WHEN lower(btrim(coalesce(s.status, 'scheduled'))) IN ('ongoing','in_progress','live','started') THEN 'ongoing'
            WHEN lower(btrim(coalesce(s.status, ''))) IN ('completed','complete','finished') THEN 'completed'
            ELSE NULL
          END = v_workflow
        )
      )
  ),
  scope_total AS MATERIALIZED (
    SELECT count(*)::bigint AS total_count
    FROM public.schedules s
    WHERE s.tenant_id = p_tenant_id AND s.festival_id = p_festival_id
  ),
  counted_base AS MATERIALIZED (
    SELECT scoped.*, count(*) OVER ()::bigint AS base_total
    FROM scoped
  ),
  -- Only needed when filtering by checkin_* or codes_*
  filter_reg_counts AS MATERIALIZED (
    SELECT b.id AS schedule_id,
      count(r.id) FILTER (WHERE r.status IS DISTINCT FROM 'rejected')::bigint AS active_count,
      count(r.id) FILTER (WHERE r.status IS DISTINCT FROM 'rejected' AND r.is_verified)::bigint AS verified_count,
      count(r.id) FILTER (WHERE r.status IS DISTINCT FROM 'rejected' AND r.is_verified AND r.code_letter IS NOT NULL)::bigint AS coded_count
    FROM counted_base b
    LEFT JOIN public.registrations r ON r.festival_id = b.festival_id AND r.item_id = b.item_id
    WHERE v_needs_reg_filter
    GROUP BY b.id
  ),
  -- Only needed when filtering by published or marks_*
  filter_published AS MATERIALIZED (
    SELECT b.id AS schedule_id,
      bool_or(r.published IS TRUE OR r.result_status = 'published') AS has_published_result
    FROM counted_base b
    JOIN public.results r ON r.schedule_id = b.id
      AND r.tenant_id = p_tenant_id AND r.festival_id = p_festival_id
    WHERE v_needs_pub_filter
    GROUP BY b.id
  ),
  -- Only needed when filtering by marks_pending / marks_done (fast JOIN, no correlated IN)
  filter_marks_items AS MATERIALIZED (
    SELECT DISTINCT b.item_id
    FROM counted_base b
    WHERE v_needs_marks_filter AND b.item_id IS NOT NULL
  ),
  filter_item_published AS MATERIALIZED (
    SELECT DISTINCT res.item_id
    FROM public.results res
    JOIN filter_marks_items fi ON fi.item_id = res.item_id
    WHERE res.published IS TRUE OR res.result_status = 'published'
  ),
  filter_canonical_eligible AS MATERIALIZED (
    SELECT b.id AS schedule_id, r.id AS registration_id
    FROM counted_base b
    JOIN public.registrations r ON r.item_id = b.item_id
      AND r.status IS DISTINCT FROM 'rejected' AND r.code_letter IS NOT NULL
    WHERE v_needs_marks_filter
      AND b.status NOT IN ('completed', 'published')
  ),
  filter_canonical_eligible_counts AS MATERIALIZED (
    SELECT fce.schedule_id, count(*)::bigint AS eligible_count
    FROM filter_canonical_eligible fce
    GROUP BY fce.schedule_id
  ),
  filter_canonical_assignments AS MATERIALIZED (
    SELECT DISTINCT b.id AS schedule_id, a.judge_id
    FROM counted_base b
    JOIN public.schedule_judge_assignments a ON a.schedule_id = b.id
      AND a.tenant_id = p_tenant_id AND a.status = 'active'
    WHERE v_needs_marks_filter
      AND b.status NOT IN ('completed', 'published')
  ),
  filter_canonical_judge_finals AS MATERIALIZED (
    SELECT a.schedule_id, a.judge_id, count(DISTINCT m.registration_id)::bigint AS final_count
    FROM filter_canonical_assignments a
    JOIN public.mark_entries m ON m.schedule_id = a.schedule_id
      AND m.judge_id = a.judge_id AND m.is_final IS TRUE
    JOIN filter_canonical_eligible fce ON fce.schedule_id = a.schedule_id
      AND fce.registration_id = m.registration_id
    GROUP BY a.schedule_id, a.judge_id
  ),
  filter_canonical_panel_counts AS MATERIALIZED (
    SELECT a.schedule_id,
      count(DISTINCT a.judge_id)::bigint AS assigned_count,
      count(DISTINCT f.judge_id) FILTER (
        WHERE f.final_count >= ec.eligible_count AND ec.eligible_count > 0
      )::bigint AS completed_judge_count
    FROM filter_canonical_assignments a
    JOIN filter_canonical_eligible_counts ec ON ec.schedule_id = a.schedule_id
    LEFT JOIN filter_canonical_judge_finals f ON f.schedule_id = a.schedule_id AND f.judge_id = a.judge_id
    GROUP BY a.schedule_id
  ),
  filter_marks AS MATERIALIZED (
    SELECT b.id AS schedule_id,
      (
        b.status IN ('completed', 'published')
        OR (
          coalesce(ec.eligible_count, 0) > 0
          AND coalesce(pc.assigned_count, 0) = b.expected_judge_count
          AND coalesce(pc.completed_judge_count, 0) >= b.expected_judge_count
        )
        OR (fip.item_id IS NOT NULL)
      ) AS marks_completed
    FROM counted_base b
    LEFT JOIN filter_canonical_eligible_counts ec ON ec.schedule_id = b.id
    LEFT JOIN filter_canonical_panel_counts pc ON pc.schedule_id = b.id
    LEFT JOIN filter_item_published fip ON fip.item_id = b.item_id
    WHERE v_needs_marks_filter
  ),
  matched_base AS MATERIALIZED (
    SELECT b.*
    FROM counted_base b
    LEFT JOIN filter_reg_counts frc ON v_needs_reg_filter AND frc.schedule_id = b.id
    LEFT JOIN filter_published fp ON v_needs_pub_filter AND fp.schedule_id = b.id
    LEFT JOIN filter_marks fm ON v_needs_marks_filter AND fm.schedule_id = b.id
    WHERE NOT v_is_post_filter OR CASE v_workflow
      WHEN 'checkin_pending' THEN coalesce(frc.active_count, 0) > coalesce(frc.verified_count, 0)
      WHEN 'checkin_done' THEN coalesce(frc.active_count, 0) > 0 AND coalesce(frc.active_count, 0) = coalesce(frc.verified_count, 0)
      WHEN 'codes_pending' THEN coalesce(frc.verified_count, 0) > coalesce(frc.coded_count, 0)
      WHEN 'codes_done' THEN coalesce(frc.verified_count, 0) > 0 AND coalesce(frc.verified_count, 0) = coalesce(frc.coded_count, 0)
      WHEN 'marks_pending' THEN NOT (coalesce(fm.marks_completed, false) OR coalesce(fp.has_published_result, false))
      WHEN 'marks_done' THEN coalesce(fm.marks_completed, false) OR coalesce(fp.has_published_result, false)
      WHEN 'published' THEN coalesce(fp.has_published_result, false)
      WHEN 'unpublished' THEN NOT coalesce(fp.has_published_result, false)
      ELSE false
    END
  ),
  result_count AS (
    SELECT CASE
      WHEN v_is_post_filter THEN count(*)::bigint
      ELSE coalesce((SELECT max(b.base_total) FROM counted_base b), 0)::bigint
    END AS total_count,
    (SELECT total_count FROM scope_total) AS festival_filter_count
    FROM matched_base
  ),
  -- Slice to the single requested page BEFORE running full enrichment
  page_candidates AS MATERIALIZED (
    SELECT m.*
    FROM matched_base m
    ORDER BY m.relevance_bucket ASC,
      CASE WHEN m.relevance_bucket = 4 THEN m.start_time END DESC NULLS LAST,
      CASE WHEN m.relevance_bucket <> 4 THEN m.start_time END ASC NULLS LAST,
      m.id ASC
    OFFSET ((v_page::bigint - 1) * v_page_size)
    LIMIT v_page_size
  ),
  registration_counts AS MATERIALIZED (
    SELECT c.id AS schedule_id,
      count(r.id) FILTER (WHERE r.status IS DISTINCT FROM 'rejected')::bigint AS active_count,
      count(r.id) FILTER (WHERE r.status IS DISTINCT FROM 'rejected' AND r.is_verified)::bigint AS verified_count,
      count(r.id) FILTER (WHERE r.status IS DISTINCT FROM 'rejected' AND r.is_verified AND r.code_letter IS NOT NULL)::bigint AS coded_count,
      count(r.id) FILTER (WHERE r.status = 'rejected')::bigint AS rejected_count
    FROM page_candidates c
    LEFT JOIN public.registrations r ON r.festival_id = c.festival_id AND r.item_id = c.item_id
    GROUP BY c.id
  ),
  assigned AS MATERIALIZED (
    SELECT DISTINCT c.id AS schedule_id, a.judge_id
    FROM page_candidates c
    JOIN public.schedule_judge_assignments a ON a.schedule_id = c.id
      AND a.tenant_id = p_tenant_id AND a.status = 'active'
    JOIN public.judges j ON j.id = a.judge_id
  ),
  eligible AS MATERIALIZED (
    SELECT c.id AS schedule_id, r.id AS registration_id
    FROM page_candidates c
    JOIN public.registrations r ON r.festival_id = c.festival_id AND r.item_id = c.item_id
    WHERE r.status IS DISTINCT FROM 'rejected' AND r.is_verified
      AND coalesce(r.code_letter, '') <> ''
  ),
  eligible_counts AS MATERIALIZED (
    SELECT e.schedule_id, count(*)::bigint AS eligible_count
    FROM eligible e GROUP BY e.schedule_id
  ),
  judge_finals AS MATERIALIZED (
    SELECT a.schedule_id, a.judge_id, count(DISTINCT m.registration_id)::bigint AS final_count
    FROM assigned a
    JOIN public.mark_entries m ON m.schedule_id = a.schedule_id
      AND m.judge_id = a.judge_id AND m.is_final IS TRUE
    JOIN eligible e ON e.schedule_id = a.schedule_id AND e.registration_id = m.registration_id
    GROUP BY a.schedule_id, a.judge_id
  ),
  judge_counts AS MATERIALIZED (
    SELECT a.schedule_id, count(*)::bigint AS assigned_judges,
      count(*) FILTER (WHERE coalesce(f.final_count, 0) >= coalesce(ec.eligible_count, 0)
        AND coalesce(ec.eligible_count, 0) > 0)::bigint AS submitted_judges
    FROM assigned a
    LEFT JOIN eligible_counts ec ON ec.schedule_id = a.schedule_id
    LEFT JOIN judge_finals f ON f.schedule_id = a.schedule_id AND f.judge_id = a.judge_id
    GROUP BY a.schedule_id
  ),
  published AS MATERIALIZED (
    SELECT c.id AS schedule_id,
      bool_or(r.published IS TRUE OR r.result_status = 'published') AS has_published_result,
      bool_or(r.collection_method = 'manual' AND (r.published IS TRUE OR r.result_status = 'published')) AS has_manual_result
    FROM page_candidates c
    JOIN public.results r ON r.schedule_id = c.id
      AND r.tenant_id = p_tenant_id AND r.festival_id = p_festival_id
    GROUP BY c.id
  ),
  page_item_published AS MATERIALIZED (
    SELECT DISTINCT res.item_id
    FROM public.results res
    WHERE res.item_id IN (SELECT DISTINCT c.item_id FROM page_candidates c WHERE c.item_id IS NOT NULL)
      AND (res.published IS TRUE OR res.result_status = 'published')
  ),
  canonical_eligible AS MATERIALIZED (
    SELECT c.id AS schedule_id, r.id AS registration_id
    FROM page_candidates c
    JOIN public.registrations r ON r.item_id = c.item_id
      AND r.status IS DISTINCT FROM 'rejected' AND r.code_letter IS NOT NULL
  ),
  canonical_eligible_counts AS MATERIALIZED (
    SELECT c.id AS schedule_id, count(ce.registration_id)::bigint AS eligible_count
    FROM page_candidates c
    LEFT JOIN canonical_eligible ce ON ce.schedule_id = c.id
    GROUP BY c.id
  ),
  canonical_assignments AS MATERIALIZED (
    SELECT DISTINCT c.id AS schedule_id, a.judge_id
    FROM page_candidates c
    JOIN public.schedule_judge_assignments a ON a.schedule_id = c.id
      AND a.tenant_id = p_tenant_id AND a.status = 'active'
  ),
  canonical_judge_finals AS MATERIALIZED (
    SELECT a.schedule_id, a.judge_id,
      count(DISTINCT m.registration_id)::bigint AS final_count
    FROM canonical_assignments a
    JOIN public.mark_entries m ON m.schedule_id = a.schedule_id
      AND m.judge_id = a.judge_id AND m.is_final IS TRUE
    JOIN canonical_eligible ce ON ce.schedule_id = a.schedule_id
      AND ce.registration_id = m.registration_id
    GROUP BY a.schedule_id, a.judge_id
  ),
  canonical_panel_counts AS MATERIALIZED (
    SELECT c.id AS schedule_id,
      count(DISTINCT a.judge_id)::bigint AS assigned_count,
      count(DISTINCT f.judge_id) FILTER (
        WHERE f.final_count >= ec.eligible_count AND ec.eligible_count > 0
      )::bigint AS completed_judge_count
    FROM page_candidates c
    JOIN canonical_eligible_counts ec ON ec.schedule_id = c.id
    LEFT JOIN canonical_assignments a ON a.schedule_id = c.id
    LEFT JOIN canonical_judge_finals f ON f.schedule_id = c.id AND f.judge_id = a.judge_id
    GROUP BY c.id, ec.eligible_count
  ),
  canonical_marks AS MATERIALIZED (
    SELECT c.id AS schedule_id,
      (
        c.status IN ('completed', 'published')
        OR (
          ec.eligible_count > 0
          AND coalesce(pc.assigned_count, 0) = c.expected_judge_count
          AND coalesce(pc.completed_judge_count, 0) >= c.expected_judge_count
        )
        OR (pip.item_id IS NOT NULL)
      ) AS marks_completed
    FROM page_candidates c
    JOIN canonical_eligible_counts ec ON ec.schedule_id = c.id
    LEFT JOIN canonical_panel_counts pc ON pc.schedule_id = c.id
    LEFT JOIN page_item_published pip ON pip.item_id = c.item_id
  ),
  page_rows AS MATERIALIZED (
    SELECT c.*,
      coalesce(rc.active_count, 0) AS active_count,
      coalesce(rc.verified_count, 0) AS verified_count,
      coalesce(rc.coded_count, 0) AS coded_count,
      coalesce(rc.rejected_count, 0) AS rejected_count,
      coalesce(jc.assigned_judges, 0) AS assigned_judges,
      coalesce(jc.submitted_judges, 0) AS submitted_judges,
      coalesce(cm.marks_completed, false) AS marks_completed,
      coalesce(pr.has_manual_result, false) AS has_manual_result,
      coalesce(pr.has_published_result, false) AS has_published_result,
      false AS is_overdue_unstarted
    FROM page_candidates c
    LEFT JOIN registration_counts rc ON rc.schedule_id = c.id
    LEFT JOIN judge_counts jc ON jc.schedule_id = c.id
    LEFT JOIN canonical_marks cm ON cm.schedule_id = c.id
    LEFT JOIN published pr ON pr.schedule_id = c.id
  )
  SELECT jsonb_build_object(
    'total_count', rc.total_count,
    'festival_total_count', rc.festival_filter_count,
    'as_of', v_now,
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.relevance_bucket,
      CASE WHEN p.relevance_bucket = 4 THEN p.start_time END DESC NULLS LAST,
      CASE WHEN p.relevance_bucket <> 4 THEN p.start_time END ASC NULLS LAST,
      p.id) FROM page_rows p), '[]'::jsonb)
  ) INTO v_result
  FROM result_count rc;

  RETURN coalesce(v_result, jsonb_build_object('total_count', 0, 'festival_total_count', 0, 'rows', '[]'::jsonb));
END;
$function$;

ALTER FUNCTION public.admin_schedule_overview_page(uuid,uuid,text,uuid,text,uuid,date,text,integer,integer,text,timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_schedule_overview_page(uuid,uuid,text,uuid,text,uuid,date,text,integer,integer,text,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_schedule_overview_page(uuid,uuid,text,uuid,text,uuid,date,text,integer,integer,text,timestamptz) TO authenticated;

COMMIT;
