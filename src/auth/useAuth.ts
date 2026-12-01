import { useCallback, useEffect, useState } from 'react';
import { ensureSignedInWithFabric, initEmbeddedAuth } from '@microsoft/rayfin-auth-provider-fabric';
import { rayfinClient, fabricAuthOptions } from '../services/rayfinClient';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Session = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const auth = (rayfinClient as any).auth;

export function useAuth() {
  const [session, setSession] = useState<Session>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Inside the Fabric portal this signs the user in with no click; elsewhere it returns null.
        const embedded = await initEmbeddedAuth(auth, fabricAuthOptions);
        const current = embedded ?? (await auth.getSession?.());
        if (!cancelled) setSession(current ?? null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    const unsubscribe = auth.onSessionChange?.((s: Session) => setSession(s ?? null));
    return () => {
      cancelled = true;
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  // Must be called straight from a click handler (it may open the Fabric sign-in popup).
  const signIn = useCallback(async () => {
    setError('');
    try {
      setSession(await ensureSignedInWithFabric(auth, fabricAuthOptions));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const signOut = useCallback(async () => {
    await auth.signOut();
    setSession(null);
  }, []);

  const signedIn = Boolean(session?.isAuthenticated);
  const email: string = session?.user?.email ?? '';
  return { ready, signedIn, email, error, signIn, signOut };
}
