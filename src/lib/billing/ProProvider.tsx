"use client";

import type { CustomerInfo, Offering, Package } from "@revenuecat/purchases-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuthAdapter } from "@/lib/auth/AuthProvider";
import { hasEntitlement, revenueCatBillingProvider, type BillingProvider } from "@/lib/billing/provider";

const ENTITLEMENT_ID = process.env.NEXT_PUBLIC_RC_ENTITLEMENT_ID || "pro";
const OFFERING_ID = process.env.NEXT_PUBLIC_RC_OFFERING_ID || "default";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface ProCache {
  isPro: boolean;
  managementUrl: string | null;
  updatedAt: number;
}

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

function cacheKey(userId: string) {
  return `pfmpdf:pro:${encodeURIComponent(userId)}`;
}

function readCache(userId: string): ProCache | null {
  try {
    const value = localStorage.getItem(cacheKey(userId));
    if (!value) return null;
    const cache = JSON.parse(value) as ProCache;
    if (typeof cache.isPro !== "boolean" || typeof cache.updatedAt !== "number") return null;
    return cache;
  } catch {
    return null;
  }
}

function storeCache(userId: string, customerInfo: CustomerInfo) {
  const cache: ProCache = {
    isPro: hasEntitlement(customerInfo, ENTITLEMENT_ID),
    managementUrl: customerInfo.managementURL ?? null,
    updatedAt: Date.now(),
  };
  try { localStorage.setItem(cacheKey(userId), JSON.stringify(cache)); } catch { /* storage may be disabled */ }
  return cache;
}

export function ProProvider({ children, billing = revenueCatBillingProvider }: { children: ReactNode; billing?: BillingProvider }) {
  const auth = useAuthAdapter();
  const [isPro, setIsPro] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [offering, setOffering] = useState<Offering | null>(null);
  const [managementUrl, setManagementUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const userId = auth.signedIn ? auth.userId : null;

  const applyCustomerInfo = useCallback((customerInfo: CustomerInfo, id: string) => {
    const cache = storeCache(id, customerInfo);
    setIsPro(cache.isPro);
    setManagementUrl(cache.managementUrl);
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
      applyCustomerInfo(customerInfo, userId);
      setOffering(nextOffering);
      return hasEntitlement(customerInfo, ENTITLEMENT_ID);
    } catch {
      setError("We couldn't refresh your Pro status. Please try again.");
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
    applyCustomerInfo(purchasedInfo, userId);
    const latestInfo = await billing.getCustomerInfo(userId);
    applyCustomerInfo(latestInfo, userId);
    return hasEntitlement(latestInfo, ENTITLEMENT_ID);
  }, [applyCustomerInfo, billing, offering, userId]);

  useEffect(() => {
    if (!auth.loaded) return;
    if (!userId) {
      setIsPro(false); setOffering(null); setManagementUrl(null); setIsLoading(false); setError(null);
      return;
    }
    const cached = readCache(userId);
    const cacheFresh = Boolean(cached && Date.now() - cached.updatedAt < CACHE_TTL_MS);
    setIsPro(Boolean(cacheFresh && cached?.isPro));
    setManagementUrl(cacheFresh ? cached?.managementUrl ?? null : null);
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
