import type { Metadata } from "next";
import Link from "next/link";
import { SuccessStatus } from "@/components/pricing/SuccessStatus";

export const metadata: Metadata = {
  title: "Pro purchase status | PleaseFixMyPDF",
  description: "Check whether your PleaseFixMyPDF Pro entitlement is active.",
  robots: { index: false, follow: false },
};

export default function PricingSuccessPage() {
  return (
    <div className="page-wrap flex min-h-[60vh] items-center justify-center">
      <section className="card-surface w-full max-w-xl space-y-5 p-6 text-center sm:p-8">
        <h1 className="text-2xl font-bold">Your Pro purchase status</h1>
        <SuccessStatus />
        <Link href="/tools/" className="inline-block text-sm font-medium text-primary underline">Return to PDF tools</Link>
      </section>
    </div>
  );
}
