"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuthAdapter } from "@/lib/auth/AuthProvider";
import { usePro } from "@/lib/billing/ProProvider";

export function AccountMenu({ compact = false }: { compact?: boolean }) {
  const auth = useAuthAdapter();
  const pro = usePro();
  const [message, setMessage] = useState("");
  const shell = compact ? "w-full" : "relative";

  if (!auth.configured) {
    return (
      <div className={`${shell} flex flex-wrap items-center gap-3`}>
        <span className="text-xs text-muted-foreground">Sign-in is not configured yet.</span>
        <Link href="/login/" className="text-sm font-medium text-primary hover:underline">Log in</Link>
        <Link href="/signup/" className="text-sm font-medium text-primary hover:underline">Create account</Link>
      </div>
    );
  }
  if (!auth.loaded) return <span className="text-sm text-muted-foreground" aria-live="polite">Loading account…</span>;
  if (!auth.signedIn) {
    return (
      <div className={`${shell} flex items-center gap-3`}>
        <Link href="/login/" className="text-sm font-medium hover:text-primary">Log in</Link>
        <Link href="/signup/" className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">Sign up</Link>
      </div>
    );
  }

  const restore = async () => {
    setMessage("Checking your Pro access…");
    const active = await pro.refresh();
    setMessage(active ? "Pro access restored." : "No active Pro entitlement was found.");
  };

  return (
    <details className={`${shell} group`}>
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="max-w-40 truncate">{auth.displayName || "Account"}</span>
        {pro.isPro && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">Pro</span>}
        <span aria-hidden="true">▾</span>
      </summary>
      <div className={`${compact ? "mt-2" : "absolute right-0 top-full z-50 mt-2 w-64"} min-w-56 rounded-xl border border-border bg-background p-3 shadow-lg`}>
        <p className="truncate px-2 py-1 text-xs text-muted-foreground">{auth.email || auth.userId}</p>
        {pro.managementUrl ? (
          <a href={pro.managementUrl} target="_blank" rel="noopener noreferrer" className="block rounded-md px-2 py-2 text-sm hover:bg-muted">Manage subscription</a>
        ) : (
          <span className="block px-2 py-2 text-sm text-muted-foreground">Manage subscription unavailable</span>
        )}
        <button type="button" onClick={() => void restore()} disabled={pro.isLoading} className="w-full rounded-md px-2 py-2 text-left text-sm hover:bg-muted disabled:opacity-60">
          {pro.isLoading ? "Refreshing…" : "Restore Pro"}
        </button>
        {message && <p className="px-2 py-1 text-xs text-muted-foreground" role="status">{message}</p>}
        {pro.error && <p className="px-2 py-1 text-xs text-destructive" role="status">{pro.error}</p>}
        <button type="button" onClick={() => void auth.signOut()} className="mt-1 w-full rounded-md px-2 py-2 text-left text-sm text-muted-foreground hover:bg-muted">Sign out</button>
      </div>
    </details>
  );
}
