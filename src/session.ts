// The API login: the Auth0 ID token from the app's own login (Auth.tsx), sent
// as `Authorization: Bearer ...`. The backend checks it (backend
// internal/api/auth0.go). The tenant has no Auth0 API (audience) yet, so the ID
// token is used rather than an access token.
import {useCallback, useEffect, useRef, useState} from 'react';
import {useAuth0} from '@auth0/auth0-react';
import {apiEnabled, type Session} from './api';

const EARLY = 5 * 60_000; // renew this long before the token expires

export function useApiSession() {
  const {isAuthenticated, user, getAccessTokenSilently, getIdTokenClaims} = useAuth0();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const lastForced = useRef(0);
  const load = useCallback(async (force: boolean) => {
    if (!apiEnabled || !isAuthenticated) return;
    try {
      if (force) await getAccessTokenSilently({cacheMode: 'off'});
      let claims = await getIdTokenClaims();
      if (!claims?.__raw || (claims.exp ?? 0) * 1000 < Date.now() + EARLY) {
        await getAccessTokenSilently({cacheMode: 'off'});
        claims = await getIdTokenClaims();
      }
      if (!claims?.__raw) throw new Error('no id token');
      const auth = 'Bearer ' + claims.__raw;
      setSession(s => s?.auth === auth ? s : {auth, personName: user?.email ?? ''});
      setError('');
    } catch {
      setSession(null);
      setError('ログインを確認できませんでした。ページを再読み込みするか、ログアウトしてもう一度ログインしてください。');
    }
  }, [isAuthenticated, user?.email, getAccessTokenSilently, getIdTokenClaims]);
  useEffect(() => {
    void load(false);
    const timer = window.setInterval(() => void load(false), 60_000);
    return () => window.clearInterval(timer);
  }, [load]);
  // Called on a 401: get a fresh token once; if the API still refuses, stop
  // retrying (no loop) and show the error.
  const onAuthError = useCallback(() => {
    if (Date.now() - lastForced.current < 30_000) {
      setSession(null);
      setError('データベースに接続できませんでした（ログインが確認できません）。ログアウトしてもう一度ログインしてください。');
      return;
    }
    lastForced.current = Date.now();
    void load(true);
  }, [load]);
  return {session, error, onAuthError};
}
