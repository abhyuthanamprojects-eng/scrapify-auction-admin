import type { ApiRecord } from "@/lib/api-record";
import { useEffect, useState, useCallback, useRef } from "react";
import { type AdminRole } from "@/lib/ops/roles";
import { toast } from "sonner";
import { adminApi, ApiForbiddenError, ApiUnauthorizedError } from "@/lib/api-client";

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  phone?: string;
  employeeId: string;
  role: AdminRole;
  department: string;
  avatar?: string;
  status: "active" | "suspended" | "pending_mfa";
  mfaEnabled: boolean;
  lastLogin?: string;
  permissions?: string[];
}

// Session-only storage keys — sessionStorage clears when the browser closes
const USER_KEY = "scrapify_admin_user_session";
const TOKEN_KEY = "scrapify_admin_token";

export type AuthStatus = "checking" | "authenticated" | "unauthenticated";

function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(TOKEN_KEY);
}

function setStoredSession(user: StaffUser, token: string) {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(USER_KEY, JSON.stringify(user));
  window.sessionStorage.setItem(TOKEN_KEY, token);
  window.sessionStorage.setItem("admin.role.v2", user.role);
  adminApi.setToken(token);
}

function clearStoredSession() {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(USER_KEY);
  window.sessionStorage.removeItem(TOKEN_KEY);
  window.sessionStorage.removeItem("admin.role.v2");
  // Also clear any stale localStorage from old implementation
  window.localStorage.removeItem(USER_KEY);
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem("admin.role.v2");
  adminApi.setToken(null);
  validatedToken = null;
}

const API_ROLE_TO_STAFF_ROLE: Record<string, AdminRole> = {
  super_admin: "Super Admin",
  admin: "Admin",
  operations: "Operations",
  procurement_manager: "Auction Manager",
  warranty_manager: "Warranty Manager",
  compliance: "Compliance",
  finance_manager: "Finance",
  technical_evaluator: "Operations",
  auditor: "Auditor",
};

function mapApiUserToStaff(apiUser: ApiRecord): StaffUser {
  const apiRole = String(apiUser?.role ?? "").toLowerCase();
  const role = API_ROLE_TO_STAFF_ROLE[apiRole];

  if (!role) {
    throw new Error("This account is not authorized for the Admin Portal.");
  }

  return {
    id: String(apiUser.id ?? apiUser.code ?? ""),
    name: apiUser.name ?? apiUser.full_name ?? "Admin User",
    email: apiUser.email ?? "",
    phone: apiUser.phone ?? undefined,
    employeeId: apiUser.employee_id ?? apiUser.code ?? `STF-${apiUser.id}`,
    role,
    department: apiUser.department ?? "Administration",
    avatar: apiUser.avatar ?? undefined,
    status: apiUser.status === "active" ? "active" : "suspended",
    mfaEnabled: apiUser.mfa_enabled ?? false,
    lastLogin: apiUser.last_login_at ?? undefined,
    permissions: apiUser.permissions ?? [],
  };
}

function getStoredUserSnapshot(): StaffUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StaffUser;
    return parsed?.role ? parsed : null;
  } catch {
    return null;
  }
}

type AuthSnapshot = {
  user: StaffUser | null;
  token: string | null;
  authStatus: AuthStatus;
};

let sharedAuthSnapshot: AuthSnapshot = {
  user: null,
  token: null,
  authStatus: "checking",
};
const authListeners = new Set<(snapshot: AuthSnapshot) => void>();
let inflightMePromise: Promise<void> | null = null;
let inflightToken: string | null = null;
let validatedToken: string | null = null;

function publishAuthSnapshot(next: AuthSnapshot) {
  sharedAuthSnapshot = next;
  authListeners.forEach((listener) => listener(next));
}

function hydrateAuthFromSession(): AuthSnapshot {
  if (typeof window === "undefined") return sharedAuthSnapshot;
  const storedToken = getStoredToken();
  if (!storedToken) {
    return { user: null, token: null, authStatus: "unauthenticated" };
  }
  const storedUser = getStoredUserSnapshot();
  return {
    user: storedUser,
    token: storedToken,
    authStatus: storedUser ? "authenticated" : "checking",
  };
}

export function useAuth() {
  const [snapshot, setSnapshot] = useState<AuthSnapshot>(() => sharedAuthSnapshot);
  const startedRef = useRef(false);

  useEffect(() => {
    authListeners.add(setSnapshot);
    const initial = hydrateAuthFromSession();
    setSnapshot(initial);
    sharedAuthSnapshot = initial;

    if (!initial.token) {
      publishAuthSnapshot({ user: null, token: null, authStatus: "unauthenticated" });
      return () => {
        authListeners.delete(setSnapshot);
      };
    }

    if (initial.user?.role) {
      window.sessionStorage.setItem("admin.role.v2", initial.user.role);
      window.dispatchEvent(new CustomEvent("admin:role"));
    }

    adminApi.setToken(initial.token);

    if (
      !startedRef.current &&
      validatedToken !== initial.token &&
      (!inflightMePromise || inflightToken !== initial.token)
    ) {
      startedRef.current = true;
      const activeToken = initial.token;
      inflightToken = activeToken;
      inflightMePromise = adminApi
        .me()
        .then((res: ApiRecord) => {
          if (getStoredToken() !== activeToken) return;
          const apiUser = res.user ?? res.data?.user ?? res.data ?? res;
          const validatedUser = mapApiUserToStaff(apiUser);
          setStoredSession(validatedUser, activeToken);
          validatedToken = activeToken;
          window.dispatchEvent(new CustomEvent("admin:role"));
          publishAuthSnapshot({
            user: validatedUser,
            token: activeToken,
            authStatus: "authenticated",
          });
        })
        .catch((cause) => {
          if (getStoredToken() !== activeToken) return;
          if (cause instanceof ApiUnauthorizedError || cause instanceof ApiForbiddenError) {
            clearStoredSession();
            publishAuthSnapshot({ user: null, token: null, authStatus: "unauthenticated" });
            return;
          }
          const cached = getStoredUserSnapshot();
          publishAuthSnapshot({
            user: cached,
            token: activeToken,
            authStatus: cached ? "authenticated" : "checking",
          });
        })
        .finally(() => {
          if (inflightToken === activeToken) {
            inflightMePromise = null;
            inflightToken = null;
          }
        });
    }

    return () => {
      authListeners.delete(setSnapshot);
    };
  }, []);

  const login = useCallback(async (identifier: string, password: string): Promise<StaffUser> => {
    const res = await adminApi.login(identifier, password);
    const apiToken = res.token;
    const apiUser = res.user ?? res.data;

    if (!apiToken) {
      throw new Error("Login failed: no token received from server.");
    }

    const staffUser = mapApiUserToStaff(apiUser);
    setStoredSession(staffUser, apiToken);
    validatedToken = apiToken;
    window.dispatchEvent(new CustomEvent("admin:role"));
    publishAuthSnapshot({ user: staffUser, token: apiToken, authStatus: "authenticated" });
    toast.success(`Welcome back, ${staffUser.name}! Signed in as ${staffUser.role}.`);
    return staffUser;
  }, []);

  const logout = useCallback(async () => {
    try {
      await adminApi.logout();
    } catch {
      // Server logout may fail if token already expired — that's fine
    }
    clearStoredSession();
    publishAuthSnapshot({ user: null, token: null, authStatus: "unauthenticated" });
    toast.info("Signed out from Scrapify Operations Console.");
    if (typeof window !== "undefined") {
      window.location.href = "/login";
    }
  }, []);

  const updateProfile = useCallback((updated: Partial<StaffUser>) => {
    const prev = sharedAuthSnapshot.user;
    const activeToken = sharedAuthSnapshot.token;
    if (!prev || !activeToken) return;
    const next = { ...prev, ...updated };
    setStoredSession(next, activeToken);
    publishAuthSnapshot({ user: next, token: activeToken, authStatus: "authenticated" });
    toast.success("Profile details updated successfully.");
  }, []);

  return {
    user: snapshot.user,
    rawUser: snapshot.user,
    role: (snapshot.user?.role ?? null) as AdminRole | null,
    token: snapshot.token,
    authStatus: snapshot.authStatus,
    isAuthenticated: snapshot.authStatus === "authenticated",
    isChecking: snapshot.authStatus === "checking",
    login,
    logout,
    updateProfile,
  };
}
