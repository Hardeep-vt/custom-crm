import { useCallback, useContext, useEffect, useState, createContext, type PropsWithChildren } from "react";
import { useQueryClient } from "@tanstack/react-query";

import {
  apiFetch,
  clearAccessToken,
  getAccessToken,
  saveAccessToken,
  UNAUTHORIZED_EVENT,
  type LoginResponse,
} from "../api/client";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: "rep" | "lead";
  team: "sales" | "presentation";
  is_active: boolean;
}

interface AuthContextValue {
  user: CurrentUser | null;
  isLoading: boolean;
  authError: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  retrySession: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [isLoading, setIsLoading] = useState(() => Boolean(getAccessToken()));
  const [authError, setAuthError] = useState<string | null>(null);

  const logout = useCallback(() => {
    clearAccessToken();
    setUser(null);
    setAuthError(null);
    queryClient.clear();
  }, [queryClient]);

  const refreshSession = useCallback(async () => {
    if (!getAccessToken()) return;

    try {
      const response = await apiFetch("/api/auth/me");
      if (response.status === 401) {
        clearAccessToken();
        setUser(null);
        return;
      }
      if (!response.ok) {
        setAuthError("Could not verify your session. Please try again.");
        return;
      }
      setUser((await response.json()) as CurrentUser);
      setAuthError(null);
    } catch {
      setAuthError("Could not connect to the server. Check that the API is running.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const retrySession = useCallback(() => {
    setIsLoading(true);
    setAuthError(null);
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    window.addEventListener(UNAUTHORIZED_EVENT, logout);
    if (getAccessToken()) {
      void Promise.resolve().then(refreshSession);
    }
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, logout);
  }, [logout, refreshSession]);

  const login = useCallback(async (email: string, password: string) => {
    let response: Response;
    try {
      response = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
    } catch {
      throw new Error("Could not connect to the sign-in server. Check that the backend is running and try again.");
    }
    if (response.status >= 500) {
      throw new Error("The sign-in server is temporarily unavailable. Please try again shortly.");
    }
    const body = (await response.json().catch(() => null)) as
      | (LoginResponse & { detail?: unknown })
      | null;

    if (!response.ok || !body?.access_token) {
      const detail = body?.detail;
      const message =
        typeof detail === "string"
          ? detail
          : response.status === 401
            ? "The email or password is incorrect."
            : "Could not sign in. Check your details and try again.";
      throw new Error(message);
    }

    saveAccessToken(body.access_token);
    const meResponse = await apiFetch("/api/auth/me");
    if (!meResponse.ok) {
      clearAccessToken();
      throw new Error("Sign-in succeeded, but your account could not be loaded. Please try again.");
    }
    setUser((await meResponse.json()) as CurrentUser);
    setAuthError(null);
    queryClient.clear();
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ user, isLoading, authError, login, logout, retrySession }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
}
