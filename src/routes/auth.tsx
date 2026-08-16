import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Milk } from "lucide-react";

export const Route = createFileRoute("/auth")({
  ssr: false,
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/dashboard", replace: true });
    });
  }, [navigate]);

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email"));
    const password = String(fd.get("password"));
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success("Welcome back!");
    navigate({ to: "/dashboard", replace: true });
  }

  async function handleRegister(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    const fd = new FormData(e.currentTarget);
    const business_name = String(fd.get("business_name"));
    const owner_name = String(fd.get("owner_name"));
    const email = String(fd.get("email"));
    const password = String(fd.get("password"));
    const confirm = String(fd.get("confirm"));
    if (password !== confirm) { setLoading(false); return toast.error("Passwords do not match"); }
    if (password.length < 6) { setLoading(false); return toast.error("Password must be at least 6 characters"); }
    const { data, error } = await supabase.auth.signUp({
      email, password,
      options: {
        data: { business_name, owner_name },
        emailRedirectTo: `${window.location.origin}/email-verified`,
      },
    });
    setLoading(false);
    // TEMPORARY DIAGNOSTIC LOGGING — safe to leave for a few test signups,
    // remove once the three cases (new / existing confirmed / existing
    // unconfirmed) have been confirmed against the live Supabase project.
    // Logs no password, no access/refresh token, no verification token —
    // only shape/metadata needed to tell the three cases apart.
    console.info("[auth][signup-debug]", {
      hasError: !!error,
      errorMessage: error?.message ?? null,
      errorStatus: (error as { status?: number } | null)?.status ?? null,
      hasUser: !!data?.user,
      identitiesCount: data?.user?.identities?.length ?? null,
      emailConfirmedAt: data?.user?.email_confirmed_at ?? null,
      hasSession: !!data?.session,
    });
    if (error) return toast.error(error.message);
    // Supabase deliberately returns a 200 with no error for an email that's
    // already registered and confirmed — it does NOT create a second
    // account or resend anything — to avoid a distinct error response an
    // attacker could use to enumerate which emails are registered. The one
    // signal it does give back safely: `identities` comes back empty for an
    // existing confirmed user, but populated for a genuinely new signup (or
    // a resend to an existing *unconfirmed* one). Reading that off the same
    // response — no extra lookup call — is what lets us show an accurate
    // message without opening a fresh enumeration hole.
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      toast.error("Email already registered. Please try with another email.");
      return;
    }
    toast.success("Account created! Check your email for a verification link before signing in.", {
      duration: 8000,
    });
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-background to-secondary">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg">
            <Milk className="h-8 w-8" />
          </div>
          <h1 className="text-3xl font-bold">DairyBook</h1>
          <p className="text-muted-foreground text-sm mt-1">Complete Dairy Management ERP</p>
        </div>

        <Card className="p-6">
          <Tabs defaultValue="login">
            <TabsList className="grid grid-cols-2 w-full">
              <TabsTrigger value="login">Sign in</TabsTrigger>
              <TabsTrigger value="register">Create account</TabsTrigger>
            </TabsList>

            <TabsContent value="login" className="mt-6">
              <form onSubmit={handleLogin} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="l-email">Email</Label>
                  <Input id="l-email" name="email" type="email" required autoComplete="email" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="l-pass">Password</Label>
                  <Input id="l-pass" name="password" type="password" required autoComplete="current-password" />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Signing in…" : "Sign in"}
                </Button>
                <div className="text-center text-sm">
                  <Link to="/forgot-password" className="text-primary hover:underline">Forgot password?</Link>
                </div>
              </form>
            </TabsContent>

            <TabsContent value="register" className="mt-6">
              <form onSubmit={handleRegister} className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="r-biz">Business name</Label>
                  <Input id="r-biz" name="business_name" required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="r-own">Owner name</Label>
                  <Input id="r-own" name="owner_name" required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="r-email">Email</Label>
                  <Input id="r-email" name="email" type="email" required autoComplete="email" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="r-pass">Password</Label>
                  <Input id="r-pass" name="password" type="password" required minLength={6} autoComplete="new-password" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="r-conf">Confirm password</Label>
                  <Input id="r-conf" name="confirm" type="password" required minLength={6} autoComplete="new-password" />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Creating…" : "Create account"}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        </Card>
      </div>
    </div>
  );
}
