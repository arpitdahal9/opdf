import type { CustomerInfo, Offering, Package, Purchases } from "@revenuecat/purchases-js";

export interface BillingProvider {
  configured: boolean;
  configure(appUserId: string): Promise<void>;
  getCustomerInfo(appUserId: string): Promise<CustomerInfo>;
  getOffering(appUserId: string, offeringId: string): Promise<Offering | null>;
  purchase(appUserId: string, rcPackage: Package): Promise<CustomerInfo>;
}

const publicKey = process.env.NEXT_PUBLIC_REVENUECAT_WEB_BILLING_KEY;
export const revenueCatConfigured = Boolean(
  publicKey && publicKey.startsWith("rcb_") && publicKey.length > 18 && !/placeholder|replace[_-]?me/i.test(publicKey),
);

let purchases: Purchases | null = null;

async function getPurchases(appUserId: string): Promise<Purchases> {
  if (!revenueCatConfigured || !publicKey) {
    throw new Error("RevenueCat Web Billing is not configured.");
  }
  const sdk = await import("@revenuecat/purchases-js");
  if (!sdk.Purchases.isConfigured()) {
    purchases = sdk.Purchases.configure({ apiKey: publicKey, appUserId });
  } else {
    purchases = sdk.Purchases.getSharedInstance();
    if (purchases.getAppUserId() !== appUserId) {
      await purchases.changeUser(appUserId);
    }
  }
  return purchases;
}

export const revenueCatBillingProvider: BillingProvider = {
  configured: revenueCatConfigured,
  async configure(appUserId) {
    await getPurchases(appUserId);
  },
  async getCustomerInfo(appUserId) {
    const sdk = await getPurchases(appUserId);
    return sdk.getCustomerInfo();
  },
  async getOffering(appUserId, offeringId) {
    const sdk = await getPurchases(appUserId);
    const offerings = await sdk.getOfferings();
    return offerings.all[offeringId] ?? null;
  },
  async purchase(appUserId, rcPackage) {
    const sdk = await getPurchases(appUserId);
    const result = await sdk.purchase({ rcPackage });
    return result.customerInfo;
  },
};

export function hasEntitlement(customerInfo: CustomerInfo, entitlementId: string) {
  return Boolean(customerInfo.entitlements.active[entitlementId]);
}
