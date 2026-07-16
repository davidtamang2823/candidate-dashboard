import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { api, setAuthToken } from "../api/client";

const AuthContext = createContext(null);

const STORAGE_KEY = "candidate_dashboard_session";

function decodeUserId(token) {
  try {
    const payload = token.split(".")[1];
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const parsed = JSON.parse(json);
    return parsed.sub ? Number(parsed.sub) : null;
  } catch {
    return null;
  }
}

function loadStoredSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => loadStoredSession());

  console.log("Auth Provider Rendering")

  useEffect(() => {
    setAuthToken(session?.token || null);
  }, [session]);

  const login = useCallback(async (email, password) => {
    const data = await api.login(email, password);
    const next = { token: data.access_token, role: data.role, email, userId: decodeUserId(data.access_token) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setSession(next);
    return next;
  }, []);

  const register = useCallback(async (email, password) => {
    const data = await api.register(email, password);
    const next = { token: data.access_token, role: data.role, email, userId: decodeUserId(data.access_token) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setSession(next);
    return next;
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
  }, []);

  const value = {
    session,
    isAuthenticated: !!session,
    isAdmin: session?.role === "admin",
    login,
    register,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  console.log("Auth provder reendered")
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
