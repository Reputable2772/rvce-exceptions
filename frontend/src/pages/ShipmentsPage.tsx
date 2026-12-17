import { motion } from "framer-motion";
import { lazy, Suspense, useState } from "react";
import { useOverviewQuery } from "@/api/overview";
import { MqttTelemetryTicker } from "@/components/command-center/MqttTelemetryTicker";
import { StatusPill } from "@/components/layout/StatusPill";
import { Skeleton } from "@/components/ui/skeleton";

const SupplyNetworkMap = lazy(() =>
  import("@/components/command-center/SupplyNetworkMap").then((m) => ({
    default: m.SupplyNetworkMap,
  })),
);

export function ShipmentsPage() {
  const { data: overview } = useOverviewQuery();
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#2D2929] bg-[#1B1919] px-5 py-3.5">
        <div>
          <p className="text-xs font-semibold text-[#FAF7F7]">
            Live Telemetry Map &amp; MQTT Shipment Stream
          </p>
          <p className="text-[11px] text-[#B2ACAD]">
            Geographic supplier-warehouse-customer topology paired with deduplicated MQTT event replay.
          </p>
        </div>
        <StatusPill label="SIMULATED TELEMETRY" tone="warning" />
      </div>

      <Suspense fallback={<Skeleton className="h-[360px] w-full" />}>
        <SupplyNetworkMap
          warehouses={overview?.warehouses}
          suppliers={overview?.suppliers}
          orders={overview?.customer_orders}
          selectedNodeId={selectedNodeId}
          onSelectNodeId={setSelectedNodeId}
        />
      </Suspense>

      <MqttTelemetryTicker />
    </motion.div>
  );
}
