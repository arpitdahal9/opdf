"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuthAdapter } from "@/lib/auth/AuthProvider";
import { usePro } from "@/lib/billing/ProProvider";

type Plan = "monthly" | "lifetime";
const packageIds: Record<Plan, string> = { monthly: "$rc_monthly", lifetime: "$rc_lifetime" };

export function CheckoutButton({ plan, children, className }: { plan: Plan; children: ReactNode; className?: string }) {
  const router = useRouter();
  const auth = useAuthAdapter();
  const pro = usePro();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function handleClick() {
    setMessage("");
    if (!auth.configured) {
      setMessage("Sign-in is not configured yet. No purchase was started.");
      return;
    }
    if (!auth.signedIn) {
      router.push(`/login/?redirect_url=${encodeURIComponent(`/pricing/?plan=${plan}`)}`);
      return;
    }
    if (!pro.configured) {
      setMessage("Checkout is not configured yet. No purchase was started.");
      return;
    }
    setBusy(true);
    try {
      if (!pro.offering) await pro.refresh();
      const unlocked = await pro.purchasePackage(packageIds[plan]);
      if (unlocked) router.push("/pricing/success/");
      else setMessage("Checkout finished, but Pro is not active yet. Check again in a minute.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Checkout could not be started. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={() => void handleClick()} disabled={busy || pro.isPro} className={className}>
        {pro.isPro ? "Pro active" : busy ? "Opening secure checkout…" : children}
      </button>
      {message && <p role="status" className="mt-2 text-center text-sm text-destructive">{message}</p>}
      {!auth.configured && <p className="mt-2 text-center text-xs text-muted-foreground">Sign-in is not configured yet.</p>}
      {auth.configured && !pro.configured && <p className="mt-2 text-center text-xs text-muted-foreground">Checkout is coming soon.</p>}
    </div>
  );
}
