import { useEffect, useRef } from 'react';
import { captchaEnabled, env } from '@/lib/env';

// Cloudflare Turnstile (bot check) on sign-in, sign-up and password reset. Used only when
// VITE_TURNSTILE_SITE_KEY is set and CAPTCHA protection is turned on in Supabase Auth with the
// matching secret key. The script is loaded only on these screens.

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
}
declare global { interface Window { turnstile?: TurnstileApi } }

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loading = null; reject(new Error('Could not load the security check')); };
    document.head.appendChild(s);
  });
  return loading;
}


/** Renders the check; calls onToken with a fresh token, or '' when it expires. Change resetKey to get a new token. */
export default function Turnstile({ onToken, resetKey }: { onToken: (token: string) => void; resetKey: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useRef<string | null>(null);
  const cb = useRef(onToken);
  useEffect(() => { cb.current = onToken; }, [onToken]);

  useEffect(() => {
    if (!captchaEnabled) return;
    let cancelled = false;
    loadScript().then(() => {
      if (cancelled || !ref.current || !window.turnstile) return;
      id.current = window.turnstile.render(ref.current, {
        sitekey: env!.turnstileSiteKey,
        callback: (t: string) => cb.current(t),
        'expired-callback': () => cb.current(''),
        'error-callback': () => cb.current(''),
      });
    }).catch(() => cb.current(''));
    return () => {
      cancelled = true;
      if (id.current && window.turnstile) window.turnstile.remove(id.current);
      id.current = null;
    };
  }, []);

  useEffect(() => {
    if (resetKey && id.current && window.turnstile) { window.turnstile.reset(id.current); cb.current(''); }
  }, [resetKey]);

  if (!captchaEnabled) return null;
  return <div ref={ref} className="flex justify-center min-h-[65px]" />;
}
