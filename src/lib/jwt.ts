/** The claims of a Supabase access token (read only, never trusted for access: the server checks). */
export function jwtClaims(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1] ?? '';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const claims: unknown = JSON.parse(atob(b64));
    return claims && typeof claims === 'object' ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The sign-in a token belongs to. It stays the same when the token is renewed or a code is verified. */
export function tokenSessionId(token: string): string | null {
  const sid = jwtClaims(token)?.session_id;
  return typeof sid === 'string' && sid ? sid : null;
}
