const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const baseMigration = fs.readFileSync('supabase/migrations/20261029100000_admin_schedule_overview_pagination.sql', 'utf8');
const postponedMigration = fs.readFileSync('supabase/migrations/20261119120000_schedule_postponed_manual_order.sql', 'utf8');
const optimizedMigration = fs.readFileSync('supabase/migrations/20261129090000_optimize_admin_schedule_overview_page.sql', 'utf8');

async function setupDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.user')::uuid $$;
    CREATE FUNCTION public.get_my_tenant_id() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.tenant')::uuid $$;
    CREATE FUNCTION public.is_superadmin() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION public.stage_assert_admin_access() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.tenant')::uuid $$;
    CREATE TABLE public.festival_calendar(id uuid, tenant_id uuid, is_active boolean DEFAULT true);
    CREATE TABLE public.schedules(id uuid, tenant_id uuid, festival_id uuid, item_id uuid, venue_id uuid,
      start_time timestamptz, end_time timestamptz, status text, is_postponed boolean DEFAULT false,
      is_shuffle_locked boolean, is_public_visible boolean, expected_judge_count integer);
    CREATE TABLE public.items(id uuid, tenant_id uuid, festival_id uuid, item_code text,
      item_name_en text, item_name_ml text, category_codes text[]);
    CREATE TABLE public.venues(id uuid, tenant_id uuid, festival_id uuid, name text);
    CREATE TABLE public.registrations(id uuid, tenant_id uuid, festival_id uuid, item_id uuid,
      status text, is_verified boolean, code_letter text);
    CREATE TABLE public.judges(id uuid, tenant_id uuid);
    CREATE TABLE public.schedule_judge_assignments(schedule_id uuid, judge_id uuid, tenant_id uuid, status text);
    CREATE TABLE public.mark_entries(schedule_id uuid, judge_id uuid, registration_id uuid, is_final boolean, tenant_id uuid);
    CREATE TABLE public.results(schedule_id uuid, item_id uuid, tenant_id uuid, festival_id uuid,
      published boolean, result_status text, collection_method text);
    GRANT USAGE ON SCHEMA auth TO authenticated;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
    INSERT INTO public.festival_calendar VALUES ('${id(10)}','${id(1)}',true);
    INSERT INTO public.items VALUES
      ('${id(30)}','${id(1)}','${id(10)}','SP-01','Alpha Speech','ആൽഫ','{LP}'),
      ('${id(31)}','${id(1)}','${id(10)}','GN-01','General Song','ജനറൽ','{GN}'),
      ('${id(32)}','${id(1)}','${id(10)}','JR-01','Junior Story','ജൂനിയർ','{JUNIOR}'),
      ('${id(33)}','${id(1)}','${id(10)}','HS-01','Postponed Quiz','ക്വിസ്','{HS}');
    INSERT INTO public.venues VALUES ('${id(60)}','${id(1)}','${id(10)}','Stage A'),('${id(61)}','${id(1)}','${id(10)}','Stage B');
    INSERT INTO public.schedules VALUES
      ('${id(20)}','${id(1)}','${id(10)}','${id(30)}','${id(60)}',now()-interval '1 day',now()-interval '23 hours','scheduled',false,false,true,1),
      ('${id(21)}','${id(1)}','${id(10)}','${id(31)}','${id(61)}',now()+interval '1 hour',now()+interval '2 hours','ongoing',false,false,true,1),
      ('${id(22)}','${id(1)}','${id(10)}','${id(32)}','${id(60)}',now()+interval '1 day',now()+interval '1 day 1 hour','scheduled',false,false,true,1),
      ('${id(23)}','${id(1)}','${id(10)}','${id(30)}','${id(60)}',now()-interval '2 days',now()-interval '47 hours','completed',false,false,true,1),
      ('${id(24)}','${id(1)}','${id(10)}','${id(30)}','${id(61)}',now()-interval '3 days',now()-interval '71 hours','paused',false,false,true,1),
      ('${id(25)}','${id(1)}','${id(10)}','${id(33)}','${id(60)}',now()+interval '2 days',now()+interval '2 days 1 hour','scheduled',true,false,true,1),
      ('${id(26)}','${id(1)}','${id(10)}','${id(31)}','${id(61)}',now()+interval '3 days',now()+interval '3 days 1 hour','scheduled',false,false,true,1);
    INSERT INTO public.registrations VALUES
      ('${id(40)}','${id(1)}','${id(10)}','${id(30)}','approved',true,'A'),
      ('${id(41)}','${id(2)}','${id(10)}','${id(30)}','pending',false,null),
      ('${id(42)}','${id(1)}','${id(10)}','${id(30)}','rejected',true,'B'),
      ('${id(43)}','${id(1)}','${id(10)}','${id(31)}','approved',true,'A'),
      ('${id(44)}','${id(1)}','${id(10)}','${id(32)}','approved',true,null),
      ('${id(45)}','${id(2)}','${id(10)}','${id(32)}','approved',true,'B');
    INSERT INTO public.judges VALUES ('${id(80)}','${id(1)}');
    INSERT INTO public.schedule_judge_assignments VALUES ('${id(22)}','${id(80)}','${id(1)}','active');
    INSERT INTO public.mark_entries VALUES ('${id(22)}','${id(80)}','${id(45)}',true,'${id(1)}');
    INSERT INTO public.results VALUES ('${id(26)}','${id(31)}','${id(1)}','${id(10)}',true,'published','manual');
  `);
  await db.exec(baseMigration);
  await db.exec(postponedMigration);
  return db;
}

test('optimized admin_schedule_overview_page matches 20261119120000 across all 11 workflow filters and executes fast at scale', async () => {
  const db = await setupDb();
  try {
    await db.exec(`
      SET ROLE authenticated;
      SELECT set_config('test.user','${id(99)}',false),set_config('test.tenant','${id(1)}',false);
    `);

    const fixedNow = '2026-11-29T10:00:00Z';
    const statuses = [
      null,
      'scheduled',
      'ongoing',
      'completed',
      'postponed',
      'checkin_pending',
      'checkin_done',
      'codes_pending',
      'codes_done',
      'marks_pending',
      'marks_done',
      'published',
    ];

    const callAll = async () => {
      const out = {};
      for (const status of statuses) {
        const { rows } = await db.query(
          `SELECT public.admin_schedule_overview_page('${id(1)}','${id(10)}',NULL,NULL,NULL,NULL,NULL,$1,1,25,'Asia/Kolkata',$2) AS page`,
          [status, fixedNow],
        );
        out[status ?? 'all'] = rows[0].page;
      }
      return out;
    };

    const before = await callAll();

    await db.exec('RESET ROLE;');
    await db.exec(optimizedMigration);
    await db.exec(`
      SET ROLE authenticated;
      SELECT set_config('test.user','${id(99)}',false),set_config('test.tenant','${id(1)}',false);
    `);

    const after = await callAll();

    for (const status of statuses) {
      const key = status ?? 'all';
      assert.deepEqual(after[key], before[key], `exact output parity for workflow=${key}`);
    }

    // Verify new 'unpublished' filter returns exact complement of 'published'
    const { rows: unpubRows } = await db.query(
      `SELECT public.admin_schedule_overview_page('${id(1)}','${id(10)}',NULL,NULL,NULL,NULL,NULL,'unpublished',1,25,'Asia/Kolkata',$1) AS page`,
      [fixedNow],
    );
    const unpubPage = unpubRows[0].page;
    assert.equal(unpubPage.total_count + after.published.total_count, after.all.total_count);
    assert.equal(unpubPage.rows.every((row) => row.has_published_result === false), true);
    const publishedIds = new Set(after.published.rows.map((row) => row.id));
    assert.equal(unpubPage.rows.some((row) => publishedIds.has(row.id)), false);

    // Scale check: add 200 schedules + 2000 registrations + 2000 mark_entries and run marks_pending
    await db.exec('RESET ROLE;');
    await db.exec(`
      INSERT INTO public.items
      SELECT gen_random_uuid(),'${id(1)}','${id(10)}','IT-'||n,'Bulk Item '||n,'ബൾക്ക് '||n,ARRAY['HS']
      FROM generate_series(1,200) n;

      INSERT INTO public.schedules
      SELECT gen_random_uuid(),'${id(1)}','${id(10)}',i.id,'${id(60)}',now()+make_interval(mins=>(row_number() over ())::int),
        now()+make_interval(mins=>(row_number() over ())::int + 30),'scheduled',false,false,true,1
      FROM public.items i WHERE i.item_code LIKE 'IT-%';

      INSERT INTO public.registrations
      SELECT gen_random_uuid(),'${id(1)}','${id(10)}',i.id,'approved',true,chr(65 + (n % 20))
      FROM public.items i, generate_series(1,10) n WHERE i.item_code LIKE 'IT-%';

      INSERT INTO public.schedule_judge_assignments
      SELECT s.id,'${id(80)}','${id(1)}','active'
      FROM public.schedules s JOIN public.items i ON i.id=s.item_id WHERE i.item_code LIKE 'IT-%';

      INSERT INTO public.mark_entries
      SELECT s.id,'${id(80)}',r.id,true,'${id(1)}'
      FROM public.schedules s
      JOIN public.items i ON i.id=s.item_id
      JOIN public.registrations r ON r.item_id=i.id
      WHERE i.item_code LIKE 'IT-%';

      SET ROLE authenticated;
      SELECT set_config('test.user','${id(99)}',false),set_config('test.tenant','${id(1)}',false);
    `);

    const start = Date.now();
    for (const wf of ['marks_pending', 'marks_done', 'checkin_pending', 'codes_pending', 'published', 'unpublished']) {
      const { rows } = await db.query(
        `SELECT public.admin_schedule_overview_page('${id(1)}','${id(10)}',NULL,NULL,NULL,NULL,NULL,$1,1,25,'Asia/Kolkata',$2) AS page`,
        [wf, fixedNow],
      );
      assert.ok(rows[0].page.rows.length <= 25);
    }
    const elapsedMs = Date.now() - start;
    assert.ok(elapsedMs < 3000, `6 workflow filters across 200+ schedules & 2000+ mark_entries took ${elapsedMs}ms`);
  } finally {
    await db.close();
  }
});
