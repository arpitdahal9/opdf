"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuthAdapter } from "@/lib/auth/AuthProvider";
import { usePro } from "@/lib/billing/ProProvider";
import { BILLING_PLANS, type BillingPlan } from "@/lib/billing/plans";

export function CheckoutButton({ plan, children, className }: { plan: BillingPlan; children: ReactNode; className?: string }) {
  const router = useRouter();
  const auth = useAuthAdapter();
  const pro = usePro();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const resumed = useRef(false);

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
      const unlocked = await pro.purchasePackage(BILLING_PLANS[plan].packageId);
      if (unlocked) router.push("/pricing/success/");
      else setMessage("Checkout finished, but Pro is not active yet. Check again in a minute.");
    } catch (error) {
      if (isUserCancelled(error)) setMessage("Checkout was cancelled. No payment was taken.");
      else setMessage(error instanceof Error ? error.message : "Checkout could not be started. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // After sign-in, /login/ returns here with ?plan=<plan>. Resume the checkout
  // the user already chose once, then drop the parameter so a reload does not
  // reopen checkout.
  useEffect(() => {
    if (resumed.current || !auth.loaded || !auth.signedIn || pro.isLoading) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("plan") !== plan) return;
    resumed.current = true;
    params.delete("plan");
    const query = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
    if (pro.isPro) return;
    void handleClick();
    // handleClick reads the latest auth/pro state when it runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.loaded, auth.signedIn, plan, pro.isLoading, pro.isPro]);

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

function isUserCancelled(error: unknown) {
  // RevenueCat ErrorCode.UserCancelledError === 1
  return Boolean(error && typeof error === "object" && "errorCode" in error && (error as { errorCode?: unknown }).errorCode === 1);
}
