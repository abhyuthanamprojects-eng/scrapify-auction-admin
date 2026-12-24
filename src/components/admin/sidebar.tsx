import { useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Radio,
  Gavel,
  CheckSquare,
  TriangleAlert,
  Truck,
  Building2,
  Users,
  ShieldCheck,
  FileCheck2,
  Wallet,
  BarChart3,
  ShieldAlert,
  SlidersHorizontal,
  Settings,
  ScrollText,
  Coins,
  ChevronLeft,
  ChevronDown,
  Sparkles,
  FileSpreadsheet,
  FolderTree,
  Scale,
  Globe,
  MessageSquare,
  KeyRound,
  Gavel as GavelIcon,
  Lock,
  Bell,
  Smartphone,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useRole } from "@/hooks/use-role";
import { roleCan, type Permission } from "@/lib/ops/roles";

type NavItem = {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
  children?: NavItem[];
};

type NavGroup = { title: string; permission: Permission; items: NavItem[] };

export const NAV_GROUPS: NavGroup[] = [
  {
    title: "Operations",
    permission: "view.operations",
    items: [
      { label: "Command Center", to: "/", icon: LayoutDashboard, exact: true },
      { label: "Live Control Room", to: "/control-room", icon: Radio },
      { label: "Events & Auctions", to: "/events", icon: Gavel },
      { label: "Approvals", to: "/approvals", icon: CheckSquare },
      { label: "Exceptions", to: "/exceptions", icon: TriangleAlert },
    ],
  },
  {
    title: "Fulfilment",
    permission: "view.fulfilment",
    items: [{ label: "Orders & Disputes", to: "/fulfilment", icon: Truck }],
  },
  {
    title: "Customers",
    permission: "view.customers",
    items: [{ label: "Customers", to: "/customers", icon: Building2 }],
  },
  {
    title: "Buyers & Sellers",
    permission: "view.vendors",
    items: [
      { label: "Buyer & Seller Master", to: "/vendors", icon: Users },
      { label: "Compliance & Ranking", to: "/compliance", icon: ShieldCheck },
      { label: "Business Verification", to: "/kyb", icon: FileCheck2 },
    ],
  },
  {
    title: "Finance",
    permission: "view.finance",
    items: [
      { label: "Finance Console", to: "/finance", icon: Wallet },
      { label: "Reports", to: "/reports", icon: BarChart3 },
    ],
  },
  {
    title: "Risk & Security",
    permission: "view.risk",
    items: [{ label: "Risk & Fraud", to: "/risk", icon: ShieldAlert }],
  },
  {
    title: "Configuration",
    permission: "view.config",
    items: [
      { label: "Platform Config", to: "/configuration", icon: SlidersHorizontal },
      { label: "Categories", to: "/categories", icon: FolderTree },
      { label: "Auction Templates", to: "/templates", icon: FileSpreadsheet },
      { label: "Terms & Conditions", to: "/terms-conditions", icon: Scale },
      {
        label: "Settings",
        to: "/settings",
        icon: Settings,
        children: [
          { label: "Platform & API", to: "/settings/platform", icon: Globe },
          { label: "OTP & Email", to: "/settings/otp", icon: MessageSquare },
          { label: "Integrations", to: "/settings/integrations", icon: KeyRound },
          { label: "Business Verification", to: "/settings/kyb", icon: ShieldCheck },
          { label: "Auctions & EMD", to: "/settings/auctions", icon: GavelIcon },
          { label: "Mobile Config", to: "/settings/mobile", icon: Smartphone },
          { label: "Security", to: "/settings/security", icon: Lock },
          { label: "Notifications", to: "/settings/notifications", icon: Bell },
        ],
      },
    ],
  },
  {
    title: "System",
    permission: "view.system",
    items: [
      { label: "Staff & RBAC", to: "/users", icon: Users },
      { label: "Audit Log", to: "/audit-log", icon: ScrollText },
      { label: "OTP Lookup", to: "/otp-lookup", icon: ShieldCheck },
      { label: "Access Tokens", to: "/tokens", icon: Coins },
    ],
  },
];

export const NAV: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

function SidebarThreeDIcon({ index }: { index: number }) {
  const column = index % 4;
  const row = Math.floor(index / 4);
  return (
    <span
      aria-hidden="true"
      className="h-5 w-5 shrink-0 bg-contain bg-no-repeat"
      style={{
        backgroundImage: "url('/assets/sidebar-3d-icons.png')",
        backgroundPosition: `${(column / 3) * 100}% ${(row / 4) * 100}%`,
        backgroundSize: "400% 500%",
      }}
    />
  );
}

function SidebarSystemThreeDIcon({ index }: { index: number }) {
  return (
    <span
      aria-hidden="true"
      className="h-5 w-5 shrink-0 bg-contain bg-no-repeat"
      style={{
        backgroundImage: "url('/assets/sidebar-system-3d-icons.png')",
        backgroundPosition: `${(index / 4) * 100}% 0%`,
        backgroundSize: "500% 100%",
      }}
    />
  );
}

export function AdminSidebar({
  collapsed,
  onToggle,
  variant = "desktop",
}: {
  collapsed: boolean;
  onToggle: () => void;
  variant?: "desktop" | "mobile";
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [role] = useRole();
  const [expandedMenus, setExpandedMenus] = useState<Record<string, boolean>>({});
  const isMobile = variant === "mobile";
  const showLabels = isMobile || !collapsed;
  const groups = NAV_GROUPS.filter((g) => roleCan(role, g.permission));

  const toggleMenu = (to: string) => {
    setExpandedMenus((prev) => ({ ...prev, [to]: !prev[to] }));
  };

  return (
    <aside
      className={cn(
        "gradient-navy text-sidebar-foreground border-r border-sidebar-border transition-[width] duration-200 relative flex flex-col overflow-hidden",
        isMobile
          ? "h-dvh w-full"
          : cn("sticky top-0 h-screen shrink-0", collapsed ? "w-16" : "w-64"),
      )}
      aria-label="Primary"
    >
      <div className="pointer-events-none absolute inset-y-0 right-0 w-px bg-gradient-to-b from-transparent via-sidebar-primary/40 to-transparent" />
      <div className="flex items-center justify-between h-16 px-4 border-b border-sidebar-border/60 relative shrink-0">
        {showLabels ? (
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 overflow-hidden rounded-md bg-white flex items-center justify-center shadow-lg shadow-black/30 ring-1 ring-white/20">
              <img
                src="/logo.svg"
                alt="Scrapify Auction"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="leading-tight">
              <div className="font-display text-lg italic tracking-tight text-white">Scrapify</div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-sidebar-primary">
                Operations Console
              </div>
            </div>
          </div>
        ) : (
          <div className="h-8 w-8 mx-auto overflow-hidden rounded-md bg-white flex items-center justify-center shadow-lg shadow-black/30 ring-1 ring-white/20">
            <img src="/logo.svg" alt="Scrapify Auction" className="h-full w-full object-contain" />
          </div>
        )}
        {!isMobile && (
          <button
            onClick={onToggle}
            className={cn(
              "p-1.5 rounded-md hover:bg-sidebar-accent text-sidebar-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-primary",
              collapsed &&
                "absolute -right-3 top-5 bg-sidebar border border-sidebar-border shadow-md",
            )}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls="admin-sidebar-nav"
          >
            <ChevronLeft
              className={cn("h-4 w-4 transition-transform", collapsed && "rotate-180")}
            />
          </button>
        )}
      </div>

      <nav
        id="admin-sidebar-nav"
        className="flex-1 min-h-0 overflow-y-auto p-2 space-y-3"
        aria-label="Admin navigation"
      >
        {groups.map((group) => (
          <div key={group.title} className="space-y-0.5">
            {showLabels && (
              <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-sidebar-foreground/40">
                {group.title}
              </p>
            )}
            {!showLabels && <div className="mx-3 my-2 h-px bg-sidebar-border/60" />}
            {group.items.map((item) => {
              const hasChildren = item.children && item.children.length > 0;
              const active = item.exact
                ? pathname === item.to
                : pathname === item.to || pathname.startsWith(item.to + "/");
              const isExpanded = hasChildren && (expandedMenus[item.to] ?? active);
              const Icon = item.icon;
              const navIndex = NAV.findIndex((navItem) => navItem.to === item.to);

              const iconElement =
                navIndex < 16 ? (
                  <SidebarThreeDIcon index={navIndex} />
                ) : navIndex < 21 ? (
                  <SidebarSystemThreeDIcon index={navIndex - 16} />
                ) : (
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0 transition-colors",
                      active
                        ? "text-sidebar-primary"
                        : "text-sidebar-foreground/60 group-hover:text-sidebar-primary",
                    )}
                    aria-hidden="true"
                  />
                );

              if (hasChildren) {
                return (
                  <div key={item.to}>
                    <button
                      type="button"
                      onClick={() => toggleMenu(item.to)}
                      className={cn(
                        "group relative flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-primary",
                        active
                          ? "bg-gradient-to-r from-sidebar-primary/20 via-sidebar-accent/60 to-transparent text-white shadow-inner"
                          : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-white",
                        !showLabels && "justify-center px-0",
                      )}
                      title={!showLabels ? item.label : undefined}
                      aria-label={item.label}
                      aria-expanded={isExpanded}
                    >
                      {active && (
                        <span className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-[3px] rounded-r-full gradient-gold shadow-[0_0_12px_rgba(201,163,77,0.6)]" />
                      )}
                      {iconElement}
                      {showLabels && (
                        <>
                          <span className="flex-1 truncate text-left">{item.label}</span>
                          <ChevronDown
                            className={cn(
                              "h-3.5 w-3.5 shrink-0 transition-transform duration-200 text-sidebar-foreground/40",
                              isExpanded && "rotate-180",
                            )}
                          />
                        </>
                      )}
                    </button>
                    {showLabels && isExpanded && (
                      <div className="ml-3 mt-0.5 space-y-0.5 border-l border-sidebar-border/40 pl-3">
                        {item.children!.map((child) => {
                          const childActive =
                            pathname === child.to || pathname.startsWith(child.to + "/");
                          const ChildIcon = child.icon;
                          return (
                            <Link
                              key={child.to}
                              to={child.to as string}
                              className={cn(
                                "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-primary",
                                childActive
                                  ? "bg-sidebar-accent/60 text-white"
                                  : "text-sidebar-foreground/60 hover:bg-sidebar-accent/30 hover:text-white",
                              )}
                              aria-label={child.label}
                              aria-current={childActive ? "page" : undefined}
                            >
                              <ChildIcon
                                className={cn(
                                  "h-3.5 w-3.5 shrink-0 transition-colors",
                                  childActive
                                    ? "text-sidebar-primary"
                                    : "text-sidebar-foreground/50 group-hover:text-sidebar-primary",
                                )}
                                aria-hidden="true"
                              />
                              <span className="truncate">{child.label}</span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <Link
                  key={item.to}
                  to={item.to as string}
                  className={cn(
                    "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-primary",
                    active
                      ? "bg-gradient-to-r from-sidebar-primary/20 via-sidebar-accent/60 to-transparent text-white shadow-inner"
                      : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-white",
                    !showLabels && "justify-center px-0",
                  )}
                  title={!showLabels ? item.label : undefined}
                  aria-label={item.label}
                  aria-current={active ? "page" : undefined}
                >
                  {active && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-[3px] rounded-r-full gradient-gold shadow-[0_0_12px_rgba(201,163,77,0.6)]" />
                  )}
                  {iconElement}
                  {showLabels && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {showLabels && (
        <div className="shrink-0 p-3 border-t border-sidebar-border/60">
          <div className="rounded-xl border border-sidebar-primary/20 bg-sidebar-accent/40 p-3 backdrop-blur">
            <div className="flex items-center gap-2">
              <div className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]" />
              <p className="text-xs font-medium text-white">Signed in as {role}</p>
            </div>
            <p className="mt-1 text-[10px] text-sidebar-foreground/60">
              Permissions applied to navigation
            </p>
          </div>
        </div>
      )}
    </aside>
  );
}
