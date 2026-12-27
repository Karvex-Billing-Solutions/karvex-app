// Server data for the screens, cached per user and business with TanStack Query.
// Every key starts with ['b', userId, businessId], so data from one account or business is never
// shown in another, and a save refreshes only the kinds of data it can change.
import { QueryClient, keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from './api';
import { ApiError } from './api';
import { useBusinessIds } from '@/store/session';
import type { VoucherKind } from './types';

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        // Only the queries on screen refetch when the tab is shown again.
        refetchOnWindowFocus: true,
        retry: (count, err) => !(err instanceof ApiError && (err.sessionExpired || err.code === '42501' || err.code === 'schema')) && count < 2,
      },
      mutations: {
        // Fail at once when offline rather than waiting silently; the person sees the error and can retry.
        networkMode: 'always',
        retry: false,
      },
    },
  });
}

/** Kinds of cached data. A save invalidates only the kinds it affects. */
export type Topic =
  | 'company' | 'bills' | 'bill' | 'openBills' | 'payments' | 'expenses' | 'items' | 'itemOptions' | 'movements'
  | 'parties' | 'partyOptions' | 'statement' | 'summary' | 'reports' | 'search' | 'creditNotes' | 'members';

const AFFECTS = {
  voucher: ['bills', 'bill', 'openBills', 'payments', 'items', 'itemOptions', 'movements', 'parties', 'partyOptions', 'statement', 'summary', 'reports', 'search', 'creditNotes'],
  creditNote: ['creditNotes', 'bills', 'bill', 'openBills', 'items', 'itemOptions', 'movements', 'parties', 'statement', 'summary', 'reports'],
  payment: ['payments', 'bills', 'bill', 'openBills', 'parties', 'statement', 'summary'],
  expense: ['expenses', 'summary', 'reports', 'search'],
  item: ['items', 'itemOptions', 'summary', 'search', 'reports'],
  stock: ['items', 'itemOptions', 'movements', 'summary', 'reports'],
  party: ['parties', 'partyOptions', 'statement', 'summary', 'search'],
  company: ['company'],
  member: ['members'],
} satisfies Record<string, Topic[]>;

export type Change = keyof typeof AFFECTS;

function useKey() {
  const { userId, businessId } = useBusinessIds();
  return (topic: Topic, ...rest: unknown[]) => ['b', userId, businessId, topic, ...rest] as const;
}

/** Runs a save, then refreshes what it changed. Resolves only after the database has confirmed it. */
export function useSave<A, R>(change: Change, fn: (businessId: string, args: A) => Promise<R>) {
  const qc = useQueryClient();
  const { userId, businessId } = useBusinessIds();
  return useMutation({
    mutationFn: (args: A) => fn(businessId, args),
    onSuccess: () => Promise.all(AFFECTS[change].map((t) => qc.invalidateQueries({ queryKey: ['b', userId, businessId, t] }))),
  });
}

/* ---------------------------------------------------------------- */

export function useCompany() {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('company'), queryFn: () => api.getCompany(businessId) });
}

export function useMembers() {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('members'), queryFn: () => api.listMembers(businessId) });
}

export function useBills(q: api.BillQuery, enabled = true) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('bills', q), queryFn: () => api.listBills(businessId, q), placeholderData: keepPreviousData, enabled });
}

export function useBill(id: string | null) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('bill', id), queryFn: () => api.getBill(businessId, id!), enabled: !!id });
}

export function useOpenBills(partyId: string, include?: string) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('openBills', partyId, include), queryFn: () => api.openBills(businessId, partyId, include), enabled: !!partyId });
}

export function usePayments(kind: 'In' | 'Out', search: string, page: number, size = 50) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({
    queryKey: k('payments', kind, search, page, size), placeholderData: keepPreviousData,
    queryFn: () => api.listPayments(businessId, kind, search, size, page * size),
  });
}

export function useExpenses(q: { category: string; page: number; size?: number; from?: string; to?: string }, enabled = true) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  const size = q.size ?? 50;
  return useQuery({
    queryKey: k('expenses', q.category, q.from ?? '', q.to ?? '', q.page, size), placeholderData: keepPreviousData, enabled,
    queryFn: () => api.listExpenses(businessId, { category: q.category, from: q.from, to: q.to, limit: size, offset: q.page * size }),
  });
}

export function useItems(search: string, page: number, size = 50, enabled = true) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({
    queryKey: k('items', search, page, size), placeholderData: keepPreviousData, enabled,
    queryFn: () => api.listItems(businessId, search, size, page * size),
  });
}

export function useItemOptions() {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('itemOptions'), queryFn: () => api.itemOptions(businessId) });
}

export function useStockMovements(itemId: string | null) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('movements', itemId), queryFn: () => api.stockMovements(businessId, itemId!), enabled: !!itemId });
}

export function useParties(q: { type?: 'Customer' | 'Supplier'; search?: string; sort?: 'name' | 'balance'; page: number; size?: number }) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  const size = q.size ?? 50;
  return useQuery({
    queryKey: k('parties', q.type, q.search, q.sort, q.page, size), placeholderData: keepPreviousData,
    queryFn: () => api.listParties(businessId, { type: q.type, search: q.search, sort: q.sort, limit: size, offset: q.page * size }),
  });
}

export function useParty(id: string) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('parties', 'one', id), queryFn: () => api.getParty(businessId, id), enabled: !!id });
}

export function usePartyOptions() {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('partyOptions'), queryFn: () => api.partyOptions(businessId) });
}

export function useBalances() {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('summary', 'balances'), queryFn: () => api.balancesSummary(businessId) });
}

export function useStatement(partyId: string, page = 0, size = 100) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({
    queryKey: k('statement', partyId, page, size), placeholderData: keepPreviousData, enabled: !!partyId,
    queryFn: () => api.partyStatement(businessId, partyId, size, page * size),
  });
}

export function useCreditNotes(search: string, page: number, size = 20) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({
    queryKey: k('creditNotes', search, page, size), placeholderData: keepPreviousData,
    queryFn: () => api.listCreditNotes(businessId, search, size, page * size),
  });
}

export function useCreditableLines(voucherId: string | null) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('creditNotes', 'lines', voucherId), queryFn: () => api.creditableLines(businessId, voucherId!), enabled: !!voucherId });
}

export function usePnl(from: string, to: string, enabled = true) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({
    queryKey: k('reports', 'pnl', from, to), placeholderData: keepPreviousData,
    queryFn: () => api.pnl(businessId, from, to), enabled: enabled && !!from && !!to && from <= to,
  });
}

export function usePnlSeries(from: string, to: string, bucket: 'day' | 'month', enabled = true) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({
    queryKey: k('reports', 'series', from, to, bucket), placeholderData: keepPreviousData,
    queryFn: () => api.pnlSeries(businessId, from, to, bucket), enabled: enabled && !!from && !!to && from <= to,
  });
}

export function useGst(kind: VoucherKind, from: string, to: string, enabled = true) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({
    queryKey: k('reports', 'gst', kind, from, to), placeholderData: keepPreviousData,
    queryFn: () => api.gstSummary(businessId, kind, from, to), enabled: enabled && !!from && !!to,
  });
}

export function useDashboard() {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('summary', 'dashboard'), queryFn: () => api.dashboard(businessId) });
}

export function useActivity(limit = 8) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('summary', 'activity', limit), queryFn: () => api.recentActivity(businessId, limit) });
}

export function useNotifications() {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({ queryKey: k('summary', 'notifications'), queryFn: () => api.notifications(businessId), refetchInterval: 5 * 60_000 });
}

export function useSearch(query: string) {
  const k = useKey();
  const { businessId } = useBusinessIds();
  return useQuery({
    queryKey: k('search', query), queryFn: () => api.globalSearch(businessId, query),
    enabled: query.trim().length > 0, staleTime: 10_000,
  });
}

/** The signed-in account's KARVEX plan and whether the open business can be changed. Read once and kept
 *  for 5 minutes; re-read when a save is refused for the plan (see BusinessProvider). The database
 *  enforces the plan on every write, so this only decides what the screens offer. */
export function subscriptionKey(userId: string, businessId?: string) {
  return ['u', userId, 'subscription', businessId ?? ''] as const;
}

export function useSubscription(userId: string, businessId?: string) {
  return useQuery({
    queryKey: subscriptionKey(userId, businessId),
    queryFn: () => api.subscriptionStatus(businessId),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}
