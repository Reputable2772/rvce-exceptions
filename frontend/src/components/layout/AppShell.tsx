import { motion } from "framer-motion";
import {
  Activity,
  Boxes,
  Factory,
  FileCheck2,
  KeyRound,
  LayoutDashboard,
  Menu,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Sun,
  Truck,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  getSessionDemoToken,
  isEndpointUnavailableError,
  NormalizedApiError,
  setSessionDemoToken,
} from "@/api/client";
import { useHealthQuery } from "@/api/health";
import { useDemoResetMutation, useOverviewQuery } from "@/api/overview";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { SidebarSupplyArtwork } from "@/components/layout/SidebarSupplyArtwork";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: "/", label: "Command Center", icon: LayoutDashboard },
  { to: "/incidents", label: "Incident Workspace", icon: ShieldAlert },
  { to: "/shipments", label: "Shipment Tracking", icon: Truck },
  { to: "/inventory", label: "Inventory & Forecasting", icon: Boxes },
  { to: "/suppliers", label: "Supplier Intelligence", icon: Factory },
  { to: "/audit", label: "Audit & Sustainability", icon: FileCheck2 },
] as const;

const ROUTE_TITLES: Record<string, string> = {
  "/": "Command Center",
  "/incidents": "Incident Workspace",
  "/incidents/intake": "Disruption Intake",
  "/incidents/confirm": "Disruption Confirmation",
  "/incidents/planning": "Recovery Planning",
  "/incidents/approval": "Plan Approval",
  "/incidents/execution": "Execution Monitoring",
  "/incidents/verify": "Verification and Closure",
  "/shipments": "Shipment Tracking",
  "/inventory": "Inventory and Forecasting",
  "/suppliers": "Supplier Intelligence",
  "/suppliers/efficiency": "Distributor Efficiency",
  "/audit": "Audit and Sustainability",
  "/audit/analytics": "Summary & Analytics",
};

export function AppShell({ children }: AppShellProps) {
  const location = useLocation();
  const { notify } = useToast();
  const { theme, toggleTheme } = useTheme();
  const { data: health, isLoading, isError, isFetching, refetch } = useHealthQuery();
  const { data: overview } = useOverviewQuery();
  const demoResetMutation = useDemoResetMutation();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [tokenInput, setTokenInput] = useState(() => getSessionDemoToken());

  const solverUp = health?.components.milp_solver === "up";
  const apiHealthy = health?.status === "ok";
  const activeIncidentsCount =
    overview?.active_disruptions?.filter((d) => d.status !== "RESOLVED").length ?? 0;

  const pageTitle = ROUTE_TITLES[location.pathname] ?? "Command Center";

  const handleSaveToken = () => {
    setSessionDemoToken(tokenInput);
    setTokenModalOpen(false);
    notify({
      tone: "info",
      title: tokenInput.trim() ? "X-Demo-Token Saved" : "X-Demo-Token Cleared",
      description: tokenInput.trim()
        ? "Subsequent state-changing requests will include X-Demo-Token."
        : "Removed session token.",
    });
  };

  const handleDemoReset = async () => {
    try {
      await demoResetMutation.mutateAsync();
      setResetConfirmOpen(false);
      notify({
        tone: "success",
        title: "Demo Reset Complete",
        description: "Restored Dunder Mifflin seed fixtures across disruptions, inventory, and orders.",
      });
    } catch (err) {
      const isUnavailable = isEndpointUnavailableError(err);
      const message =
        err instanceof NormalizedApiError
          ? err.message
          : "Could not reset demo state.";
      notify({
        tone: isUnavailable ? "warning" : "error",
        title: isUnavailable ? "Reset Endpoint Unavailable" : "Demo Reset Failed",
        description: isUnavailable
          ? "POST /api/v1/demo/reset is not implemented on the connected backend."
          : message,
      });
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="flex flex-col gap-6">
        {/* Onyx Resilience Logo */}
        <div className="flex items-center gap-2.5 px-2 py-1">
          <Shield className="h-6 w-6 text-[var(--brand-primary)]" aria-hidden="true" />
          <div className="leading-tight">
            <span className="font-headline text-[15px] font-bold tracking-tight text-[var(--text-primary)]">
              Resilience
            </span>
            <p className="text-[10px] font-medium text-[var(--text-secondary)]">Dunder Mifflin</p>
          </div>
        </div>

        {/* Primary 6-route Navigation */}
        <nav aria-label="Primary navigation" className="flex flex-col gap-1">
          <span className="px-2 mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Navigate
          </span>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                onClick={() => setMobileNavOpen(false)}
                className={({ isActive }) =>
                  cn(
                    "relative flex items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-xs font-medium transition-colors duration-150",
                    isActive
                      ? "bg-[var(--brand-soft)] text-[var(--text-primary)] border border-[var(--brand-primary)]"
                      : "text-[var(--text-secondary)] border border-transparent hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="sidebar-active-indicator"
                        transition={{ type: "spring", stiffness: 380, damping: 30 }}
                        aria-hidden="true"
                        className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[var(--brand-primary)]"
                      />
                    )}
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        isActive ? "text-[var(--brand-primary)]" : "text-[var(--text-secondary)]",
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      {/* Subtle Supply Chain Watermark Illustration */}
      <SidebarSupplyArtwork />

      {/* Bottom System Status Card */}
      <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-[var(--text-secondary)]">Active Incidents</span>
          <span className="font-mono font-semibold text-[var(--brand-primary)] tabular-nums">
            {activeIncidentsCount}
          </span>
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px]">
          <span className="font-medium text-[var(--text-secondary)]">MILP Solver</span>
          <span
            className={cn(
              "font-mono text-[10px] font-semibold",
              solverUp ? "text-[var(--status-success)]" : "text-[var(--status-warning)]",
            )}
          >
            {solverUp ? "HiGHS READY" : "CHECKING"}
          </span>
        </div>
        <p className="mt-2.5 border-t border-[var(--border-subtle)] pt-2 text-[10px] text-[var(--text-muted)]">
          Onyx Design System • {theme === "dark" ? "Dark" : "Light"}
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-card)] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 backdrop-blur-[2px]"
            style={{ backgroundColor: "var(--overlay-backdrop)" }}
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-2xl">
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileNavOpen(false)}
              className="absolute right-3 top-3 rounded-[6px] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Right Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Onyx Top Header */}
        <header className="sticky top-0 z-40 h-16 border-b border-[var(--border-subtle)] bg-[var(--bg-card)]/95 backdrop-blur-sm">
          <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="lg:hidden h-8 w-8"
                aria-label="Open navigation menu"
                onClick={() => setMobileNavOpen(true)}
              >
                <Menu className="h-4 w-4" />
              </Button>
              <h1 className="font-headline text-lg sm:text-xl font-bold tracking-tight text-[var(--text-primary)] truncate">
                {pageTitle}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isLoading ? (
                <Skeleton className="h-6 w-32 rounded-full" />
              ) : (
                <>
                  <StatusPill
                    label={apiHealthy ? "API Online" : isError ? "API Offline" : "API Degraded"}
                    tone={apiHealthy ? "success" : "critical"}
                    tooltip="Live status from GET /api/v1/health"
                  />
                  <StatusPill
                    label={solverUp ? "MILP Solver Ready" : "MILP Down"}
                    tone={solverUp ? "secondary" : "warning"}
                    showDot={false}
                    className="hidden sm:inline-flex"
                    tooltip="HiGHS MILP solver readiness"
                  />
                  {health?.demo_mode && (
                    <StatusPill
                      label="Demo Mode"
                      tone="warning"
                      showDot={false}
                      className="hidden md:inline-flex"
                      tooltip="Deterministic extraction fallback active"
                    />
                  )}
                </>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCommandOpen(true)}
                aria-label="Open quick command palette"
                className="hidden sm:inline-flex gap-1.5 h-8 px-2.5 text-[11px]"
              >
                <Search className="h-3 w-3 text-[var(--text-secondary)]" aria-hidden="true" />
                <span className="text-[var(--text-secondary)]">Jump</span>
                <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)] border border-[var(--border-subtle)]">
                  Ctrl+K
                </kbd>
              </Button>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={theme === "dark" ? "Switch to Onyx Light mode" : "Switch to Onyx Dark mode"}
                    onClick={toggleTheme}
                  >
                    {theme === "dark" ? (
                      <Sun className="h-3.5 w-3.5 text-[var(--status-warning)]" aria-hidden="true" />
                    ) : (
                      <Moon className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {theme === "dark" ? "Switch to Onyx Light" : "Switch to Onyx Dark"}
                </TooltipContent>
              </Tooltip>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setResetConfirmOpen(true)}
                className="h-8 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Reset Demo</span>
              </Button>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    className="h-8 w-8"
                    aria-label="Configure X-Demo-Token"
                    onClick={() => setTokenModalOpen(true)}
                  >
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Configure optional X-Demo-Token header</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    className="h-8 w-8"
                    aria-label="Refresh system health"
                    onClick={() => void refetch()}
                    isLoading={isFetching}
                  >
                    {!isFetching && <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Refresh health &amp; overview</TooltipContent>
              </Tooltip>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">{children}</main>

        {/* Footer */}
        <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-card)] py-3">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 text-[11px] text-[var(--text-secondary)] sm:px-6">
            <span className="flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
              Dunder Mifflin Resilience Supply Recovery Platform
            </span>
            <span>Neuro-Symbolic Architecture: Gemini Extraction + HiGHS MILP Optimization</span>
          </div>
        </footer>
      </div>

      {/* Command Palette (Ctrl+K / Cmd+K) */}
      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        onOpenResetConfirm={() => setResetConfirmOpen(true)}
      />

      {/* X-Demo-Token Configuration Dialog */}
      <Dialog open={tokenModalOpen} onOpenChange={setTokenModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Session Authorization Header
            </DialogTitle>
            <DialogDescription>
              Optional <code className="font-mono text-[var(--text-primary)]">X-Demo-Token</code> stored in{" "}
              <code className="font-mono text-[var(--text-primary)]">sessionStorage</code> for mutating requests.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Enter X-Demo-Token (leave blank to clear)"
              aria-label="X-Demo-Token value"
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setTokenModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" onClick={handleSaveToken}>
                Save Token
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reset Demo Confirmation Dialog */}
      <Dialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Demo Scenario Reset</DialogTitle>
            <DialogDescription>
              This calls <code className="font-mono text-[var(--text-primary)]">POST /api/v1/demo/reset</code> to
              restore the seeded Dunder Mifflin scenario (3 warehouses, 5 suppliers, PO-2026-104, and
              customer orders ORD-8801..8804).
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setResetConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="critical"
              size="sm"
              onClick={() => void handleDemoReset()}
              isLoading={demoResetMutation.isPending}
            >
              Confirm Reset
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
