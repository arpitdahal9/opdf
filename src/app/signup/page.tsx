import type { Metadata } from "next";

import { BreadcrumbSchema } from "@/components/shared/BreadcrumbSchema";
import { AuthModeLink, ClerkAuthPanel } from "@/components/auth/ClerkAuthPanel";

export const metadata: Metadata = {
  title: "Sign up | PleaseFixMyPDF",
  description: "Create a PleaseFixMyPDF account.",
  alternates: { canonical: "https://pleasefixmypdf.com/signup/" },
  robots: { index: false, follow: true },
};

const breadcrumbs = [
  { name: "Home", url: "/" },
  { name: "Sign up", url: "/signup" },
];

export default function SignupPage() {
  return (
    <>
      <BreadcrumbSchema items={breadcrumbs} />
      <div className="page-wrap animate-fadeIn flex min-h-[60vh] items-center justify-center">
        <div className="card-surface w-full max-w-md p-6 sm:p-8">
          <h1 className="text-2xl font-bold text-gray-900">Sign up</h1>
          <p className="mt-1 text-sm text-gray-600">
            Create an account with your email verification code to manage your Pro access.
          </p>
          <ClerkAuthPanel mode="sign-up" />
          <p className="mt-6 text-center text-sm text-gray-600">
            Already have an account?{" "}
            <AuthModeLink href="/login/" className="font-medium text-primary hover:underline">
              Log in
            </AuthModeLink>
          </p>
        </div>
      </div>
    </>
  );
}
