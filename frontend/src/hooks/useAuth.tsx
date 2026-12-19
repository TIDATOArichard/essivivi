"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  apiRequest,
  clearAuthSession,
  getStoredToken,
  getStoredUser,
  saveAuthSession,
} from "@/lib/api";
import { disconnectRealtimeSocket } from "@/lib/socket";
import type { TokenResponse, UserProfile, UserRole } from "@/lib/types";

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  loginWithCredentials: (identifier: string, password: string) => Promise<UserProfile>;
  registerAccount: (payload: Record<string, unknown>) => Promise<UserProfile>;
  refreshProfile: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function routeForRole(role: UserRole): string {
  if (role === "MANAGER") return "/manager";
  if (role === "DRIVER") return "/driver";
  return "/client";
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  const refreshProfile = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiRequest<UserProfile>("/auth/me");
      setUser(me);
      window.localStorage.setItem("essivivi_user_profile", JSON.stringify(me));
    } catch {
      clearAuthSession();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const cached = getStoredUser<UserProfile>();
    if (cached) {
      setUser(cached);
    }
    void refreshProfile();
  }, [refreshProfile]);

  const loginWithCredentials = async (
    identifier: string,
    password: string
  ): Promise<UserProfile> => {
    const data = await apiRequest<TokenResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier, password }),
    });
    saveAuthSession(data.access_token, data.refresh_token, data.user);
    setUser(data.user);
    return data.user;
  };

  const registerAccount = async (
    payload: Record<string, unknown>
  ): Promise<UserProfile> => {
    const data = await apiRequest<TokenResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    saveAuthSession(data.access_token, data.refresh_token, data.user);
    setUser(data.user);
    return data.user;
  };

  const logout = () => {
    disconnectRealtimeSocket();
    clearAuthSession();
    setUser(null);
    router.push("/");
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        loginWithCredentials,
        registerAccount,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
