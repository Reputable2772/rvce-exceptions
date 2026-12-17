import { motion } from "framer-motion";
import { AlertTriangle, Boxes, CheckCircle2, PackageCheck } from "lucide-react";
import { lazy, Suspense } from "react";
import { useOverviewQuery } from "@/api/overview";
import { useShortagePredictionsQuery } from "@/api/planning";
import { InventoryImpactTable } from "@/components/command-center/InventoryImpactTable";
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

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className="flex flex-col gap-5"
    >
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[#B2ACAD]">Physical Stock</CardTitle>
            <Boxes className="h-4 w-4 text-[#28D5D1]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[#FAF7F7]">
                {formatQuantity(totalPhysical, "boxes")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[#B2ACAD]">Reserved Stock</CardTitle>
            <PackageCheck className="h-4 w-4 text-[#FFC047]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[#FAF7F7]">
                {formatQuantity(totalReserved, "boxes")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[#B2ACAD]">Available to Promise</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-[#61DF84]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[#61DF84]">
                {formatQuantity(totalAtp, "boxes")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[#B2ACAD]">Demand Shortfall</CardTitle>
            <AlertTriangle className="h-4 w-4 text-[#FF4571]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            <p className="font-headline text-2xl font-bold tabular-nums text-[#FF4571]">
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
