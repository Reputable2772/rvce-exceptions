import { motion } from "framer-motion";
import { Activity, FileBarChart2, KeyRound, Network, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import { useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { getSessionDemoToken, isEndpointUnavailableError, NormalizedApiError, setSessionDemoToken } from "@/api/client";
import { useHealthQuery } from "@/api/health";
import { useDemoResetMutation } from "@/api/overview";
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
    label: "Recovery Command Center",
    shortLabel: "Command Center",
    icon: Network,
  },
  {
    to: "/audit",
    label: "Audit, Reliability & Baseline",
    shortLabel: "Audit & Baseline",
    icon: FileBarChart2,
  },
] as const;

export function AppShell({ children }: AppShellProps) {
  const { notify } = useToast();
  const { data: health, isLoading, isError, isFetching, refetch } = useHealthQuery();
  const demoResetMutation = useDemoResetMutation();

  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [tokenInput, setTokenInput] = useState(() => getSessionDemoToken());

  const solverUp = health?.components.milp_solver === "up";
  const apiHealthy = health?.status === "ok";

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

  return (
    <div className="min-h-screen bg-[#F4F7FB] text-[#172338] flex flex-col">
      <header className="sticky top-0 z-40 border-b border-[#DCE4EE] bg-white/95 backdrop-blur-sm shadow-[0_1px_3px_rgba(23,35,56,0.04)]">
        <div className="mx-auto flex min-h-15 max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
          {/* Brand + Primary Navigation */}
          <div className="flex items-center gap-6 min-w-0">
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#1769AA]/20 bg-[#E5F2FC] text-[#1769AA]">
                <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div className="hidden sm:flex flex-col leading-tight">
                <span className="text-xs font-bold tracking-wide text-[#172338] uppercase">
                  Dunder Mifflin
                </span>
                <span className="text-[11px] font-medium text-[#52627A]">
                  Supply Chain Control Tower
                </span>
              </div>
            </div>

            <nav aria-label="Primary navigation" className="flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/"}
                    className={({ isActive }) =>
                      cn(
                        "relative flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-150",
                        isActive
                          ? "text-[#1769AA] bg-[#E5F2FC]"
                          : "text-[#52627A] hover:text-[#172338] hover:bg-[#F4F7FB]",
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={cn(
                            "h-3.5 w-3.5",
                            isActive ? "text-[#1769AA]" : "text-[#8290A3]",
                          )}
                          aria-hidden="true"
                        />
                        <span className="hidden md:inline">{item.label}</span>
                        <span className="md:hidden">{item.shortLabel}</span>
                        {isActive && (
                          <motion.span
                            layoutId="nav-active-indicator"
                            className="absolute inset-x-2 -bottom-[9px] h-[2px] rounded-full bg-[#1769AA]"
                            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                          />
                        )}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>
          </div>

          {/* Live System Health & Controls */}
          <div className="flex items-center gap-2 shrink-0">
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
                <StatusPill
                  label={health?.demo_mode ? "Demo Mode" : "Auth Required"}
                  tone={health?.demo_mode ? "primary" : "warning"}
                  className="hidden lg:inline-flex"
                  tooltip={
                    health?.demo_mode
                      ? "DEMO_MODE=true: Zero-login operational mode active."
                      : "DEMO_MODE=false: X-Demo-Token header required for state-changing routes."
                  }
                />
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
                <TooltipContent>Resets seeded Dunder Mifflin state via POST /api/v1/demo/reset</TooltipContent>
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
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", isFetching && "animate-spin text-[#1769AA]")}
                    aria-hidden="true"
                  />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Re-check GET /api/v1/health</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 sm:px-6">{children}</main>

      {/* Clean Enterprise Footer */}
      <footer className="border-t border-[#DCE4EE] bg-white">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 py-3 text-[11px] text-[#52627A] sm:px-6">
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

      {/* X-Demo-Token Dialog for DEMO_MODE=false */}
      <Dialog open={tokenModalOpen} onOpenChange={setTokenModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Configure X-Demo-Token</DialogTitle>
            <DialogDescription>
              Backend is running with DEMO_MODE=false. Provide the DEMO_API_TOKEN to authorize state-changing requests.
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
