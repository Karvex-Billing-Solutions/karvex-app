// Who is signed in and which business is open. Kept apart from the provider component so React
// Fast Refresh works (a file should export either components or hooks, not both).
import { createContext, useContext } from 'react';
import type { Company, Preferences, Profile, Role } from '@/lib/types';
import type { Subscription } from '@/lib/api';

export interface BusinessIds {
  userId: string;
  businessId: string;
}

export interface Business extends BusinessIds {
  email: string;
  role: Role;
  /** Owners and staff can record bills, payments, expenses and stock while the business's plan is active;
   *  accountants only read. */
  canWrite: boolean;
  /** False when the owner's KARVEX plan has ended or the account is suspended: records are read-only. */
  licensed: boolean;
  /** The signed-in account's plan, once loaded. */
  subscription: Subscription | undefined;
  isOwner: boolean;
  company: Company;
  profile: Profile;
  displayName: string;
  initials: string;
  preferences: Preferences;
  updatePreferences: (patch: Partial<Preferences>) => void;
}

export const BusinessIdsContext = createContext<BusinessIds | null>(null);
export const BusinessContext = createContext<Business | null>(null);

/** User and business ids; available while the business is still loading. */
export function useBusinessIds(): BusinessIds {
  const ctx = useContext(BusinessIdsContext);
  if (!ctx) throw new Error('useBusinessIds must be used inside BusinessProvider');
  return ctx;
}

/** The open business, its company details and the signed-in user's profile and role. */
export function useBusiness(): Business {
  const ctx = useContext(BusinessContext);
  if (!ctx) throw new Error('useBusiness must be used inside BusinessProvider');
  return ctx;
}

export const defaultPreferences: Preferences = { lowStockAlerts: true, fiscalYearStart: '04-01' };

export const initialsOf = (name: string): string =>
  name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
