import { spawnSync } from 'node:child_process';

// Rebuilds the isolated local test database (migrations + helpers) before the integration tests.
export default function setup() {
  const r = spawnSync(process.execPath, ['scripts/db-test.mjs', '--setup-only'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`Test database setup failed:\n${r.stdout}\n${r.stderr}`);
}
