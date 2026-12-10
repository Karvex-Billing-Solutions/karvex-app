// Fails the build if anything that looks like a server-side secret ended up in the files sent to browsers.
// Prints only the file and the kind of match, never the matched text.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'dist';
const checks = [
  ['Supabase secret key', /sb_secret_[A-Za-z0-9_-]{10,}/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['service_role JWT', /eyJ[A-Za-z0-9_-]+\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g],
  ['database URL with password', /postgres(?:ql)?:\/\/[^:\s"']+:[^@\s"']+@/],
  ['Resend API key', /\bre_[A-Za-z0-9]{20,}/],
  ['Turnstile secret', /0x4AAAAAAA[A-Za-z0-9_-]{20,}SECRET/],
];

const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
walk(root);

let bad = 0;
for (const f of files) {
  if (f.endsWith('.map')) continue; // hidden source maps are not deployed (see wrangler config)
  const text = readFileSync(f, 'latin1');
  for (const [name, re] of checks) {
    if (name === 'service_role JWT') {
      for (const m of text.matchAll(re)) {
        try {
          if (JSON.parse(Buffer.from(m[1], 'base64url').toString()).role === 'service_role') { console.error(`${f}: ${name}`); bad++; }
        } catch { /* not a JWT */ }
      }
    } else if (re.test(text)) {
      console.error(`${f}: ${name}`);
      bad++;
    }
  }
}
if (bad) { console.error(`\n${bad} possible secret(s) in ${root}. Build rejected.`); process.exit(1); }
console.log(`check-dist: ${files.length} files scanned, no secrets found.`);
