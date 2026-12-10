"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { useAuthAdapter } from "@/lib/auth/AuthProvider";
import { usePro } from "@/lib/billing/ProProvider";

export function SuccessStatus() {
  const auth = useAuthAdapter();
  const { isLoading, isPro, error, refresh } = usePro();
  const requested = useRef(false);
  useEffect(() => {
    if (!auth.loaded || !auth.signedIn || requested.current) return;
    requested.current = true;
    void refresh();
  }, [auth.loaded, auth.signedIn, refresh]);

  if (!auth.configured) return <p role="status">Sign-in is not configured yet, so this purchase cannot be matched to an account.</p>;
  if (!auth.loaded || isLoading) return <p role="status" aria-live="polite">Checking your Pro access…</p>;
  if (!auth.signedIn) return <p>Please <Link className="text-primary underline" href="/login/?redirect_url=%2Fpricing%2Fsuccess%2F">sign in</Link> to check your purchase.</p>;
  if (isPro) return <p role="status" className="text-lg font-semibold text-primary">Pro unlocked. Your account is ready.</p>;
  return (
    <div role="status" className="space-y-4">
      <p>Still processing. Refresh in a minute to check again.</p>
      <button type="button" onClick={() => void refresh()} disabled={isLoading} className="primary-button">
        {isLoading ? "Checking…" : "Refresh Pro status"}
      </button>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
