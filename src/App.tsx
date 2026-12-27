import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from 'react';
import { BrowserRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import Sidebar, { type ViewKey } from '@/components/Sidebar';
import Topbar from '@/components/Topbar';
import ErrorBoundary from '@/components/ErrorBoundary';
import LicenseNotice from '@/components/LicenseNotice';
import { ToastProvider } from '@/components/Toast';
import { ConfirmProvider } from '@/components/ConfirmProvider';
import { useConfirm } from '@/components/confirm-context';
import { useToast } from '@/components/toast-context';
import { AuthScreen, CreateBusinessScreen, MfaChallengeScreen, ResetPasswordScreen } from '@/views/Auth';
import JoinCompanyScreen from '@/views/JoinCompany';
import BusinessProvider from '@/store/BusinessProvider';
import { PRODUCT, PRODUCT_NAMES, SUPPORT_EMAIL, isAdminAddress } from '@/lib/config';
import { finishEmailLink, pendingEmailLink, supabase, supabaseConfigured, takeRecovery, tokenLinkKind, tokenLinkResult } from '@/lib/supabase';
import { envError } from '@/lib/env';
import { listMemberships, myInvitations, SESSION_EXPIRED_EVENT } from '@/lib/api';
import type { Membership } from '@/lib/types';
import { makeQueryClient } from '@/lib/queries';
import { clearAllDrafts } from '@/lib/drafts';
import { useOnline } from '@/lib/hooks';
import { tokenSessionId } from '@/lib/jwt';
import { resetMonitoring } from '@/lib/monitoring';

// Each screen is loaded when first opened, so signing in downloads only what is needed.
const Dashboard = lazy(() => import('@/views/Dashboard'));
const Ledger = lazy(() => import('@/views/Ledger'));
const PartyList = lazy(() => import('@/views/PartyList'));
const Inventory = lazy(() => import('@/views/Inventory'));
const VoucherForm = lazy(() => import('@/views/VoucherForm'));
const Payments = lazy(() => import('@/views/Payments'));
const Expenses = lazy(() => import('@/views/Expenses'));
const ProfitLoss = lazy(() => import('@/views/ProfitLoss'));
const Reports = lazy(() => import('@/views/Reports'));
const Settings = lazy(() => import('@/views/Settings'));
const UserAccount = lazy(() => import('@/views/UserAccount'));
const Subscription = lazy(() => import('@/views/Subscription'));
const AdminPanel = lazy(() => import('@/views/Admin'));

const viewMeta: Record<ViewKey, { title: string; subtitle: string }> = {
  dashboard: { title: 'Dashboard', subtitle: 'What you are owed, what you owe, and this month at a glance' },
  sales: { title: 'Sales', subtitle: 'Create GST invoices, print them and track collections' },
  purchases: { title: 'Purchases', subtitle: 'Record supplier bills; stock goes up automatically' },
  paymentIn: { title: 'Payment In', subtitle: 'Money received from customers' },
  paymentOut: { title: 'Payment Out', subtitle: 'Money paid to suppliers' },
  inventory: { title: 'Inventory', subtitle: 'Manage items, stock levels and low-stock alerts' },
  expenses: { title: 'Expenses', subtitle: 'Track and categorize operating expenses' },
  ledger: { title: 'Ledger', subtitle: 'Party statements and outstanding balances' },
  reports: { title: 'Reports', subtitle: 'Sales, purchases, GST, stock and P&L reports' },
  pnl: { title: 'Profit & Loss', subtitle: 'Sales, cost of goods sold, expenses and net profit' },
  settings: { title: 'Settings', subtitle: 'Company info, preferences and data management' },
  customers: { title: 'Customers', subtitle: 'Manage buyer accounts and balances' },
  suppliers: { title: 'Suppliers', subtitle: 'Manage vendor accounts and balances' },
  account: { title: 'My Account', subtitle: 'Your profile and sign-in' },
  subscription: { title: 'Subscription', subtitle: 'Your KARVEX plan, its validity and how to renew' },
};

const viewPath: Record<ViewKey, string> = {
  dashboard: '/',
  sales: '/sales',
  purchases: '/purchases',
  paymentIn: '/payment-in',
  paymentOut: '/payment-out',
  inventory: '/inventory',
  expenses: '/expenses',
  ledger: '/ledger',
  reports: '/reports',
  pnl: '/profit-loss',
  settings: '/settings',
  customers: '/customers',
  suppliers: '/suppliers',
  account: '/account',
  subscription: '/subscription',
};

const pathToView = Object.fromEntries(
  Object.entries(viewPath).map(([k, p]) => [p, k as ViewKey]),
) as Record<string, ViewKey>;

interface ShellProps {
  onSignOut: () => void | Promise<void>;
  companies: Membership[];
  onSwitchCompany: (businessId: string) => void;
}

function Shell({ onSignOut, companies, onSwitchCompany }: ShellProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const view: ViewKey = pathToView[pathname.replace(/(.)\/$/, '$1')] ?? 'dashboard';
  const setView = (v: ViewKey) => navigate(viewPath[v]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { confirm } = useConfirm();
  const { notify } = useToast();
  const meta = viewMeta[view];

  const logout = async () => {
    const ok = await confirm({
      title: 'Log out?',
      message: 'You will return to the sign-in screen.',
      confirmLabel: 'Log out',
      tone: 'neutral',
    });
    if (ok) {
      await onSignOut();
      notify('You have been logged out', 'info');
    }
  };

  return (
    <div className="flex min-h-screen font-sans antialiased text-slate-800">
      <Sidebar active={view} onChange={setView} open={sidebarOpen} onClose={() => setSidebarOpen(false)} onLogout={logout} />
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar title={meta.title} subtitle={meta.subtitle} onMenu={() => setSidebarOpen(true)} onNavigate={setView} onLogout={logout}
          companies={companies} onSwitchCompany={onSwitchCompany} />
        <main className="flex-1 p-4 sm:p-6 w-full max-w-[1440px] mx-auto">
          {view !== 'subscription' && <LicenseNotice onPlans={() => setView('subscription')} />}
          <ErrorBoundary resetKey={view}>
          <Suspense fallback={<div className="card"><p className="px-4 py-8 text-center text-sm text-slate-500">Loading…</p></div>}>
          {view === 'dashboard' && <Dashboard onNavigate={setView} />}
          {view === 'sales' && <VoucherForm kind="Sale" />}
          {view === 'paymentIn' && <Payments kind="In" />}
          {view === 'purchases' && <VoucherForm kind="Purchase" />}
          {view === 'paymentOut' && <Payments kind="Out" />}
          {view === 'inventory' && <Inventory />}
          {view === 'expenses' && <Expenses />}
          {view === 'ledger' && <Ledger />}
          {view === 'reports' && <Reports />}
          {view === 'pnl' && <ProfitLoss />}
          {view === 'settings' && <Settings />}
          {view === 'customers' && <PartyList kind="Customer" />}
          {view === 'suppliers' && <PartyList kind="Supplier" />}
          {view === 'account' && <UserAccount onLogout={logout} />}
          {view === 'subscription' && <Subscription />}
          </Suspense>
          </ErrorBoundary>
        </main>
        <footer className="no-print px-4 sm:px-6 py-3 border-t border-slate-200 text-xs text-slate-500 flex flex-wrap justify-between gap-2">
          <span>© {new Date().getFullYear()} KARVEX</span>
          <span>Need help? <a className="text-brand-700 hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></span>
        </footer>
      </div>
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="card p-6 max-w-sm w-full text-center space-y-3">{children}</div>
    </div>
  );
}

/** "Checking your sign-in…", with a way out if the check ever takes too long (offline, stuck request). */
function CheckingSignIn({ onSignOut }: { onSignOut: () => void | Promise<void> }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), 8000);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <Centered>
      <p className="text-sm text-slate-600">Checking your sign-in…</p>
      {slow && (
        <>
          <p className="text-xs text-slate-500">This is taking longer than usual. Check your internet connection.</p>
          <div className="flex justify-center gap-2">
            <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
            <button className="btn btn-secondary" onClick={() => onSignOut()}>Sign out</button>
          </div>
        </>
      )}
    </Centered>
  );
}

/** Missing or unsafe build settings: refuse to run rather than fall back to anything. */
function ConfigError() {
  return (
    <Centered>
      <p className="text-sm font-semibold text-slate-900">KARVEX is not configured</p>
      <p className="text-sm text-slate-600">This copy of the app was built without valid server settings, so it cannot sign you in or store records.</p>
      {import.meta.env.DEV && <p className="text-xs text-slate-500 break-words">{envError}</p>}
      <p className="text-xs text-slate-500">Need help? <a className="text-brand-700 hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
    </Centered>
  );
}

function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="no-print fixed bottom-3 left-1/2 -translate-x-1/2 z-50 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-sm px-4 py-2 shadow">
      You are offline. Nothing can be saved until the connection returns.
    </div>
  );
}

const businessKey = (userId: string) => `karvex_business:${userId}`;

/** Real accounts; each business's records are stored online and read through the database's access rules. */
const EMAIL_CONFIRMED = 'Email confirmed. Now sign in with your email and password.';
const LINK_EXPIRED = `This confirmation link has expired or was already used. If you cannot sign in, use "Forgot password?" or write to ${SUPPORT_EMAIL}.`;
const PASSWORD_CHANGED = 'Password changed. Sign in with your new password.';
const RESET_EXPIRED = 'That reset link has expired or was already used. Click "Forgot password?" to get a new one. Each link works once, within 1 hour.';

function CloudRoot() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovery, setRecovery] = useState(false);
  // MFA state for one access token; while it is being checked for a new token, nothing is shown.
  const [mfa, setMfa] = useState<{ token: string; sessionId: string | null; needed: boolean } | null>(null);
  const [notice, setNotice] = useState('');
  const signingOut = useRef(false);
  const lastUser = useRef<string | null>(null);
  // The sign-in that the confirmation link starts on its own is not kept: the person signs in themselves.
  const skipLinkSignIn = useRef(pendingEmailLink() === 'confirmed' || tokenLinkKind === 'email');
  const tokenLinkUsed = useRef(false);

  useEffect(() => {
    const auth = supabase!.auth;
    // This runs again on every page change (navigate changes with it): an earlier run that has not
    // finished is ignored, and the email link's result is used only on the first run.
    let live = true;
    // A link from KARVEX's emails (token_hash) is verified first; then the session is read.
    tokenLinkResult.then((result) => auth.getSession().then(({ data }) => {
      if (!live) return;
      const tokenLink = tokenLinkUsed.current ? null : result;
      tokenLinkUsed.current = true;
      skipLinkSignIn.current = false;
      if (tokenLink === 'confirm-expired' || tokenLink === 'reset-expired') {
        finishEmailLink();
        setNotice(tokenLink === 'reset-expired' ? RESET_EXPIRED : LINK_EXPIRED);
        navigate('/', { replace: true });
        setSession(data.session);
        return;
      }
      const link = tokenLink === 'confirmed' ? 'confirmed' : pendingEmailLink();
      finishEmailLink(); // once only: this check runs again on every page change
      if (link === 'confirmed') {
        setNotice(EMAIL_CONFIRMED);
        navigate('/', { replace: true });
        if (data.session) { signingOut.current = true; auth.signOut({ scope: 'local' }); return; } // SIGNED_OUT then shows sign-in
        setSession(null);
        return;
      }
      if (link === 'expired') {
        setNotice(LINK_EXPIRED);
        navigate('/', { replace: true });
        setSession(data.session);
        return;
      }
      // Only a real reset link (PKCE code exchanged in this browser) opens the set-password screen.
      // A verified token reset link counts too: its PASSWORD_RECOVERY event may already have been taken by the listener.
      const tookRecovery = takeRecovery();
      const isRecovery = (tokenLink === 'recovery' || tookRecovery) && !!data.session;
      if (window.location.pathname === '/reset-password' && !isRecovery) {
        const q = new URLSearchParams(window.location.search + '&' + window.location.hash.slice(1));
        if (q.get('error_description') || !data.session) setNotice(RESET_EXPIRED);
        navigate('/', { replace: true });
      }
      setRecovery(isRecovery);
      setSession(data.session);
    }));
    const { data } = auth.onAuthStateChange((event, s) => {
      if (skipLinkSignIn.current && event === 'SIGNED_IN') { skipLinkSignIn.current = false; return; }
      // Another account in this browser must never see the previous account's cached records.
      const uid = s?.user.id ?? null;
      if (uid !== lastUser.current) {
        qc.clear();
        lastUser.current = uid;
      }
      if (event === 'SIGNED_OUT') {
        clearAllDrafts();
        resetMonitoring();
        if (!signingOut.current) setNotice('Your session has ended. Please sign in again.');
        signingOut.current = false;
        setRecovery(false);
      }
      if (event === 'SIGNED_IN') setNotice('');
      if (event === 'PASSWORD_RECOVERY') { takeRecovery(); setRecovery(true); }
      setSession(s);
    });
    // A request was refused because the session ended: try to renew it once, otherwise sign out here.
    const onExpired = () => {
      auth.refreshSession().then(({ error }) => { if (error) auth.signOut({ scope: 'local' }); });
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => { live = false; data.subscription.unsubscribe(); window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired); };
  }, [qc, navigate]);

  // The assurance level changes when a code is verified or a factor is added or removed (new token).
  const token = session?.access_token;
  useEffect(() => {
    if (!token) return;
    let live = true;
    supabase!.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data, error }) => {
      // If the level cannot be read, ask for the code rather than let the session through.
      if (live) setMfa({ token, sessionId: tokenSessionId(token), needed: !!error || (!!data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2') });
    });
    return () => { live = false; };
  }, [token]);
  // A renewed token of the same sign-in (same session id: hourly renewal, code verified) keeps the last
  // answer while it is re-checked, so screens are not torn down; a new sign-in has a new session id and
  // starts unchecked. Nothing here grants access: the database checks every request.
  const sessionId = token ? tokenSessionId(token) : null;
  const mfaKnown = !!token && !!mfa && (mfa.token === token || (sessionId !== null && mfa.sessionId === sessionId));
  const needsMfa = mfaKnown && mfa.needed;

  const userId = session?.user.id;
  const memberships = useQuery({
    queryKey: ['u', userId, 'memberships'],
    queryFn: () => listMemberships(userId!),
    enabled: !!userId && mfaKnown && !needsMfa && !recovery && !isAdminAddress(window.location.hostname, pathname),
  });

  // Invitations to other people's companies. Read once per sign-in: a screen in use is never replaced by one.
  const invitations = useQuery({
    queryKey: ['u', userId, 'invitations'], queryFn: myInvitations, enabled: memberships.isSuccess,
    staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: 1,
  });
  const [askLater, setAskLater] = useState<string | null>(null); // user id that chose "Decide later"
  const [, setOpened] = useState(''); // re-renders after the open company changes (it is kept in localStorage)
  const openCompany = (uid: string, id: string) => { localStorage.setItem(businessKey(uid), id); setOpened(id); };

  const signOut = async () => {
    signingOut.current = true;
    clearAllDrafts();
    await supabase!.auth.signOut({ scope: 'local' });
    qc.clear();
  };

  if (session === undefined) return <Centered><p className="text-sm text-slate-600">Loading…</p></Centered>;
  if (recovery && session) {
    // The new password is saved: sign out here too, so the person signs in with it.
    return <ResetPasswordScreen onDone={async () => { await signOut(); setNotice(PASSWORD_CHANGED); setRecovery(false); navigate('/', { replace: true }); }} />;
  }
  if (!session) return <AuthScreen key={notice} notice={notice} />;
  if (!mfaKnown) return <CheckingSignIn onSignOut={signOut} />;
  if (needsMfa) return <MfaChallengeScreen onSignOut={signOut} />;
  // KARVEX's own administration. Who may use it is decided by the database (platform admin + two-step
  // verification); this only chooses the screen.
  if (isAdminAddress(window.location.hostname, pathname)) {
    return (
      <Suspense fallback={<Centered><p className="text-sm text-slate-600">Loading…</p></Centered>}>
        <AdminPanel userId={session.user.id} email={session.user.email ?? ''} onSignOut={signOut}
          onTimeout={async (reason) => { await signOut(); setNotice(reason); }} />
      </Suspense>
    );
  }
  if (memberships.isError) {
    return (
      <Centered>
        <p className="text-sm font-semibold text-slate-900">Could not load your account</p>
        <p className="text-sm text-slate-600">{memberships.error.message}</p>
        <div className="flex justify-center gap-2">
          <button className="btn btn-primary" onClick={() => memberships.refetch()}>Try again</button>
          <button className="btn btn-secondary" onClick={signOut}>Sign out</button>
        </div>
      </Centered>
    );
  }
  if (!memberships.data) return <Centered><p className="text-sm text-slate-600">Loading your business…</p></Centered>;
  const user = session.user;
  // Each website shows only its own product's businesses (KARVEX or KARVEX Shop).
  const mine = memberships.data.filter((m) => m.product === PRODUCT);
  // Invited people are asked before anything else, so they do not set up a second company by mistake.
  if (invitations.isPending) return <Centered><p className="text-sm text-slate-600">Loading your business…</p></Centered>;
  if (invitations.isError && mine.length === 0) {
    return (
      <Centered>
        <p className="text-sm font-semibold text-slate-900">Could not check your invitations</p>
        <p className="text-sm text-slate-600">{invitations.error.message}</p>
        <div className="flex justify-center gap-2">
          <button className="btn btn-primary" onClick={() => invitations.refetch()}>Try again</button>
          <button className="btn btn-secondary" onClick={signOut}>Sign out</button>
        </div>
      </Centered>
    );
  }
  if (invitations.data?.length && askLater !== user.id) {
    return (
      <JoinCompanyScreen
        invitations={invitations.data}
        onJoined={async (id) => {
          openCompany(user.id, id);
          await memberships.refetch(); // first, so "Set up your business" never shows in between
          await invitations.refetch();
          navigate('/', { replace: true });
        }}
        onDeclined={() => invitations.refetch()}
        onLater={mine.length > 0 ? () => setAskLater(user.id) : undefined}
        onSignOut={signOut}
      />
    );
  }
  if (mine.length === 0 && memberships.data.length > 0) {
    const other = PRODUCT_NAMES[memberships.data[0].product];
    return (
      <Centered>
        <p className="text-sm font-semibold text-slate-900">This account uses {other}</p>
        <p className="text-sm text-slate-600">Please sign in on the {other} website. For help, write to {SUPPORT_EMAIL}.</p>
        <div className="flex justify-center"><button className="btn btn-secondary" onClick={signOut}>Sign out</button></div>
      </Centered>
    );
  }
  // Signed up on the other website (e.g. the confirmation link opened here): do not set up a business on the
  // wrong product; send the owner back to the website they signed up on.
  const signedUpFor = (user.user_metadata as { product?: string } | undefined)?.product;
  if (memberships.data.length === 0 && (signedUpFor === 'suite' || signedUpFor === 'shop') && signedUpFor !== PRODUCT) {
    const other = PRODUCT_NAMES[signedUpFor];
    return (
      <Centered>
        <p className="text-sm font-semibold text-slate-900">This account was created for {other}</p>
        <p className="text-sm text-slate-600">Your email is confirmed. Please sign in on the {other} website to set up your shop. For help, write to {SUPPORT_EMAIL}.</p>
        <div className="flex justify-center"><button className="btn btn-secondary" onClick={signOut}>Sign out</button></div>
      </Centered>
    );
  }
  if (memberships.data.length === 0) {
    return (
      <CreateBusinessScreen
        email={user.email ?? ''}
        onCheckInvitations={async () => { const r = await invitations.refetch(); return !r.data || r.data.length > 0; }}
        onCreated={(id) => { localStorage.setItem(businessKey(user.id), id); memberships.refetch(); }}
        onSignOut={signOut}
      />
    );
  }

  const saved = localStorage.getItem(businessKey(user.id));
  const current = mine.find((m) => m.businessId === saved) ?? mine[0];
  const meta = user.user_metadata as { name?: string } | undefined;
  const email = user.email ?? '';
  return (
    <BusinessProvider
      key={`${user.id}:${current.businessId}`}
      userId={user.id}
      email={email}
      accountName={typeof meta?.name === 'string' ? meta.name : ''}
      businessId={current.businessId}
      role={current.role}
    >
      <Shell onSignOut={signOut} companies={mine} onSwitchCompany={(id) => { openCompany(user.id, id); navigate('/'); }} />
    </BusinessProvider>
  );
}

export default function App() {
  const [queryClient] = useState(makeQueryClient);
  if (!supabaseConfigured) return <ConfigError />;
  return (
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <ConfirmProvider>
            <CloudRoot />
            <OfflineBanner />
          </ConfirmProvider>
        </ToastProvider>
      </QueryClientProvider>
    </BrowserRouter>
  );
}
