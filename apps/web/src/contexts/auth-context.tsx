import { createContext, useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CurrentAdmin, LoginInput } from '@akshar/shared';
import { ApiError, SESSION_EXPIRED_EVENT, SIGNING_OUT_EVENT, SUBSCRIPTION_ENDED_EVENT } from '../lib/api';
import { authService } from '../services/auth.service';

export const ME_QUERY_KEY = ['auth', 'me'] as const;

export interface AuthContextValue {
  /** `undefined` while the first check is running, `null` when signed out. */
  admin: CurrentAdmin | null | undefined;
  isLoading: boolean;
  isAuthenticated: boolean;
  /** Set when the server could not say who is signed in; that is not the same as being signed out. */
  error: Error | null;
  retry: () => void;
  isSuperAdmin: boolean;
  /** True when the admin holds ALL of the given permissions. Super Admin always passes. */
  can: (...permissions: string[]) => boolean;
  signIn: (input: LoginInput) => Promise<CurrentAdmin>;
  signOut: () => Promise<void>;
  setAdmin: (admin: CurrentAdmin | null) => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const meQuery = useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: async (): Promise<CurrentAdmin | null> => {
      try {
        return (await authService.me()).data;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    retry: false,
    staleTime: 60_000,
  });

  const admin = meQuery.data;
  const error = admin === undefined ? meQuery.error : null;
  const { refetch } = meQuery;

  useEffect(() => {
    const onExpired = () => {
      queryClient.setQueryData(ME_QUERY_KEY, null);
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' && q.queryKey[0] !== 'master' });
    };
    // The company's status comes with the signed-in user, so reload that; the layout then explains.
    const onSubscriptionEnded = () => void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    window.addEventListener(SUBSCRIPTION_ENDED_EVENT, onSubscriptionEnded);
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
      window.removeEventListener(SUBSCRIPTION_ENDED_EVENT, onSubscriptionEnded);
    };
  }, [queryClient]);

  const setAdmin = useCallback(
    (next: CurrentAdmin | null) => queryClient.setQueryData(ME_QUERY_KEY, next),
    [queryClient],
  );

  const signIn = useCallback(
    async (input: LoginInput) => {
      const { data } = await authService.login(input);
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
      setAdmin(data.admin);
      return data.admin;
    },
    [queryClient, setAdmin],
  );

  const signOut = useCallback(async () => {
    window.dispatchEvent(new CustomEvent(SIGNING_OUT_EVENT));
    try {
      await authService.logout();
    } catch {
      // Session may already be gone server-side; the local state is cleared regardless.
    }
    setAdmin(null);
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
  }, [queryClient, setAdmin]);

  const value = useMemo<AuthContextValue>(() => {
    const permissions = new Set(admin?.permissions ?? []);
    const isSuperAdmin = Boolean(admin?.isSuperAdmin);
    return {
      admin,
      isLoading: meQuery.isPending,
      isAuthenticated: Boolean(admin),
      error,
      retry: () => void refetch(),
      isSuperAdmin,
      can: (...required: string[]) => {
        if (!admin) return false;
        if (isSuperAdmin) return true;
        return required.every((p) => permissions.has(p));
      },
      signIn,
      signOut,
      setAdmin,
    };
  }, [admin, error, refetch, meQuery.isPending, signIn, signOut, setAdmin]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
