// KARVEX's internal administration: customers, their plans, manual plan activation, suspension, prices
// and the history of every admin action. Shows account and plan data only, never customers' records.
// Every action is checked by the database (platform admin + two-step verification) and logged there.
import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, ShieldCheck } from 'lucide-react';
import * as api from '@/lib/api';
import { requestKey, useDebounced } from '@/lib/hooks';
import { formatINR, fmtDay, todayISO } from '@/lib/format';
import { fmtDateTime, stateLabel, statePill } from '@/lib/license';
import { PRODUCT_NAMES, customerAppUrl, isTestDatabase, type Product } from '@/lib/config';
import { env } from '@/lib/env';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import Pager from '@/components/Pager';
import TwoStepSetup from '@/components/TwoStepSetup';
import AdminSecurity from '@/views/AdminSecurity';
import { supabase } from '@/lib/supabase';
import { adminSessionOver, secondStepAt } from '@/lib/adminSession';
import { LoadError } from '@/components/QueryState';
import { useToast } from '@/components/toast-context';
import { useConfirm } from '@/components/confirm-context';

const PAGE = 25;
const STATES = ['all', 'trial', 'pro', 'expired', 'suspended', 'none'] as const;
const PLAN_NAMES: Record<string, string> = {
  pro_1y: 'Pro 1 year', pro_2y: 'Pro 2 years', pro_3y: 'Pro 3 years',
};

function usePlans(userId: string) {
  return useQuery({ queryKey: ['u', userId, 'admin', 'plans'], queryFn: api.adminPlans, staleTime: 60_000 });
}

interface Props {
  userId: string;
  email: string;
  onSignOut: () => void | Promise<void>;
  /** Ends the sign-in and tells the sign-in screen why. */
  onTimeout: (reason: string) => void | Promise<void>;
}

const ACTIVITY_KEY = 'karvex-admin-activity';

/** Ends the admin sign-in after 30 idle minutes, or 12 hours after the code was entered. Shared across tabs. */
function useAdminSessionLimits(onTimeout: (reason: string) => void | Promise<void>) {
  const end = useRef(onTimeout);
  useEffect(() => { end.current = onTimeout; }, [onTimeout]);
  useEffect(() => {
    let ended = false;
    const touch = () => localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
    touch();
    const check = async () => {
      if (ended) return;
      const last = Number(localStorage.getItem(ACTIVITY_KEY)) || Date.now();
      const { data } = await supabase!.auth.getSession();
      const reason = adminSessionOver(Date.now(), last, data.session ? secondStepAt(data.session.access_token) : null);
      if (reason) { ended = true; await end.current(reason); }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    for (const e of events) window.addEventListener(e, touch, { passive: true });
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(() => void check(), 30_000);
    return () => {
      for (const e of events) window.removeEventListener(e, touch);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, []);
}

/** Says which database this panel changes, so staging and production are not mixed up. */
function EnvironmentLabel() {
  const test = isTestDatabase(env?.supabaseUrl);
  return (
    <p className={`px-4 py-1.5 text-center text-sm font-semibold text-white ${test ? 'bg-emerald-700' : 'bg-red-700'}`}>
      {test ? 'STAGING – test data' : 'PRODUCTION – real customers'}
    </p>
  );
}

export default function AdminPanel({ userId, email, onSignOut, onTimeout }: Props) {
  useAdminSessionLimits(onTimeout);
  const [view, setView] = useState<'customers' | 'security'>('customers');
  const status = useQuery({ queryKey: ['u', userId, 'admin', 'status'], queryFn: api.platformAdminStatus, staleTime: 60_000 });
  const qc = useQueryClient();

  const frame = (body: React.ReactNode) => (
    <div className="min-h-screen bg-slate-100 font-sans text-slate-800">
      <EnvironmentLabel />
      <header className="bg-slate-950 text-white px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-amber-300" />
          <span className="font-semibold">KARVEX Admin</span>
          <span className="rounded-full border border-amber-400/60 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">Restricted</span>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-slate-300">{email}</span>
          {status.data === 'ok' && (
            <button type="button" className="text-white hover:underline" onClick={() => setView(view === 'security' ? 'customers' : 'security')}>
              {view === 'security' ? 'Customers' : 'Security'}
            </button>
          )}
          <a href={customerAppUrl(window.location.hostname)} className="text-slate-300 hover:text-white hover:underline">Customer app</a>
          <button className="btn btn-secondary" onClick={() => onSignOut()}>Sign out</button>
        </div>
      </header>
      <main className="p-4 sm:p-6 max-w-[1200px] mx-auto space-y-4">{body}</main>
    </div>
  );

  if (status.isError) return frame(<div className="card p-3"><LoadError error={status.error} onRetry={() => status.refetch()} /></div>);
  if (!status.data) return frame(<div className="card"><p className="px-4 py-8 text-center text-sm text-slate-500">Loading…</p></div>);
  if (status.data === 'none') return frame(<div className="card p-6 text-sm text-slate-700">This account does not have access to KARVEX administration.</div>);
  if (status.data === 'mfa_required') {
    return frame(
      <div className="card p-6 text-sm text-slate-700 space-y-3">
        <p className="font-semibold text-slate-900">Two-step verification required</p>
        <p>Administration needs a sign-in confirmed with a code from an authenticator app (Google Authenticator,
          Microsoft Authenticator and others). Set it up here once; after that, every sign-in asks for a code.</p>
        <TwoStepSetup onDone={() => qc.invalidateQueries({ queryKey: ['u', userId, 'admin', 'status'] })} />
      </div>,
    );
  }
  return frame(view === 'security'
    ? <AdminSecurity email={email} onNoAuthenticator={() => { setView('customers'); void qc.invalidateQueries({ queryKey: ['u', userId, 'admin', 'status'] }); }} />
    : <AdminHome userId={userId} />);
}

function AdminHome({ userId }: { userId: string }) {
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const [state, setState] = useState<(typeof STATES)[number]>('all');
  const [page, setPage] = useState(0);
  const [logPage, setLogPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  // This admin is KARVEX's only. The database can hold other products' accounts; they are not listed here.
  const product: Product = 'suite';

  const overview = useQuery({ queryKey: ['u', userId, 'admin', 'overview'], queryFn: api.adminOverview });
  const customers = useQuery({
    queryKey: ['u', userId, 'admin', 'customers', product, search, state, page], placeholderData: keepPreviousData,
    queryFn: () => api.adminCustomers(search, state, PAGE, page * PAGE, product),
  });
  const log = useQuery({
    queryKey: ['u', userId, 'admin', 'log', logPage], placeholderData: keepPreviousData,
    queryFn: () => api.adminActionLog(PAGE, logPage * PAGE),
  });
  const o = overview.data && (overview.data.byProduct[product] ?? { customers: 0, trial: 0, pro: 0, expired: 0, suspended: 0 });

  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        {([['Registered customers', o?.customers], ['Active trials', o?.trial], ['Active Pro', o?.pro], ['Expired', o?.expired], ['Suspended', o?.suspended]] as const)
          .map(([label, n]) => (
            <div key={label} className="stat"><p className="stat-label">{label}</p><p className="stat-value text-slate-900">{n ?? '—'}</p></div>
          ))}
      </div>
      {overview.isError && <LoadError error={overview.error} onRetry={() => overview.refetch()} />}

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h3 className="card-title">{PRODUCT_NAMES[product]} customers</h3>
            <p className="text-xs text-slate-500">Accounts and plans only. Business records are not visible here.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-48 sm:w-64">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input value={query} maxLength={200} onChange={(e) => { setQuery(e.target.value); setPage(0); }} aria-label="Search customers" placeholder="Search company, email or user id" className={`${inputClass} pl-9`} />
            </div>
            <select aria-label="Plan state" className={`${inputClass} !w-auto`} value={state} onChange={(e) => { setState(e.target.value as typeof state); setPage(0); }}>
              {STATES.map((s) => <option key={s} value={s}>{s === 'all' ? 'All states' : stateLabel[s]}</option>)}
            </select>
          </div>
        </div>
        {customers.isError && <div className="p-3"><LoadError error={customers.error} onRetry={() => customers.refetch()} /></div>}
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Company</th><th>Email</th><th>Signed up</th><th>State</th><th>Trial ends</th><th>Paid until</th><th className="text-right">Businesses</th></tr></thead>
            <tbody>
              {customers.isPending && <tr><td colSpan={7} className="empty-state">Loading…</td></tr>}
              {customers.data?.rows.length === 0 && <tr><td colSpan={7} className="empty-state">No customers match.</td></tr>}
              {customers.data?.rows.map((c) => (
                <tr key={c.userId} className="cursor-pointer" onClick={() => setOpenId(c.userId)}>
                  <td className="text-slate-800 break-words max-w-[16rem]">{c.companyNames.join(', ') || '—'}</td>
                  <td className="text-slate-800">{c.email}{!c.emailConfirmedAt && <span className="ml-2 pill pill-neutral">unverified</span>}</td>
                  <td className="whitespace-nowrap text-slate-500">{fmtDay(c.createdAt.slice(0, 10))}</td>
                  <td><span className={`pill ${statePill[c.state]}`}>{stateLabel[c.state]}</span></td>
                  <td className="whitespace-nowrap text-slate-600">{c.trialEndsAt ? fmtDateTime(c.trialEndsAt) : '—'}</td>
                  <td className="whitespace-nowrap text-slate-600">{c.paidUntil ? fmtDateTime(c.paidUntil) : '—'}</td>
                  <td className="text-right">{c.businesses}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} size={PAGE} count={customers.data?.count ?? 0} onPage={setPage} loading={customers.isFetching} />
      </div>

      <Prices userId={userId} product={product} />

      <div className="card overflow-hidden">
        <div className="card-header"><div><h3 className="card-title">Admin history</h3><p className="text-xs text-slate-500">Every activation, suspension and price change</p></div></div>
        {log.isError && <div className="p-3"><LoadError error={log.error} onRetry={() => log.refetch()} /></div>}
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Customer</th><th>Details</th></tr></thead>
            <tbody>
              {log.data?.rows.length === 0 && <tr><td colSpan={5} className="empty-state">Nothing yet.</td></tr>}
              {log.data?.rows.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap text-slate-500">{fmtDateTime(a.at)}</td>
                  <td className="text-slate-600">{a.adminEmail}</td>
                  <td className="text-slate-800">{a.action}</td>
                  <td className="text-slate-600">{a.customerEmail || '—'}</td>
                  <td className="text-xs text-slate-500 break-all">{describeDetails(a.details)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={logPage} size={PAGE} count={log.data?.count ?? 0} onPage={setLogPage} loading={log.isFetching} />
      </div>

      <CustomerModal userId={userId} customerId={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

function describeDetails(d: Record<string, unknown>): string {
  return Object.entries(d).filter(([, v]) => v !== null && v !== '').map(([k, v]) => `${k}: ${String(v)}`).join(' · ');
}

function Prices({ userId, product }: { userId: string; product: Product }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const all = usePlans(userId);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: ({ plan, price }: { plan: string; price: number | null }) => api.adminSetPrice(plan, price),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['u', userId] }),
  });
  const plans = (all.data ?? []).filter((p) => p.product === product);
  return (
    <div className="card">
      <div className="card-header"><div><h3 className="card-title">{PRODUCT_NAMES[product]} prices</h3><p className="text-xs text-slate-500">Leave empty to show “Price to be announced” to customers</p></div></div>
      {all.isError && <div className="p-3"><LoadError error={all.error} onRetry={() => all.refetch()} /></div>}
      <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
        {plans.map((p) => {
          const value = edit[p.code] ?? (p.priceInr != null ? String(p.priceInr) : '');
          return (
            <form key={p.code} className="flex items-end gap-2" onSubmit={async (e) => {
              e.preventDefault();
              const price = value.trim() === '' ? null : Number(value);
              if (price !== null && !(price > 0)) { notify('Enter a price above zero, or leave it empty', 'error'); return; }
              try {
                await save.mutateAsync({ plan: p.code, price });
                notify(`${p.name}: price ${price === null ? 'hidden' : formatINR(price)}`);
              } catch (err) { notify(api.friendlyError(err).message, 'error'); }
            }}>
              <Field label={`${PLAN_NAMES[p.code] ?? p.name} (₹)`} className="flex-1">
                <input type="number" min={1} step="0.01" className={inputClass} value={value} onChange={(e) => setEdit({ ...edit, [p.code]: e.target.value })} />
              </Field>
              <button className="btn btn-secondary" disabled={save.isPending}>Save</button>
            </form>
          );
        })}
      </div>
    </div>
  );
}

function CustomerModal({ userId, customerId, onClose }: { userId: string; customerId: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const { ask } = useConfirm();
  const detail = useQuery({
    queryKey: ['u', userId, 'admin', 'customer', customerId], queryFn: () => api.adminCustomer(customerId!), enabled: !!customerId,
  });
  const allPlans = usePlans(userId);
  const [form, setForm] = useState({ plan: '', amount: '', reference: '', paymentDate: todayISO(), note: '' });
  const key = useRef(requestKey());
  const refresh = () => qc.invalidateQueries({ queryKey: ['u', userId, 'admin'] });
  const activate = useMutation({ mutationFn: (a: api.ActivationInput) => api.adminActivatePlan(a, key.current), onSuccess: refresh });
  const suspend = useMutation({ mutationFn: (a: { suspend: boolean; reason: string }) => api.adminSetSuspended(customerId!, a.suspend, a.reason), onSuccess: refresh });
  const team = useMutation({ mutationFn: (a: { id: string; on: boolean }) => api.adminSetTeam(a.id, a.on), onSuccess: refresh });
  const c = detail.data;
  // Only the plans of the customer's own product can be activated for them.
  const plans = (allPlans.data ?? []).filter((p) => p.product === c?.product);
  const plan = plans.find((p) => p.code === form.plan) ?? plans[0];

  const submitActivation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!c) return;
    if (!plan) { notify('Plans are still loading. Try again in a moment.', 'error'); return; }
    const amount = Number(form.amount);
    if (!(amount > 0)) { notify('Enter the amount received', 'error'); return; }
    if (form.reference.trim().length < 3) { notify('Enter the payment reference', 'error'); return; }
    const ok = await ask({
      title: `Activate ${PLAN_NAMES[plan.code] ?? plan.name}?`,
      message: `${c.email} · ${formatINR(amount)}${plan.priceInr != null && amount !== plan.priceInr ? ` (list price ${formatINR(plan.priceInr)})` : ''} · ref ${form.reference.trim()}. ${c.state === 'pro' ? 'The new period starts when the current plan ends.' : 'The plan starts now.'}`,
      confirmLabel: 'Activate',
      inputLabel: 'Type ACTIVATE to confirm',
      required: true,
    });
    if (ok === null) return;
    if (ok.trim().toUpperCase() !== 'ACTIVATE') { notify('Not activated: confirmation text did not match', 'error'); return; }
    try {
      const r = await activate.mutateAsync({ userId: c.userId, plan: plan.code, amount, reference: form.reference.trim(), paymentDate: form.paymentDate, note: form.note.trim() });
      notify(`${r.replayed ? 'Already activated' : 'Activated'}: valid until ${fmtDateTime(r.expiresAt)}`);
      key.current = requestKey();
      setForm({ ...form, amount: '', reference: '', note: '' });
    } catch (err) {
      notify(api.friendlyError(err).message, 'error');
    }
  };

  const toggleTeam = async (b: { id: string; name: string; teamEnabled: boolean }) => {
    const on = !b.teamEnabled;
    try {
      await team.mutateAsync({ id: b.id, on });
      notify(`Team members turned ${on ? 'on' : 'off'} for ${b.name}`);
    } catch (err) {
      notify(api.friendlyError(err).message, 'error');
    }
  };

  const toggleSuspend = async () => {
    if (!c) return;
    const suspending = !c.suspendedAt;
    const reason = await ask({
      title: suspending ? `Suspend ${c.email}?` : `Restore ${c.email}?`,
      message: suspending ? 'Their records stay readable and exportable, but nothing can be created or changed.' : 'Records can be changed again if the plan is active.',
      confirmLabel: suspending ? 'Suspend' : 'Restore',
      inputLabel: 'Reason',
      required: true,
    });
    if (reason === null) return;
    try {
      await suspend.mutateAsync({ suspend: suspending, reason });
      notify(suspending ? 'Account suspended' : 'Account restored');
    } catch (err) {
      notify(api.friendlyError(err).message, 'error');
    }
  };

  return (
    <Modal open={!!customerId} size="lg" title={c?.email ?? 'Customer'} subtitle={c ? `User ${c.userId}` : ''} onClose={onClose}>
      {detail.isError && <LoadError error={detail.error} onRetry={() => detail.refetch()} />}
      {!c && !detail.isError && <p className="text-sm text-slate-500">Loading…</p>}
      {c && (
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div><p className="stat-label">State</p><span className={`pill ${statePill[c.state]}`}>{stateLabel[c.state]}</span></div>
            <div><p className="stat-label">Signed up</p><p>{fmtDateTime(c.createdAt)}</p></div>
            <div><p className="stat-label">Email verified</p><p>{c.emailConfirmedAt ? fmtDateTime(c.emailConfirmedAt) : 'No'}</p></div>
            <div><p className="stat-label">Last sign-in</p><p>{c.lastSignInAt ? fmtDateTime(c.lastSignInAt) : '—'}</p></div>
            <div><p className="stat-label">Two-step verification</p><p>{c.mfaEnabled ? 'On' : 'Off'}</p></div>
            <div><p className="stat-label">Trial</p><p>{c.trialStartedAt ? `${fmtDateTime(c.trialStartedAt)} → ${fmtDateTime(c.trialEndsAt!)}` : 'Not started'}</p></div>
            <div><p className="stat-label">Paid plan</p><p>{c.paidUntil ? `${PLAN_NAMES[c.plan ?? ''] ?? c.plan}, ${fmtDateTime(c.paidStartedAt!)} → ${fmtDateTime(c.paidUntil)}` : 'None'}</p></div>
          </div>
          <div className="rounded-md border border-slate-200 p-3">
            <p className="font-semibold text-slate-900">Companies and team members</p>
            <p className="text-xs text-slate-500">On: the owner can invite staff and accountants. Off: no new people can join; existing members keep working.</p>
            {c.businessNames.length === 0 && <p className="mt-2 text-slate-500">No company yet</p>}
            <ul className="divide-y divide-slate-100">
              {c.businessNames.map((b) => (
                <li key={b.id || b.name} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 break-words text-slate-800">{b.name}</span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-slate-600">
                    {b.teamEnabled ? 'On' : 'Off'}
                    <button type="button" role="switch" aria-checked={b.teamEnabled} aria-label={`Team members for ${b.name}`} disabled={team.isPending || !b.id} onClick={() => toggleTeam(b)}
                      className={`relative h-6 w-11 rounded-full transition disabled:opacity-60 ${b.teamEnabled ? 'bg-brand-600' : 'bg-slate-300'}`}>
                      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${b.teamEnabled ? 'left-[1.375rem]' : 'left-0.5'}`} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          {c.suspendedAt && <p className="rounded-md bg-red-50 border border-red-200 text-red-800 px-3 py-2">Suspended {fmtDateTime(c.suspendedAt)}: {c.suspendedReason}</p>}

          <form onSubmit={submitActivation} className="rounded-md border border-slate-200 p-3 space-y-3">
            <p className="font-semibold text-slate-900">Record payment and activate / renew</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field required label="Plan">
                <select className={inputClass} value={plan?.code ?? ''} onChange={(e) => setForm({ ...form, plan: e.target.value })}>
                  {plans.map((p) => (
                    <option key={p.code} value={p.code}>{PLAN_NAMES[p.code] ?? p.name}{p.priceInr != null ? ` · ${formatINR(p.priceInr)}` : ''}</option>
                  ))}
                </select>
              </Field>
              <Field required label="Amount received (₹)"><input type="number" min={1} step="0.01" className={inputClass} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
              <Field required label="Payment reference (UTR / bank ref)"><input className={inputClass} maxLength={100} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
              <Field required label="Payment received on"><input type="date" className={inputClass} max={todayISO()} value={form.paymentDate} onChange={(e) => setForm({ ...form, paymentDate: e.target.value })} /></Field>
              <Field label="Note (optional)" className="sm:col-span-2"><input className={inputClass} maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
            </div>
            <div className="flex justify-between items-center gap-2">
              <button type="button" onClick={toggleSuspend} disabled={suspend.isPending} className="btn btn-secondary">{c.suspendedAt ? 'Restore account' : 'Suspend account'}</button>
              <button className="btn btn-primary" disabled={activate.isPending}>{activate.isPending ? 'Activating…' : 'Activate'}</button>
            </div>
          </form>

          <div>
            <p className="font-semibold text-slate-900 mb-1">Plan payments</p>
            {c.payments.length === 0 ? <p className="text-slate-500">None</p> : (
              <table className="data-table">
                <thead><tr><th>Paid on</th><th>Plan</th><th className="text-right">Amount</th><th>Reference</th><th>Valid</th></tr></thead>
                <tbody>
                  {c.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="whitespace-nowrap">{fmtDay(p.paymentDate)}</td>
                      <td>{PLAN_NAMES[p.plan] ?? p.plan}</td>
                      <td className="text-right">{formatINR(p.amountInr)}</td>
                      <td>{p.paymentReference}</td>
                      <td className="whitespace-nowrap">{fmtDay(p.startsAt.slice(0, 10))} → {fmtDateTime(p.expiresAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div>
            <p className="font-semibold text-slate-900 mb-1">History</p>
            {c.actions.length === 0 ? <p className="text-slate-500">None</p> : (
              <ul className="space-y-1 text-xs text-slate-600">
                {c.actions.map((a, i) => <li key={i}>{fmtDateTime(a.at)} · {a.action} · {a.adminEmail} · {describeDetails(a.details)}</li>)}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
