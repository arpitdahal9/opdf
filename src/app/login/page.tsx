import type { Metadata } from "next";

import { BreadcrumbSchema } from "@/components/shared/BreadcrumbSchema";
import { AuthModeLink, ClerkAuthPanel } from "@/components/auth/ClerkAuthPanel";

export const metadata: Metadata = {
  title: "Log in | PleaseFixMyPDF",
  description: "Log in to your PleaseFixMyPDF account.",
  alternates: { canonical: "https://pleasefixmypdf.com/login/" },
  robots: { index: false, follow: true },
};

const breadcrumbs = [
  { name: "Home", url: "/" },
  { name: "Log in", url: "/login" },
];

export default function LoginPage() {
  return (
    <>
      <BreadcrumbSchema items={breadcrumbs} />
      <div className="page-wrap animate-fadeIn flex min-h-[60vh] items-center justify-center">
        <div className="card-surface w-full max-w-md p-6 sm:p-8">
          <h1 className="text-2xl font-bold text-gray-900">Log in</h1>
          <p className="mt-1 text-sm text-gray-600">
            Sign in to your account to access your tools and settings.
          </p>
          <ClerkAuthPanel mode="sign-in" />
          <p className="mt-6 text-center text-sm text-gray-600">
            Don&apos;t have an account?{" "}
            <AuthModeLink href="/signup/" className="font-medium text-primary hover:underline">
              Sign up
            </AuthModeLink>
          </p>
        </div>
      </div>
    </>
  );
}
