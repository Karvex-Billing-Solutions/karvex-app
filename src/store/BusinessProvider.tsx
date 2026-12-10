import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as api from '@/lib/api';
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

  const value = useMemo<Business | null>(() => {
    if (!company.data || profile.isPending) return null;
    const p = profile.data ?? { name: '', phone: '', city: '' };
    const displayName = p.name || accountName || email.split('@')[0];
    return {
      ...ids, email, role, canWrite: role !== 'accountant', isOwner: role === 'owner',
      company: company.data, profile: p, displayName, initials: initialsOf(displayName), preferences,
      updatePreferences: (patch) => {
        const next = { ...preferences, ...patch };
        setPreferences(next);
        try { localStorage.setItem(prefsKey(userId), JSON.stringify(next)); } catch { /* storage blocked */ }
      },
    };
  }, [company.data, profile.isPending, profile.data, ids, userId, email, role, accountName, preferences]);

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
