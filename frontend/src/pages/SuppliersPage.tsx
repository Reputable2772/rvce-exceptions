import { motion } from "framer-motion";
import { Factory, ShieldCheck, Timer, Zap } from "lucide-react";
import { useOverviewQuery } from "@/api/overview";
import { SupplierReliabilityChart } from "@/components/audit/SupplierReliabilityChart";
import { StatusPill } from "@/components/layout/StatusPill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatUsd } from "@/lib/formatters";

export function SuppliersPage() {
  const {
    data: overview,
    isLoading,
    error,
    refetch,
  } = useOverviewQuery();

  const suppliers = overview?.suppliers ?? [];
  const avgReliability =
    suppliers.length > 0
      ? Math.round(
          (suppliers.reduce((s, sup) => s + sup.reliability_score, 0) / suppliers.length) * 100,
        )
      : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className="flex flex-col gap-5"
    >
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[#B2ACAD]">Tracked Suppliers</CardTitle>
            <Factory className="h-4 w-4 text-[#28D5D1]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {isLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[#FAF7F7]">
                {suppliers.length}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[#B2ACAD]">
              Mean Reliability Score
            </CardTitle>
            <ShieldCheck className="h-4 w-4 text-[#61DF84]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {isLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[#61DF84]">
                {avgReliability !== null ? `${avgReliability}%` : "Unavailable"}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[#B2ACAD]">
              Historical Trend Data
            </CardTitle>
            <Timer className="h-4 w-4 text-[#FFC047]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            <StatusPill label="Insufficient Observations (trend_available: false)" tone="neutral" />
          </CardContent>
        </Card>
      </section>

      <SupplierReliabilityChart
        suppliers={overview?.suppliers}
        disruptions={overview?.active_disruptions}
        isLoading={isLoading}
        error={error}
        onRetry={() => void refetch()}
      />

      {suppliers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Supplier Directory &amp; Expedite Terms</CardTitle>
            <CardDescription>
              Contracted lead times, expedite surcharges, and active disruption exposure.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {suppliers.map((sup) => (
              <div
                key={sup.id}
                className="rounded-[6px] border border-[#2D2929] bg-[#232020] p-3.5 text-xs space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#FAF7F7] truncate">{sup.name}</span>
                  <span className="font-mono text-[11px] text-[#28D5D1]">{sup.code ?? sup.id}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#B2ACAD]">
                  <span>Reliability</span>
                  <span className="font-mono font-semibold text-[#61DF84]">
                    {Math.round(sup.reliability_score * 100)}%
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#B2ACAD]">
                  <span className="flex items-center gap-1">
                    <Zap className="h-3 w-3 text-[#FFC047]" aria-hidden="true" />
                    Expedite Lead / Surcharge
                  </span>
                  <span className="font-mono text-[#FAF7F7]">
                    {sup.expedite_lead_hours ?? "—"}h •{" "}
                    {sup.expedite_surcharge_usd !== undefined
                      ? formatUsd(sup.expedite_surcharge_usd)
                      : "—"}
                  </span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </motion.div>
  );
}
