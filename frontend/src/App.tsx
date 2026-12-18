import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { Skeleton } from "@/components/ui/skeleton";
import { ToastProvider } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { IncidentProvider } from "@/context/IncidentContext";

const CommandCenterPage = lazy(() =>
  import("@/pages/CommandCenterPage").then((m) => ({ default: m.CommandCenterPage })),
);
const IncidentWorkspacePage = lazy(() =>
  import("@/pages/IncidentWorkspacePage").then((m) => ({ default: m.IncidentWorkspacePage })),
);
const DisruptionIntakePage = lazy(() =>
  import("@/pages/DisruptionIntakePage").then((m) => ({ default: m.DisruptionIntakePage })),
);
const DisruptionConfirmationPage = lazy(() =>
  import("@/pages/DisruptionConfirmationPage").then((m) => ({
    default: m.DisruptionConfirmationPage,
  })),
);
const RecoveryPlanningPage = lazy(() =>
  import("@/pages/RecoveryPlanningPage").then((m) => ({ default: m.RecoveryPlanningPage })),
);
const PlanApprovalPage = lazy(() =>
  import("@/pages/PlanApprovalPage").then((m) => ({ default: m.PlanApprovalPage })),
);
const ExecutionMonitoringPage = lazy(() =>
  import("@/pages/ExecutionMonitoringPage").then((m) => ({ default: m.ExecutionMonitoringPage })),
);
const VerificationClosurePage = lazy(() =>
  import("@/pages/VerificationClosurePage").then((m) => ({ default: m.VerificationClosurePage })),
);
const ShipmentsPage = lazy(() =>
  import("@/pages/ShipmentsPage").then((m) => ({ default: m.ShipmentsPage })),
);
const InventoryPage = lazy(() =>
  import("@/pages/InventoryPage").then((m) => ({ default: m.InventoryPage })),
);
const SuppliersPage = lazy(() =>
  import("@/pages/SuppliersPage").then((m) => ({ default: m.SuppliersPage })),
);
const OrdersPage = lazy(() =>
  import("@/pages/OrdersPage").then((m) => ({ default: m.OrdersPage })),
);
const AuditPage = lazy(() =>
  import("@/pages/AuditPage").then((m) => ({ default: m.AuditPage })),
);

function RouteFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-24 w-full" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
      <Skeleton className="h-96 w-full" />
    </div>
  );
}

function AnimatedRoutes() {
  const location = useLocation();
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes location={location} key={location.pathname}>
        <Route path="/" element={<CommandCenterPage />} />
        <Route path="/incidents" element={<IncidentWorkspacePage />} />
        <Route path="/incidents/intake" element={<DisruptionIntakePage />} />
        <Route path="/incidents/confirm" element={<DisruptionConfirmationPage />} />
        <Route path="/incidents/planning" element={<RecoveryPlanningPage />} />
        <Route path="/incidents/approval" element={<PlanApprovalPage />} />
        <Route path="/incidents/execution" element={<ExecutionMonitoringPage />} />
        <Route path="/incidents/verify" element={<VerificationClosurePage />} />
        <Route path="/shipments" element={<ShipmentsPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/suppliers" element={<SuppliersPage />} />
        <Route path="/suppliers/efficiency" element={<SuppliersPage defaultTab="efficiency" />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/audit" element={<AuditPage />} />
        <Route path="/audit/analytics" element={<AuditPage defaultTab="analytics" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("AppErrorBoundary caught:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-[8px] border border-[var(--status-danger)]/50 bg-[var(--bg-card)] p-6 space-y-3">
            <h2 className="font-headline text-lg font-bold text-[var(--status-danger)]">
              Runtime Render Error
            </h2>
            <p className="font-mono text-xs text-[var(--text-primary)] break-words">
              {this.state.error.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-[6px] bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)]"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={200}>
          <ToastProvider>
            <IncidentProvider>
              <BrowserRouter>
                <AppShell>
                  <AnimatedRoutes />
                </AppShell>
              </BrowserRouter>
            </IncidentProvider>
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}

export default App;
