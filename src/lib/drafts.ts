// Unsaved form contents, kept in this tab only (sessionStorage) and per user and business, so a
// refresh or an expired session does not lose a half-typed invoice, and another account in the same
// browser never sees it. Cleared on save, on discard and on sign-out.
const PREFIX = 'karvex_draft:';

const key = (userId: string, businessId: string, name: string) => `${PREFIX}${userId}:${businessId}:${name}`;

export function loadDraft<T>(userId: string, businessId: string, name: string): T | null {
  try {
    const raw = sessionStorage.getItem(key(userId, businessId, name));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function saveDraft(userId: string, businessId: string, name: string, value: unknown): void {
  try { sessionStorage.setItem(key(userId, businessId, name), JSON.stringify(value)); } catch { /* full or blocked */ }
}

export function clearDraft(userId: string, businessId: string, name: string): void {
  try { sessionStorage.removeItem(key(userId, businessId, name)); } catch { /* blocked */ }
}

/** Removes every draft in this tab (on sign-out). */
export function clearAllDrafts(): void {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k);
  } catch { /* blocked */ }
}
