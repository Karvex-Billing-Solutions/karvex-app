#!/usr/bin/env node
// Database tests: builds a throwaway PostgreSQL database, applies every migration in order, then runs
// the pgTAP files in supabase/tests. Never points at a Supabase project.
//
//   TEST_PGHOST (default 127.0.0.1)  TEST_PGPORT (default 54329)  TEST_PGUSER (default postgres)
//
// Needs psql on PATH and a local PostgreSQL 15+ server you can create databases on. pgTAP's SQL is
// downloaded once into .cache/ (it is plain SQL, no server extension needed).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const host = process.env.TEST_PGHOST || '127.0.0.1';
const port = process.env.TEST_PGPORT || '54329';
const user = process.env.TEST_PGUSER || 'postgres';
const db = process.env.TEST_PGDATABASE || 'karvex_test';

if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
  console.error(`Refusing to run: database tests only run against a local server, not ${host}.`);
  process.exit(2);
}

const psql = (args, input) => {
  const r = spawnSync('psql', ['-X', '-q', '-h', host, '-p', port, '-U', user, '-v', 'ON_ERROR_STOP=1', ...args], {
    encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PGOPTIONS: '-c client_min_messages=warning' },
  });
  return { code: r.status ?? 1, out: r.stdout ?? '', err: r.stderr ?? '' };
};
const must = (label, r) => {
  if (r.code !== 0) {
    console.error(`✗ ${label}\n${r.err || r.out}`);
    process.exit(1);
  }
};

async function pgtapSql() {
  const cache = join(root, '.cache');
  const file = join(cache, 'pgtap-1.3.3.sql');
  if (existsSync(file)) return file;
  mkdirSync(cache, { recursive: true });
  const tgz = join(cache, 'pgtap-1.3.3.tar.gz');
  const res = await fetch('https://github.com/theory/pgtap/archive/refs/tags/v1.3.3.tar.gz');
  if (!res.ok) throw new Error(`pgTAP download failed: ${res.status}`);
  writeFileSync(tgz, Buffer.from(await res.arrayBuffer()));
  const t = spawnSync('tar', ['-xzf', tgz, '-C', cache], { encoding: 'utf8' });
  if (t.status !== 0) throw new Error(`Could not unpack pgTAP: ${t.stderr}`);
  const src = readFileSync(join(cache, 'pgtap-1.3.3', 'sql', 'pgtap.sql.in'), 'utf8')
    .replace('__OS__', process.platform).replace('__VERSION__', '1.3').replace('__TAP_ROLLBACK__', 'ROLLBACK');
  writeFileSync(file, src);
  return file;
}

const tap = await pgtapSql();

must('drop old test database', psql(['-d', 'postgres', '-c', `drop database if exists ${db} with (force)`]));
must('create test database', psql(['-d', 'postgres', '-c', `create database ${db}`]));
// Roles are cluster-wide: create them once, keep them between runs.
must('roles', psql(['-d', db], `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
  end $$;`));
const stub = readFileSync(join(root, 'supabase/tests/support/supabase_stub.sql'), 'utf8').replace(/^create role .*$/gm, '');
must('Supabase stand-in', psql(['-d', db], stub));
must('pgTAP', psql(['-d', db], `create schema tap; set search_path = tap;\n${readFileSync(tap, 'utf8')}\n
  grant usage on schema tap to anon, authenticated;
  grant execute on all functions in schema tap to anon, authenticated;
  grant select on all tables in schema tap to anon, authenticated;`));

const migrations = readdirSync(join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort();
for (const m of migrations) must(`migration ${m}`, psql(['-d', db, '-f', join(root, 'supabase/migrations', m)]));
must('test helpers', psql(['-d', db, '-f', join(root, 'supabase/tests/support/helpers.sql')]));
console.log(`Applied ${migrations.length} migrations to ${db} on ${host}:${port}`);
if (process.argv.includes('--setup-only')) process.exit(0);

const only = process.argv.slice(2).find((a) => !a.startsWith('--'));
const files = readdirSync(join(root, 'supabase/tests')).filter((f) => f.endsWith('.test.sql') && (!only || f.includes(only))).sort();
let failed = 0;
let passed = 0;
for (const f of files) {
  const r = psql(['-d', db, '-t', '-A', '-c', 'set search_path = public, tap, tests', '-f', join(root, 'supabase/tests', f)]);
  const lines = r.out.split(/\r?\n/);
  const oks = lines.filter((l) => /^ok \d+/.test(l)).length;
  const bad = lines.filter((l) => /^not ok \d+/.test(l));
  const planLine = lines.find((l) => /^1\.\.\d+/.test(l));
  const planned = planLine ? Number(planLine.slice(3)) : NaN;
  const incomplete = r.code !== 0 || planned !== oks + bad.length;
  passed += oks;
  if (bad.length || incomplete) {
    failed += bad.length || 1;
    console.log(`✗ ${f}: ${oks} passed, ${bad.length} failed${incomplete ? ` (planned ${planned}, ran ${oks + bad.length})` : ''}`);
    const idx = lines.findIndex((l) => /^not ok/.test(l));
    if (idx >= 0) console.log(lines.slice(idx, idx + 12).map((l) => `    ${l}`).join('\n'));
    if (r.err.trim()) console.log(r.err.split('\n').slice(0, 12).map((l) => `    ${l}`).join('\n'));
  } else {
    console.log(`✓ ${f}: ${oks} passed`);
  }
}
console.log(`\n${passed} assertions passed, ${failed} failed, ${files.length} files`);
process.exit(failed ? 1 : 0);
