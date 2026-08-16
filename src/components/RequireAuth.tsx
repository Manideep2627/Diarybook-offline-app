import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";

// Client-side auth gate. Works offline because useAuth() resolves via
// supabase.auth.getSession(), which reads the session from localStorage —
// no network call blocks the app from opening. Do NOT replace this with a
// router beforeLoad that calls supabase.auth.getUser(): that re-validates
// the token against Supabase's servers and will fail (and bounce the user
// to /auth) with no connection, even with a perfectly valid local session.
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    if (!loading && !session && pathname !== "/auth") {
      navigate({ to: "/auth", replace: true });
    }
  }, [loading, session, pathname, navigate]);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="h-8 w-8 animate-pulse rounded-full bg-primary/30" />
      </div>
    );
  }
  if (!session) return null;
  return <>{children}</>;
}
