"use client";

import { BILLING_PLANS, type BillingPlan } from "@/lib/billing/plans";
import { usePro } from "@/lib/billing/ProProvider";

export function PricingPlanPrice({ plan }: { plan: BillingPlan }) {
  const { offering } = usePro();
  const packageId = BILLING_PLANS[plan].packageId;
  const packagePrice = offering?.availablePackages.find((item) => item.identifier === packageId)?.product.price.formattedPrice;

  return (
    <p className="mt-2 flex min-h-10 items-baseline gap-1 text-3xl font-bold text-gray-900 dark:text-white">
      {packagePrice ? (
        <>
          <span>{packagePrice}</span>
          {BILLING_PLANS[plan].cadence ? (
            <span className="text-base font-normal text-gray-500 dark:text-gray-400">{BILLING_PLANS[plan].cadence}</span>
          ) : null}
        </>
      ) : (
        <span className="text-sm font-normal text-gray-700 dark:text-gray-300">Price shown before payment</span>
      )}
    </p>
  );
}
