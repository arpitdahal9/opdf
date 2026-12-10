"use client";

import type { CustomerInfo, Offering, Package } from "@revenuecat/purchases-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuthAdapter } from "@/lib/auth/AuthProvider";
import { hasEntitlement, revenueCatBillingProvider, type BillingProvider } from "@/lib/billing/provider";

const ENTITLEMENT_ID = process.env.NEXT_PUBLIC_RC_ENTITLEMENT_ID || "pro";
const OFFERING_ID = process.env.NEXT_PUBLIC_RC_OFFERING_ID || "default";

interface ProState {
  configured: boolean;
  isLoading: boolean;
  isPro: boolean;
  offering: Offering | null;
  managementUrl: string | null;
  error: string | null;
  refresh: () => Promise<boolean>;
  purchasePackage: (packageId: string) => Promise<boolean>;
}

const emptyState: ProState = {
  configured: false, isLoading: false, isPro: false, offering: null,
  managementUrl: null, error: null, refresh: async () => false,
  purchasePackage: async () => false,
};
const ProContext = createContext<ProState>(emptyState);

export function ProProvider({ children, billing = revenueCatBillingProvider }: { children: ReactNode; billing?: BillingProvider }) {
  const auth = useAuthAdapter();
  const [isPro, setIsPro] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [offering, setOffering] = useState<Offering | null>(null);
  const [managementUrl, setManagementUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const userId = auth.signedIn ? auth.userId : null;
  // Ignore RevenueCat responses that arrive after the signed-in user changed,
  // so one account's Pro state can never be applied to another.
  const currentUserRef = useRef<string | null>(userId);
  currentUserRef.current = userId;

  const applyCustomerInfo = useCallback((customerInfo: CustomerInfo) => {
    setIsPro(hasEntitlement(customerInfo, ENTITLEMENT_ID));
    setManagementUrl(customerInfo.managementURL ?? null);
  }, []);

  const refresh = useCallback(async () => {
    if (!userId) { setIsPro(false); setOffering(null); return false; }
    if (!billing.configured) { setError("RevenueCat checkout is not configured yet."); return false; }
    setIsLoading(true);
    setError(null);
    try {
      await billing.configure(userId);
      const [customerInfo, nextOffering] = await Promise.all([
        billing.getCustomerInfo(userId),
        billing.getOffering(userId, OFFERING_ID),
      ]);
      if (currentUserRef.current !== userId) return false;
      applyCustomerInfo(customerInfo);
      setOffering(nextOffering);
      return hasEntitlement(customerInfo, ENTITLEMENT_ID);
    } catch {
      if (currentUserRef.current !== userId) return false;
      setError("We couldn't refresh your Pro status. Please try again.");
      setIsPro(false);
      setManagementUrl(null);
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [applyCustomerInfo, billing, userId]);

  const purchasePackage = useCallback(async (packageId: string) => {
    if (!userId) throw new Error("Sign in before starting checkout.");
    if (!billing.configured) throw new Error("RevenueCat checkout is not configured yet.");
    let activeOffering = offering;
    if (!activeOffering) {
      activeOffering = await billing.getOffering(userId, OFFERING_ID);
      setOffering(activeOffering);
    }
    const selectedPackage = activeOffering?.availablePackages.find((item: Package) => item.identifier === packageId);
    if (!selectedPackage) throw new Error("This plan is not available right now. Please refresh and try again.");
    setError(null);
    await billing.configure(userId);
    const purchasedInfo = await billing.purchase(userId, selectedPackage);
    if (currentUserRef.current !== userId) return false;
    applyCustomerInfo(purchasedInfo);
    const latestInfo = await billing.getCustomerInfo(userId);
    if (currentUserRef.current !== userId) return false;
    applyCustomerInfo(latestInfo);
    return hasEntitlement(latestInfo, ENTITLEMENT_ID);
  }, [applyCustomerInfo, billing, offering, userId]);

  useEffect(() => {
    if (!auth.loaded) return;
    if (!userId) {
      setIsPro(false); setOffering(null); setManagementUrl(null); setIsLoading(false); setError(null);
      return;
    }
    setIsPro(false);
    setManagementUrl(null);
    setOffering(null);
    if (!billing.configured) { setIsLoading(false); return; }
    void refresh();
  }, [auth.loaded, billing.configured, refresh, userId]);

  const value = useMemo(() => ({
    configured: billing.configured, isLoading, isPro, offering, managementUrl, error,
    refresh, purchasePackage,
  }), [billing.configured, error, isLoading, isPro, managementUrl, offering, purchasePackage, refresh]);

  return <ProContext.Provider value={value}>{children}</ProContext.Provider>;
}

export function usePro() { return useContext(ProContext); }
