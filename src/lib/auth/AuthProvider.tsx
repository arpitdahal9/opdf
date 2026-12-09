"use client";

import {
  ClerkProvider,
  useAuth as useClerkAuth,
  useUser,
} from "@clerk/react";
import { createContext, useContext, type ReactNode } from "react";

export interface AuthState {
  configured: boolean;
  loaded: boolean;
  signedIn: boolean;
  userId: string | null;
  email: string | null;
  displayName: string | null;
  signOut: () => Promise<void>;
}

const fallbackState: AuthState = {
  configured: false,
  loaded: true,
  signedIn: false,
  userId: null,
  email: null,
  displayName: null,
  signOut: async () => {},
};

const AuthContext = createContext<AuthState>(fallbackState);

function hasClerkConfiguration(value: string | undefined): value is string {
  return Boolean(value && value.startsWith("pk_") && value.length > 24 && !/placeholder|replace[_-]?me/i.test(value));
}

function ClerkSessionBridge({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, userId, signOut } = useClerkAuth();
  const { user } = useUser();
  const email = user?.primaryEmailAddress?.emailAddress ?? null;
  const displayName = user?.fullName ?? email;

  return (
    <AuthContext.Provider
      value={{
        configured: true,
        loaded: isLoaded,
        signedIn: Boolean(isSignedIn && userId),
        userId: userId ?? null,
        email,
        displayName,
        signOut: async () => { await signOut(); },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!hasClerkConfiguration(publishableKey)) {
    return <AuthContext.Provider value={fallbackState}>{children}</AuthContext.Provider>;
  }

  return (
    <ClerkProvider publishableKey={publishableKey}>
      <ClerkSessionBridge>{children}</ClerkSessionBridge>
    </ClerkProvider>
  );
}

export function useAuthAdapter() {
  return useContext(AuthContext);
}
