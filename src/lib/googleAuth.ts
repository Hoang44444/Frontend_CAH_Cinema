/**
 * "Tiếp tục với Google" as a full-page redirect (OpenID Connect, id_token in the
 * URL fragment). The backend checks the token's signature and audience; state and
 * nonce tie the answer to the request this tab made.
 *
 * Needs VITE_GOOGLE_CLIENT_ID (same id as the backend's GOOGLE_CLIENT_ID) and
 * `<origin>/auth` listed as an authorised redirect URI in Google Cloud Console.
 */

const KEY = 'cah.googleAuth';

interface PendingGoogleLogin {
  state: string;
  nonce: string;
  redirect: string;
}

export interface GoogleReturn {
  redirect: string;
  /** Absent when the user cancelled on Google's page. */
  idToken?: string;
  /** The answer did not match the request made by this tab. */
  invalid?: boolean;
}

export const googleClientId = (): string => import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';

export function googleAuthUrl(clientId: string, redirect: string): string {
  const pending: PendingGoogleLogin = {
    state: crypto.randomUUID(),
    nonce: crypto.randomUUID(),
    redirect,
  };
  sessionStorage.setItem(KEY, JSON.stringify(pending));
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${window.location.origin}${import.meta.env.BASE_URL}auth`,
    response_type: 'id_token',
    scope: 'openid email profile',
    state: pending.state,
    nonce: pending.nonce,
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${query}`;
}

function nonceOf(idToken: string): string | null {
  try {
    const payload = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).nonce ?? null;
  } catch {
    return null;
  }
}

/** Reads Google's answer from the URL fragment. Null when this is not a return from Google. */
export function readGoogleReturn(hash: string): GoogleReturn | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const idToken = params.get('id_token');
  if (!idToken && !params.has('error')) return null;

  let pending: PendingGoogleLogin | null = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as PendingGoogleLogin | null;
    sessionStorage.removeItem(KEY);
  } catch {
    // Treated as a mismatch below.
  }
  const redirect = pending?.redirect ?? '/';
  if (!idToken) return { redirect };
  const trusted = pending !== null && params.get('state') === pending.state && nonceOf(idToken) === pending.nonce;
  return trusted ? { redirect, idToken } : { redirect, invalid: true };
}
