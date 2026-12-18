import { motion } from "framer-motion";
import { AlertTriangle, Boxes, CheckCircle2, Download, PackageCheck } from "lucide-react";
import { lazy, Suspense } from "react";
import { useOverviewQuery } from "@/api/overview";
import { useShortagePredictionsQuery } from "@/api/planning";
import { InventoryImpactTable } from "@/components/command-center/InventoryImpactTable";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatQuantity } from "@/lib/formatters";

const PlanningIntelligencePanel = lazy(() =>
  import("@/components/command-center/PlanningIntelligencePanel").then((m) => ({
    default: m.PlanningIntelligencePanel,
  })),
);

export function InventoryPage() {
  const {
    data: overview,
    isLoading: overviewLoading,
    error: overviewError,
    refetch: refetchOverview,
  } = useOverviewQuery();
  const { data: shortages } = useShortagePredictionsQuery(14);

  const warehouses = overview?.warehouses ?? [];
  const totalPhysical = warehouses.reduce((s, w) => s + (w.physical ?? 0), 0);
  const totalReserved = warehouses.reduce((s, w) => s + (w.reserved ?? 0), 0);
  const totalAtp = warehouses.reduce((s, w) => s + (w.available_to_promise ?? 0), 0);
  const totalShortfall =
    shortages?.predictions?.reduce((s, item) => s + (item.projected_shortage_units ?? 0), 0) ?? null;

  const handleExportCsv = () => {
    const header = [
      "warehouse_code",
      "warehouse_name",
      "sku",
      "physical",
      "reserved",
      "safety_buffer_qty",
      "available_to_promise",
      "stock_source",
      "is_stale",
      "last_verified_at",
    ].join(",");
    const rows = warehouses.map((w) =>
      [
        w.warehouse_code,
        `"${(w.warehouse_name ?? "").replace(/"/g, '""')}"`,
        w.sku ?? "",
        w.physical,
        w.reserved,
        w.safety_buffer_qty,
        w.available_to_promise,
        w.stock_source,
        w.is_stale,
        w.last_verified_at,
      ].join(","),
    );
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `resilience-inventory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] px-5 py-3.5">
        <div>
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            Inventory &amp; Proactive Demand Forecasting
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Verified ATP positions, freshness audits, shortage risk horizons, and advisory restocking.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleExportCsv}
          disabled={warehouses.length === 0}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export CSV
        </Button>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Physical Stock</CardTitle>
            <Boxes className="h-4 w-4 text-[var(--brand-tertiary)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                {formatQuantity(totalPhysical, "boxes")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Reserved Stock</CardTitle>
            <PackageCheck className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                {formatQuantity(totalReserved, "boxes")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Available to Promise</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--status-success)]">
                {formatQuantity(totalAtp, "boxes")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Demand Shortfall</CardTitle>
            <AlertTriangle className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            <p className="font-headline text-2xl font-bold tabular-nums text-[var(--brand-primary)]">
              {totalShortfall !== null ? formatQuantity(totalShortfall, "boxes") : "Unavailable"}
            </p>
          </CardContent>
        </Card>
      </section>

      <InventoryImpactTable
        items={overview?.warehouses}
        isLoading={overviewLoading}
        error={overviewError}
        onRetry={() => void refetchOverview()}
      />

      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <PlanningIntelligencePanel />
      </Suspense>
    </motion.div>
  );
}
