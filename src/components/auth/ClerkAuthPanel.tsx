"use client";

import { SignIn, SignUp } from "@clerk/react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useAuthAdapter } from "@/lib/auth/AuthProvider";

function safeRedirectUrl(value: string | null) {
  if (!value?.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin ? `${url.pathname}${url.search}${url.hash}` : "/";
  } catch {
    return "/";
  }
}

function subscribeToLocation(callback: () => void) {
  window.addEventListener("popstate", callback);
  return () => window.removeEventListener("popstate", callback);
}

function useLocationSearch() {
  return useSyncExternalStore(
    subscribeToLocation,
    () => window.location.search,
    () => "",
  );
}

export function AuthModeLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  const search = useLocationSearch();
  const rawRedirect = new URLSearchParams(search).get("redirect_url");
  const redirectUrl = rawRedirect ? safeRedirectUrl(rawRedirect) : null;
  const target = redirectUrl ? `${href}?redirect_url=${encodeURIComponent(redirectUrl)}` : href;

  return <Link href={target} className={className}>{children}</Link>;
}

export function ClerkAuthPanel({ mode }: { mode: "sign-in" | "sign-up" }) {
  const auth = useAuthAdapter();
  const search = useLocationSearch();
  const redirectUrl = safeRedirectUrl(new URLSearchParams(search).get("redirect_url"));

  if (!auth.configured) {
    return (
      <div className="mt-6 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" role="status">
        <p className="font-semibold">Sign-in is not configured yet.</p>
        <p className="mt-1">Email-code sign-in will be available after the Clerk publishable key is configured.</p>
      </div>
    );
  }

  return (
    <div className="mt-6">
      <p className="mb-4 text-sm text-gray-600">Enter your email and Clerk will send a verification code.</p>
      {mode === "sign-in" ? (
        <SignIn routing="hash" signUpUrl={`/signup/?redirect_url=${encodeURIComponent(redirectUrl)}`} forceRedirectUrl={redirectUrl} />
      ) : (
        <SignUp routing="hash" signInUrl={`/login/?redirect_url=${encodeURIComponent(redirectUrl)}`} forceRedirectUrl={redirectUrl} />
      )}
    </div>
  );
}
