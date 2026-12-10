"use client";

import { SignIn, SignUp } from "@clerk/react";
import { useAuthAdapter } from "@/lib/auth/AuthProvider";

export function ClerkAuthPanel({ mode }: { mode: "sign-in" | "sign-up" }) {
  const auth = useAuthAdapter();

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
        <SignIn routing="hash" signUpUrl="/signup/" forceRedirectUrl="/" />
      ) : (
        <SignUp routing="hash" signInUrl="/login/" forceRedirectUrl="/" />
      )}
    </div>
  );
}
