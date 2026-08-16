import { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PageHeader({ title, description, action, className }: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3 p-4 md:p-6 border-b bg-card", className)}>
      <div className="min-w-0">
        <h1 className="text-xl md:text-2xl font-bold truncate">{title}</h1>
        {description && <p className="text-sm text-muted-foreground mt-0.5">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function PageContent({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("p-4 md:p-6 space-y-4", className)}>{children}</div>;
}
