export const BILLING_PLANS = {
  monthly: { packageId: "$rc_monthly", cadence: "/month" },
  lifetime: { packageId: "$rc_lifetime", cadence: "" },
} as const;

export type BillingPlan = keyof typeof BILLING_PLANS;
