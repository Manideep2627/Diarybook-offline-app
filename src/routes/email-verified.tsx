import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckCircle2, Milk } from "lucide-react";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/email-verified")({
  ssr: false,
  component: EmailVerifiedPage,
});

function EmailVerifiedPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-background to-secondary">
      <Card className="w-full max-w-md p-8 text-center space-y-4">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg">
          <Milk className="h-8 w-8" />
        </div>
        <div className="flex items-center justify-center gap-2 text-green-600">
          <CheckCircle2 className="h-6 w-6" />
          <h1 className="text-2xl font-bold">Email verified!</h1>
        </div>
        <p className="text-muted-foreground">
          Your account is confirmed. Please close this browser tab, open the DairyBook app,
          and sign in with your email and password.
        </p>
        <p className="text-xs text-muted-foreground pt-2">
          (You can also continue here in the browser if you prefer —{" "}
          <Link to="/auth" className="text-primary hover:underline">sign in</Link>.)
        </p>
      </Card>
    </div>
  );
}
