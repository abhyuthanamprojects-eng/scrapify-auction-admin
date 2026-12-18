import { useAuth } from "@/hooks/use-auth";
import { ADMIN_ROLES, roleCan, type AdminRole, type Permission } from "@/lib/ops/roles";

export type { AdminRole };
export { ADMIN_ROLES };

// Every consumer uses the authenticated snapshot, with no privileged fallback.
export function useRole(): [AdminRole | null, (r: AdminRole) => void] {
  const { role } = useAuth();
  return [role, () => {}];
}

export function useCan(): (p: Permission) => boolean {
  const [role] = useRole();
  return (p: Permission) => roleCan(role, p);
}
