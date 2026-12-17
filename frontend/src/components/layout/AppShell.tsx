import { motion } from "framer-motion";
import {
  Activity,
  FileBarChart2,
  KeyRound,
  Menu,
  Network,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import {
  getSessionDemoToken,
  isEndpointUnavailableError,
  NormalizedApiError,
  setSessionDemoToken,
} from "@/api/client";
import { useHealthQuery } from "@/api/health";
import { useDemoResetMutation, useOverviewQuery } from "@/api/overview";
import { CommandPalette } from "@/components/layout/CommandPalette";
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
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: ReactNode;
}

const NAV_ITEMS = [
  {
    to: "/",
    label: "Command Center",
    icon: Network,
  },
  {
    to: "/audit",
    label: "Audit & Analytics",
    icon: FileBarChart2,
  },
] as const;

function SidebarBuildingArtwork() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 96"
      className="w-full h-20 text-[#1769AA]/18"
      preserveAspectRatio="none"
    >
      <rect x="10" y="34" width="38" height="62" rx="2" fill="currentColor" />
      <rect x="54" y="18" width="52" height="78" rx="2" fill="currentColor" />
      <rect x="112" y="28" width="44" height="68" rx="2" fill="currentColor" />
      <rect x="162" y="42" width="46" height="54" rx="2" fill="currentColor" />
      <g fill="#FFFFFF" fillOpacity="0.65">
        <rect x="62" y="26" width="8" height="6" />
        <rect x="76" y="26" width="8" height="6" />
        <rect x="90" y="26" width="8" height="6" />
        <rect x="62" y="38" width="8" height="6" />
        <rect x="76" y="38" width="8" height="6" />
        <rect x="90" y="38" width="8" height="6" />
        <rect x="62" y="50" width="8" height="6" />
        <rect x="76" y="50" width="8" height="6" />
        <rect x="90" y="50" width="8" height="6" />
        <rect x="120" y="36" width="8" height="6" />
        <rect x="134" y="36" width="8" height="6" />
        <rect x="120" y="48" width="8" height="6" />
        <rect x="134" y="48" width="8" height="6" />
      </g>
    </svg>
  );
}

export function AppShell({ children }: AppShellProps) {
  const { notify } = useToast();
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
        title: "Demo State Reset",
        description: "Seeded Dunder Mifflin operational data has been restored.",
      });
    } catch (err) {
      setResetConfirmOpen(false);
      const msg = isEndpointUnavailableError(err)
        ? "POST /api/v1/demo/reset is not yet implemented on the backend."
        : err instanceof NormalizedApiError
          ? `${err.code}: ${err.message}`
          : "Failed to reset demo state.";
      notify({
        tone: isEndpointUnavailableError(err) ? "warning" : "error",
        title: "Demo Reset Unavailable",
        description: msg,
      });
    }
  };

  const sidebarContent = (
    <>
      <div className="flex flex-col gap-5 p-4">
        {/* Dunder Mifflin Logo */}
        <div className="flex items-center gap-2.5 px-1">
          <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg bg-[#0877D1] text-white shadow-xs">
            <span className="text-[10px] font-extrabold leading-none tracking-tight">DM</span>
            <span className="text-[7px] font-semibold tracking-wider opacity-85">TOWER</span>
          </div>
          <div className="leading-tight">
            <p className="text-xs font-extrabold tracking-wide text-[#102747] uppercase">
              Dunder Mifflin
            </p>
            <p className="text-[10px] font-medium text-[#5F7390]">Control Tower</p>
          </div>
        </div>

        {/* Single Navigation Menu */}
        <nav aria-label="Primary navigation" className="flex flex-col gap-1.5">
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
                    "relative flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs font-semibold transition-all duration-150",
                    isActive
                      ? "bg-[#E4F1FF] text-[#0877D1]"
                      : "text-[#5F7390] hover:bg-[#F8FBFF] hover:text-[#102747]",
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
                        className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r bg-[#0877D1]"
                      />
                    )}
                    <Icon
                      className={cn("h-4 w-4 shrink-0", isActive ? "text-[#0877D1]" : "text-[#8798AD]")}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      {/* Building Artwork + Brand Footer */}
      <div className="mt-auto">
        <SidebarBuildingArtwork />
        <div className="bg-gradient-to-br from-[#0877D1] to-[#12558C] p-4 text-white">
          <p className="text-xs font-extrabold tracking-wider uppercase">Dunder Mifflin</p>
          <p className="mt-0.5 text-[11px] font-medium text-white/90">
            Supply Chain Control Tower
          </p>
          <p className="mt-2.5 text-[10px] font-medium text-white/80">
            Plan. Recover. Thrive.
          </p>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-[#F3F7FC] text-[#102747] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-56 lg:shrink-0 lg:flex-col border-r border-[#DCE6F2] bg-white">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#172338]/35 backdrop-blur-[2px]"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-[#DCE4EE] bg-white shadow-2xl">
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileNavOpen(false)}
              className="absolute right-3 top-3 rounded-lg p-1 text-[#52627A] hover:bg-[#F4F7FB]"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Right Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top White Status Bar (No Duplicate Nav Links) */}
        <header className="sticky top-0 z-40 border-b border-[#DCE4EE] bg-white/95 backdrop-blur-sm shadow-[0_1px_3px_rgba(23,35,56,0.03)]">
          <div className="mx-auto flex min-h-14 max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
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
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-xs font-bold tracking-wide text-[#102747]">
                  Supply Chain Control Tower
                </span>
                <span
                  className={cn(
                    "hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                    activeIncidentsCount > 0
                      ? "border-[#F05265]/35 bg-[#F05265]/10 text-[#F05265]"
                      : "border-[#0FA879]/35 bg-[#0FA879]/10 text-[#0FA879]",
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      activeIncidentsCount > 0 ? "bg-[#F05265]" : "bg-[#0FA879]",
                    )}
                    aria-hidden="true"
                  />
                  {activeIncidentsCount > 0
                    ? `${activeIncidentsCount} Active Disruption${activeIncidentsCount === 1 ? "" : "s"}`
                    : "Nominal Operations"}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Open command palette"
                onClick={() => setCommandOpen(true)}
                className="h-8 gap-1.5 px-2.5 text-[11px] text-[#5F7390]"
              >
                <Search className="h-3 w-3 text-[#0877D1]" aria-hidden="true" />
                <span className="hidden md:inline">Search</span>
                <kbd className="hidden sm:inline rounded border border-[#DCE6F2] bg-[#F8FBFF] px-1 py-0.5 font-mono text-[9px] text-[#5F7390]">
                  Ctrl+K
                </kbd>
              </Button>
              {isLoading ? (
                <div className="flex items-center gap-2">
                  <Skeleton className="h-6 w-24" />
                  <Skeleton className="h-6 w-20 hidden lg:block" />
                </div>
              ) : isError ? (
                <StatusPill
                  label="API Offline"
                  tone="critical"
                  tooltip="GET /api/v1/health failed. Start the Fastify backend on port 8000."
                />
              ) : (
                <>
                  <StatusPill
                    label={apiHealthy ? "API Online" : "API Degraded"}
                    tone={apiHealthy ? "success" : "warning"}
                    tooltip={`GET /api/v1/health status: ${health?.status ?? "unknown"}`}
                  />
                  <StatusPill
                    label={solverUp ? "MILP Solver Ready" : "MILP Down"}
                    tone={solverUp ? "primary" : "critical"}
                    className="hidden sm:inline-flex"
                    tooltip="Live HiGHS MILP WebAssembly smoke check executed by /api/v1/health."
                  />
                  {health?.demo_mode && (
                    <StatusPill
                      label="Demo Mode"
                      tone="warning"
                      showDot={false}
                      className="hidden md:inline-flex"
                      tooltip="DEMO_MODE=true: deterministic fallback enabled when LLM key is absent."
                    />
                  )}
                </>
              )}

              {health && !health.demo_mode && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTokenModalOpen(true)}
                  className="h-8 px-2.5 text-[11px]"
                >
                  <KeyRound className="h-3 w-3 text-[#E9A23B]" aria-hidden="true" />
                  <span className="hidden sm:inline">API Token</span>
                </Button>
              )}

              {health?.demo_mode && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setResetConfirmOpen(true)}
                      isLoading={demoResetMutation.isPending}
                      className="h-8 px-2.5 text-[11px]"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span className="hidden sm:inline">Reset Demo</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Resets seeded Dunder Mifflin state via POST /api/v1/demo/reset
                  </TooltipContent>
                </Tooltip>
              )}

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Refresh backend health status"
                    onClick={() => void refetch()}
                    disabled={isFetching}
                    className="h-8 w-8"
                  >
                    <RefreshCw
                      className={cn("h-3.5 w-3.5", isFetching && "animate-spin text-[#1769AA]")}
                      aria-hidden="true"
                    />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Re-check GET /api/v1/health</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="API token settings"
                    onClick={() => setTokenModalOpen(true)}
                    className="h-8 w-8"
                  >
                    <Settings className="h-3.5 w-3.5 text-[#52627A]" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Configure X-Demo-Token</TooltipContent>
              </Tooltip>
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-6">{children}</main>

        {/* Footer */}
        <footer className="border-t border-[#DCE4EE] bg-white">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[11px] text-[#52627A] sm:px-6">
            <div className="flex items-center gap-2">
              <Activity className="h-3.5 w-3.5 text-[#1769AA]" aria-hidden="true" />
              <span>Dunder Mifflin Supply Chain Control Tower • Live /api/v1 Integration</span>
            </div>
            <span>
              LLM Provider:{" "}
              <span className="font-mono font-medium text-[#172338]">
                {health?.components.llm_provider ?? "Not connected"}
              </span>
            </span>
          </div>
        </footer>
      </div>

      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        demoMode={health?.demo_mode}
        onRefresh={() => void refetch()}
        onOpenTokenModal={() => setTokenModalOpen(true)}
        onOpenResetModal={() => setResetConfirmOpen(true)}
      />

      {/* Reset Demo Confirmation Dialog */}
      <Dialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Demo State Reset</DialogTitle>
            <DialogDescription>
              This calls POST /api/v1/demo/reset to restore the seeded Dunder Mifflin scenario and clear active disruptions, plans, and audit logs.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setResetConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={demoResetMutation.isPending}
              onClick={() => void handleDemoReset()}
            >
              Confirm Reset
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* X-Demo-Token Dialog */}
      <Dialog open={tokenModalOpen} onOpenChange={setTokenModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Configure X-Demo-Token</DialogTitle>
            <DialogDescription>
              Used when backend runs with DEMO_MODE=false to authorize state-changing requests.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <Input
              aria-label="X-Demo-Token"
              type="password"
              placeholder="Enter DEMO_API_TOKEN..."
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setTokenModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" onClick={handleSaveToken}>
                Save Token
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
