import { motion } from "framer-motion";
import {
  Activity,
  KeyRound,
  Menu,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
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
import { useOptionalIncidentContext } from "@/context/IncidentContext";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: "/", label: "Command Center", symbol: "dashboard" },
  { to: "/incidents", label: "Incident Workspace", symbol: "crisis_alert" },
  { to: "/shipments", label: "Shipment Tracking", symbol: "local_shipping" },
  { to: "/inventory", label: "Inventory & Forecasting", symbol: "inventory_2" },
  { to: "/suppliers", label: "Supplier Intelligence", symbol: "factory" },
  { to: "/orders", label: "Customer Orders", symbol: "receipt_long" },
  { to: "/audit", label: "Audit & Sustainability", symbol: "fact_check" },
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
  "/orders": "Customer Orders",
  "/audit": "Audit and Sustainability",
  "/audit/analytics": "Summary & Analytics",
};

export function AppShell({ children }: AppShellProps) {
  const location = useLocation();
  const { notify } = useToast();
  const incidentCtx = useOptionalIncidentContext();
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
      incidentCtx?.resetIncidentState();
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
    <div className="flex h-full flex-col justify-between p-gutter-md">
      <div className="flex flex-col gap-gutter-lg">
        {/* Stitch Resilience Brand */}
        <div className="flex items-center gap-gutter-sm px-gutter-sm py-gutter-xs">
          <span className="material-symbols-outlined text-[24px] text-primary" aria-hidden="true">
            shield
          </span>
          <span className="font-headline text-headline-sm text-ink">Resilience</span>
        </div>

        {/* Primary 6-route Navigation */}
        <nav aria-label="Primary navigation" className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-ink-2 uppercase tracking-wider px-gutter-sm mb-gutter-xs">
            Navigate
          </span>
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              onClick={() => setMobileNavOpen(false)}
              className={({ isActive }) =>
                cn(
                  "relative flex items-center gap-gutter-sm rounded px-gutter-sm py-gutter-sm font-label text-label-md transition-colors duration-150",
                  isActive
                    ? "bg-primary-soft text-on-primary-soft border border-primary"
                    : "text-ink-2 border border-transparent hover:bg-surface-2 hover:text-ink",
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
                      className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-primary"
                    />
                  )}
                  <span
                    className={cn(
                      "material-symbols-outlined text-[20px] shrink-0",
                      isActive ? "text-primary" : "text-ink-2",
                    )}
                    aria-hidden="true"
                  >
                    {item.symbol}
                  </span>
                  <span className="truncate">{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      {/* Subtle Supply Chain Watermark Illustration */}
      <SidebarSupplyArtwork />

      {/* Stitch Ops Footer + Live Incident/Solver Status */}
      <div className="flex flex-col gap-3">
        <div className="rounded-md border border-line bg-surface-2 p-2.5 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="font-medium text-ink-2">Active Incidents</span>
            <span className="font-mono font-semibold text-primary tabular-nums">
              {activeIncidentsCount}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="font-medium text-ink-2">MILP Solver</span>
            <span
              className={cn(
                "font-mono text-[10px] font-semibold",
                solverUp ? "text-success" : "text-warning",
              )}
            >
              {solverUp ? "HiGHS READY" : "CHECKING"}
            </span>
          </div>
        </div>

        <div className="border-t border-line pt-gutter-md px-gutter-sm flex items-center justify-between gap-gutter-sm">
          <div className="flex flex-col">
            <span className="font-title text-title-md text-ink">Michael · Ops</span>
            <span className="font-body text-body-sm text-ink-2">Signed in</span>
          </div>
          <span
            className={cn("w-2 h-2 rounded-full", apiHealthy ? "bg-success" : "bg-warning")}
            aria-label={apiHealthy ? "System online" : "System checking"}
          />
        </div>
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
              <h1 className="font-headline text-headline-lg text-ink truncate">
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

              <Link
                to="/incidents/confirm"
                aria-label="Alerts"
                className="inline-flex items-center justify-center w-9 h-9 bg-surface-2 text-ink-2 rounded border border-line hover:text-ink transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  notifications
                </span>
              </Link>
              <Link
                to="/"
                aria-label="Quick Switch"
                className="inline-flex items-center justify-center w-9 h-9 bg-surface-2 text-ink-2 rounded border border-line hover:text-ink transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  swap_horiz
                </span>
              </Link>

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
