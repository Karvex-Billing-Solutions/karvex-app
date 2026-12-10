import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from '@/lib/api';
import { subscriptionKey, useSubscription } from '@/lib/queries';
import type { Preferences, Role } from '@/lib/types';
import { BusinessContext, BusinessIdsContext, defaultPreferences, initialsOf, type Business } from './session';

interface Props {
  userId: string;
  email: string;
  /** Name given at sign-up, used until the user saves a profile. */
  accountName: string;
  businessId: string;
  role: Role;
  children: ReactNode;
}

const prefsKey = (userId: string) => `karvex_prefs:${userId}`;

function loadPrefs(userId: string): Preferences {
  try {
    const raw = localStorage.getItem(prefsKey(userId));
    return raw ? { ...defaultPreferences, ...JSON.parse(raw) } : defaultPreferences;
  } catch {
    return defaultPreferences;
  }
}

/** Loads the business and the user's profile, then renders the app for them. */
export default function BusinessProvider({ userId, email, accountName, businessId, role, children }: Props) {
  const ids = useMemo(() => ({ userId, businessId }), [userId, businessId]);
  const company = useQuery({ queryKey: ['b', userId, businessId, 'company'], queryFn: () => api.getCompany(businessId) });
  const profile = useQuery({ queryKey: ['u', userId, 'profile'], queryFn: () => api.getProfile(userId) });
  const [preferences, setPreferences] = useState<Preferences>(() => loadPrefs(userId));
  const subscription = useSubscription(userId, businessId);
  const qc = useQueryClient();
  // A save refused for the plan means what we showed is out of date: read the plan again.
  useEffect(() => {
    const refresh = () => { qc.invalidateQueries({ queryKey: subscriptionKey(userId, businessId) }); };
    window.addEventListener(api.LICENSE_REFUSED_EVENT, refresh);
    return () => window.removeEventListener(api.LICENSE_REFUSED_EVENT, refresh);
  }, [qc, userId, businessId]);
  // Until the plan is known (or if it cannot be read) the screens offer what the role allows; the
  // database refuses writes without an active plan either way.
  const bizState = subscription.data?.businessState;
  const licensed = !bizState || bizState === 'pro' || bizState === 'trial';

  const value = useMemo<Business | null>(() => {
    if (!company.data || profile.isPending) return null;
    const p = profile.data ?? { name: '', phone: '', city: '' };
    const displayName = p.name || accountName || email.split('@')[0];
    return {
      ...ids, email, role, canWrite: role !== 'accountant' && licensed, licensed, subscription: subscription.data, isOwner: role === 'owner',
      company: company.data, profile: p, displayName, initials: initialsOf(displayName), preferences,
      updatePreferences: (patch) => {
        const next = { ...preferences, ...patch };
        setPreferences(next);
        try { localStorage.setItem(prefsKey(userId), JSON.stringify(next)); } catch { /* storage blocked */ }
      },
    };
  }, [company.data, profile.isPending, profile.data, ids, userId, email, role, accountName, preferences, licensed, subscription.data]);

  let body: ReactNode = children;
  if (!value) {
    const err = company.error ?? profile.error;
    body = (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
        <div className="card p-6 max-w-sm w-full text-center space-y-3">
          {err ? (
            <>
              <p className="text-sm font-semibold text-slate-900">Could not load your records</p>
              <p className="text-sm text-slate-600">{err.message}</p>
              <button className="btn btn-primary" onClick={() => { company.refetch(); profile.refetch(); }}>Try again</button>
            </>
          ) : (
            <p className="text-sm text-slate-600">Loading your records…</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <BusinessIdsContext.Provider value={ids}>
      {value ? <BusinessContext.Provider value={value}>{body}</BusinessContext.Provider> : body}
    </BusinessIdsContext.Provider>
  );
}
