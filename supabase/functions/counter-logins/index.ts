// Counter logins: the shop owner creates, resets or removes billing-only logins (username + password).
// Runs on Supabase Edge Functions with the service role key, which never reaches the browser.
// What a counter login may see and do is enforced by the database (migration 20261217000001_counter_role.sql).
//
// POST { action: 'create', business_id, username, password }
// POST { action: 'set_password', business_id, user_id, password }
// POST { action: 'remove', business_id, user_id }
import { createClient } from 'jsr:@supabase/supabase-js@2';

const COUNTER_DOMAIN = 'counter.karvex.in'; // internal sign-in address only; no email is ever sent to it
const MAX_COUNTERS = 5;
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;
const ALLOWED_ORIGINS = new Set([
  'https://karvex-shop-staging.karvex.workers.dev',
  'https://karvex-staging.karvex.workers.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

const url = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

function cors(origin: string | null): Record<string, string> {
  const extra = (Deno.env.get('COUNTER_ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = origin && (ALLOWED_ORIGINS.has(origin) || extra.includes(origin));
  return {
    ...(ok ? { 'Access-Control-Allow-Origin': origin! } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get('Origin')), 'Content-Type': 'application/json' };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
  const fail = (status: number, message: string) => reply(status, { error: message });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return fail(405, 'Method not allowed');

  // Who is calling: their own token, checked by Supabase Auth.
  const auth = req.headers.get('Authorization') ?? '';
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: who, error: whoErr } = await caller.auth.getUser();
  if (whoErr || !who.user) return fail(401, 'Please sign in again.');

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail(400, 'Invalid request.'); }
  const action = String(body.action ?? '');
  const businessId = String(body.business_id ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) return fail(400, 'Invalid business.');

  // Only the owner of this business manages its counter logins.
  const { data: me } = await admin.from('business_members').select('role')
    .eq('business_id', businessId).eq('user_id', who.user.id).maybeSingle();
  if (me?.role !== 'owner') return fail(403, 'Only the owner can manage counter logins.');
  // Counter logins are a KARVEX Shop feature only.
  const { data: biz } = await admin.from('businesses').select('product').eq('id', businessId).single();
  if (biz?.product !== 'shop') return fail(403, 'Counter logins are available in KARVEX Shop only.');

  const password = String(body.password ?? '');
  const passwordProblem = password.length < 8 ? 'The password needs at least 8 characters.'
    : password.length > 72 ? 'The password is too long (72 characters at most).' : '';

  // A counter login of this business, for reset and remove.
  const counterOf = async (userId: string) => {
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
    const { data } = await admin.from('business_members').select('role')
      .eq('business_id', businessId).eq('user_id', userId).maybeSingle();
    return data?.role === 'counter';
  };

  if (action === 'create') {
    const username = String(body.username ?? '').trim().toLowerCase();
    if (!USERNAME_RE.test(username)) {
      return fail(400, 'Username: 3 to 30 letters, digits, ".", "-" or "_", starting with a letter or digit.');
    }
    if (passwordProblem) return fail(400, passwordProblem);
    const { count } = await admin.from('business_members').select('user_id', { count: 'exact', head: true })
      .eq('business_id', businessId).eq('role', 'counter');
    if ((count ?? 0) >= MAX_COUNTERS) return fail(400, `A shop can have at most ${MAX_COUNTERS} counter logins.`);

    const { data: created, error } = await admin.auth.admin.createUser({
      email: `${username}@${COUNTER_DOMAIN}`,
      password,
      email_confirm: true,
      app_metadata: { kind: 'counter' },
      user_metadata: { name: username, product: 'shop' },
    });
    if (error || !created.user) {
      const taken = /already|registered|exists/i.test(error?.message ?? '');
      return fail(taken ? 409 : 500, taken ? 'This username is taken. Choose another one.' : 'The login could not be created. Try again.');
    }
    const { error: memberErr } = await admin.from('business_members')
      .insert({ business_id: businessId, user_id: created.user.id, role: 'counter' });
    if (memberErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return fail(500, 'The login could not be created. Try again.');
    }
    return reply(200, { user_id: created.user.id, username });
  }

  if (action === 'set_password') {
    const userId = String(body.user_id ?? '');
    if (!(await counterOf(userId))) return fail(404, 'Counter login not found.');
    if (passwordProblem) return fail(400, passwordProblem);
    const { error } = await admin.auth.admin.updateUserById(userId, { password });
    if (error) return fail(500, 'The password could not be changed. Try again.');
    return reply(200, { ok: true });
  }

  if (action === 'remove') {
    const userId = String(body.user_id ?? '');
    if (!(await counterOf(userId))) return fail(404, 'Counter login not found.');
    // Bills it made stay (their created_by is cleared); the login and its membership go.
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) return fail(500, 'The login could not be removed. Try again.');
    return reply(200, { ok: true });
  }

  return fail(400, 'Unknown action.');
});
