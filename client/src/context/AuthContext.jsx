import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { apiRequest } from "../lib/api.js";

const AuthContext = createContext(null);
const TOKEN_KEY = "clientpulse_access_token";

function readStoredToken() {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function storeToken(token) {
  try {
    window.sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    throw new Error("Your browser could not store this sign-in session. Check its privacy settings and try again.");
  }
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(readStoredToken);
  const [user, setUser] = useState(null);
  const [isChecking, setIsChecking] = useState(Boolean(readStoredToken()));

  useEffect(() => {
    function handleUnauthorized(event) {
      const currentToken = readStoredToken();
      if (event.detail?.token && currentToken && event.detail.token !== currentToken) return;
      try { window.sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage may be disabled */ }
      setToken(null);
      setUser(null);
      setIsChecking(false);
    }
    window.addEventListener("clientpulse:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("clientpulse:unauthorized", handleUnauthorized);
  }, []);

  useEffect(() => {
    let isCurrent = true;

    if (!token) {
      setUser(null);
      setIsChecking(false);
      return () => { isCurrent = false; };
    }

    setIsChecking(true);
    apiRequest("/api/auth/me", { token })
      .then((result) => {
        if (isCurrent) setUser(result.user);
      })
      .catch(() => {
        try { window.sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage may be disabled */ }
        if (isCurrent) {
          setToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (isCurrent) setIsChecking(false);
      });

    return () => { isCurrent = false; };
  }, [token]);

  async function signIn(email, password) {
    const result = await apiRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });

    if (!result?.token) throw new Error("The server did not return a sign-in token. Please try again.");
    storeToken(result.token);
    setToken(result.token);
    setUser(result.user ?? null);
    setIsChecking(false);
    return result.user;
  }

  function establishSession(sessionToken, sessionUser) {
    if (!sessionToken || !sessionUser) throw new Error("The invitation response did not include a valid sign-in session.");
    storeToken(sessionToken);
    setToken(sessionToken);
    setUser(sessionUser);
    setIsChecking(false);
  }

  function signOut() {
    try { window.sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage may be disabled */ }
    setToken(null);
    setUser(null);
    setIsChecking(false);
  }

  function updateUserProfile(profile) {
    setUser((current) => current ? { ...current, ...profile } : current);
  }

  function replaceSessionToken(nextToken) {
    if (!nextToken) throw new Error("The server did not return an updated sign-in token.");
    storeToken(nextToken);
    setToken(nextToken);
  }

  const value = useMemo(() => ({
    token,
    user,
    isChecking,
    isAuthenticated: Boolean(token && user),
    signIn,
    establishSession,
    signOut,
    updateUserProfile,
    replaceSessionToken,
  }), [token, user, isChecking, replaceSessionToken]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider.");
  return context;
}
