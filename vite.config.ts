import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

/** Production builds must have real, safe settings; never fall back to anything. */
function checkEnv(env: Record<string, string>): void {
  const url = env.VITE_SUPABASE_URL ?? '';
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '';
  const problems: string[] = [];
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(url)) problems.push('VITE_SUPABASE_URL must be an https:// origin');
  if (key.length < 20) problems.push('VITE_SUPABASE_PUBLISHABLE_KEY is missing');
  if (key.startsWith('sb_secret_')) problems.push('VITE_SUPABASE_PUBLISHABLE_KEY is a SECRET key; use the publishable key');
  try {
    const part = key.split('.')[1];
    if (part && JSON.parse(Buffer.from(part, 'base64url').toString()).role === 'service_role') {
      problems.push('VITE_SUPABASE_PUBLISHABLE_KEY is the service_role key; use the anon/publishable key');
    }
  } catch { /* not a JWT */ }
  // Deployed builds say where they go, and always have the sign-in CAPTCHA: Turnstile must never be
  // switched off by a missing variable.
  const appEnv = env.VITE_APP_ENV ?? '';
  if (appEnv !== 'staging' && appEnv !== 'production') problems.push('VITE_APP_ENV must be "staging" or "production"');
  if (!(env.VITE_TURNSTILE_SITE_KEY ?? '').trim()) problems.push('VITE_TURNSTILE_SITE_KEY is missing (sign-in CAPTCHA)');
  for (const k of Object.keys(env)) {
    if (k.startsWith('VITE_') && /SECRET|SERVICE_ROLE|PRIVATE|PASSWORD/i.test(k)) problems.push(`${k} looks like a secret; VITE_ variables are public`);
  }
  if (problems.length) throw new Error(`Refusing to build for production:\n- ${problems.join('\n- ')}`);
}

const origin = (u: string | undefined) => {
  try { return u ? new URL(u).origin : ''; } catch { return ''; }
};

/** Security and cache headers for Cloudflare static assets (dist/_headers). */
function headersPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'karvex-headers',
    apply: 'build',
    generateBundle() {
      const supabase = origin(env.VITE_SUPABASE_URL);
      const sentry = origin(env.VITE_SENTRY_DSN?.replace(/\/\/[^@]*@/, '//'));
      const turnstile = env.VITE_TURNSTILE_SITE_KEY ? 'https://challenges.cloudflare.com' : '';
      const csp = [
        "default-src 'self'",
        `script-src 'self'${turnstile ? ` ${turnstile}` : ''}`,
        // Inline styles: printed invoices and reports are full documents with their own <style>.
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        `connect-src 'self' ${supabase} ${supabase.replace(/^https:/, 'wss:')}${sentry ? ` ${sentry}` : ''}`,
        `frame-src 'self'${turnstile ? ` ${turnstile}` : ''}`,
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        'upgrade-insecure-requests',
      ].join('; ');
      const common = [
        `  Content-Security-Policy: ${csp}`,
        '  Strict-Transport-Security: max-age=31536000; includeSubDomains',
        '  X-Content-Type-Options: nosniff',
        '  X-Frame-Options: DENY',
        '  Referrer-Policy: strict-origin-when-cross-origin',
        '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
        '  Cross-Origin-Opener-Policy: same-origin',
        '  Cross-Origin-Resource-Policy: same-origin',
      ];
      const source = [
        '/*', ...common, '  Cache-Control: no-cache',
        '',
        // File names under /assets carry a content hash, so they can be cached for good.
        // "! Cache-Control" drops the no-cache rule above for these files (Cloudflare _headers syntax).
        '/assets/*', '  ! Cache-Control', '  Cache-Control: public, max-age=31536000, immutable',
        '',
      ].join('\n');
      this.emitFile({ type: 'asset', fileName: '_headers', source });
    },
  };
}

export default defineConfig(({ mode, command }) => {
  // End-to-end test builds read only their own settings (tests/e2e/env), never .env.local.
  const envDir = mode.startsWith('e2e') ? 'tests/e2e/env' : process.cwd();
  const env = loadEnv(mode, envDir, 'VITE_');
  if (command === 'build' && mode === 'production') checkEnv(env);
  return {
    envDir,
    plugins: [react(), headersPlugin(env)],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    build: {
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            supabase: ['@supabase/supabase-js'],
            query: ['@tanstack/react-query', 'zod'],
          },
        },
      },
    },
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
  };
});
