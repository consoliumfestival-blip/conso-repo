const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('category trophy migration keeps mode off and protects the toggle', () => {
  const sql = read('supabase/migrations/20261120090000_festival_category_trophy_mode.sql');
  assert.match(sql, /category_trophy_enabled boolean not null default false/i);
  assert.match(sql, /super_set_festival_category_trophy_mode/i);
  assert.match(sql, /public\.is_superadmin\(\) is distinct from true/i);
  assert.match(sql, /array_length\(i\.category_codes, 1\).*<> 1/s);
  assert.match(sql, /upper\(btrim\(c\.code\)\).*upper\(btrim\(i\.category_codes\[1\]\)\)/s);
});

test('category standings exclude General and use the public visibility gate', () => {
  const sql = read('supabase/migrations/20261120090000_festival_category_trophy_mode.sql');
  assert.match(sql, /upper\(btrim\(c\.code\)\) not in \('GN', 'GENERAL'\)/i);
  assert.match(sql, /p_public is false or fs\.public_visible is true/i);
  assert.match(sql, /coalesce\(r\.public_visible, false\) is true/i);
  assert.match(sql, /reg\.status is distinct from 'rejected'/i);
});

test('backend standings keep hidden published results for admins only while mode is on', () => {
  const migrationDir = path.join(root, 'supabase/migrations');
  const files = fs.readdirSync(migrationDir).filter((name) => name.endsWith('_category_trophy_backend_visibility.sql'));
  assert.equal(files.length, 1);
  const sql = read(path.join('supabase/migrations', files[0]));
  assert.equal((sql.match(/p_public is false or coalesce\(r\.public_visible, false\) is true/gi) ?? []).length, 2);
  assert.match(sql, /sum\(rr\.points_awarded\)/i);
  assert.match(sql, /where fs\.category_trophy_enabled is true/i);
  assert.match(sql, /public\.get_my_tenant_id\(\) is distinct from p_tenant_id/i);
});

test('admin public standings preserve the public scoring query and restrict access', () => {
  const source = read('supabase/migrations/20261120154146_category_trophy_backend_visibility.sql');
  const migrationFiles = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((name) => name.endsWith('_admin_public_category_standings.sql'));
  assert.equal(migrationFiles.length, 1);
  const migration = read(path.join('supabase/migrations', migrationFiles[0]));
  const existing = source.split('as $$\n')[1].split('\n$$;')[0]
    .replaceAll('(p_public is false or coalesce(r.public_visible, false) is true)', 'coalesce(r.public_visible, false) is true')
    .replace('    and (p_public is false or fs.public_visible is true)\n', '');
  assert.ok(migration.includes(existing));
  assert.match(migration, /get_my_tenant_id\(\) is distinct from p_tenant_id/i);
  assert.match(migration, /revoke all on function public\.get_admin_public_category_trophy_standings\(uuid, uuid\) from public, anon/i);
});

test('active item category assignments stay valid while the mode is enabled', () => {
  const sql = read('supabase/migrations/20261120090400_category_trophy_item_category_guard.sql');
  assert.match(sql, /before insert or update of festival_id, category_codes, is_active/i);
  assert.match(sql, /exactly one valid category code per active item/i);
});

test('UI only renders category standings through the new service hook', () => {
  const board = read('src/components/leaderboard/CategoryTrophyBoard.tsx');
  const service = read('src/services/categoryTrophyService.ts');
  assert.match(service, /get_public_category_trophy_standings/);
  assert.match(service, /get_admin_category_trophy_standings/);
  assert.match(board, /mode\.data\?\.enabled !== true/);
  assert.match(board, /General is counted only in Overall Champion/);
});
