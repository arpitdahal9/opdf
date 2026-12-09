"use client";

import type { ReactNode } from "react";
import { AuthProvider } from "@/lib/auth/AuthProvider";
import { ProProvider } from "@/lib/billing/ProProvider";
import { UsageLimitGuard } from "@/components/shared/UsageLimitGuard";

export function AppProviders({ children }: { children: ReactNode }) {
  return <AuthProvider><ProProvider>{children}<UsageLimitGuard /></ProProvider></AuthProvider>;
}
