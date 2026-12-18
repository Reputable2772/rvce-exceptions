import { AlertTriangle, CheckCircle2, HelpCircle, ShieldAlert, ShoppingCart, Sparkles } from "lucide-react";
import type { AffectedOrder } from "@/api/types";
import { StatusPill } from "@/components/layout/StatusPill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatQuantity } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface CustomerImpactSpotlightProps {
  orders: AffectedOrder[];
  newlyAtRiskOrderIds?: string[];
  isSimulated?: boolean;
  isLoading?: boolean;
  selectedOrderId?: string | null;
  onSelectOrderId?: (orderId: string) => void;
}

type OrderCategory = "NEWLY_AT_RISK" | "AT_RISK" | "PROTECTED" | "UNAFFECTED" | "UNKNOWN";

function classifyOrder(order: AffectedOrder, newlyAtRiskSet: Set<string>): OrderCategory {
  if (newlyAtRiskSet.has(order.order_number) || (order.id ? newlyAtRiskSet.has(order.id) : false)) {
    return "NEWLY_AT_RISK";
  }
  const raw = (order.risk_status ?? order.status ?? "").toUpperCase();
  if (raw === "NEWLY_AT_RISK") return "NEWLY_AT_RISK";
  if (raw === "AT_RISK" || raw === "SHORTAGE" || raw === "DISRUPTED") return "AT_RISK";
  if (raw === "PROTECTED" || raw === "SAFE") return "PROTECTED";
  if (raw === "ON_TRACK" || raw === "UNAFFECTED" || raw === "NORMAL") return "UNAFFECTED";
  return "UNKNOWN";
}

function getCategoryMeta(category: OrderCategory) {
  switch (category) {
    case "NEWLY_AT_RISK":
      return {
        label: "Newly At Risk",
        border: "border-[#FC1D95] bg-[#FC1D95]/5 shadow-[0_0_0_1px_rgba(252,29,149,0.2)]",
        tone: "critical" as const,
        icon: Sparkles,
        iconColor: "text-[#FC1D95]",
      };
    case "AT_RISK":
      return {
        label: "At Risk",
        border: "border-[#FF676F]/45 bg-[#FF676F]/5",
        tone: "critical" as const,
        icon: ShieldAlert,
        iconColor: "text-[#FF676F]",
      };
    case "PROTECTED":
      return {
        label: "Protected",
        border: "border-[#61DF84]/40 bg-[#61DF84]/5",
        tone: "success" as const,
        icon: CheckCircle2,
        iconColor: "text-[#61DF84]",
      };
    case "UNAFFECTED":
      return {
        label: "Unaffected",
        border: "border-[#2D2929] bg-[#232020]",
        tone: "primary" as const,
        icon: CheckCircle2,
        iconColor: "text-[#00A3FE]",
      };
    default:
      return {
        label: "Unknown",
        border: "border-[#2D2929] bg-[#232020]",
        tone: "neutral" as const,
        icon: HelpCircle,
        iconColor: "text-[#8A8384]",
      };
  }
}

export function CustomerImpactSpotlight({
  orders,
  newlyAtRiskOrderIds = [],
  isSimulated = false,
  isLoading = false,
  selectedOrderId,
  onSelectOrderId,
}: CustomerImpactSpotlightProps) {
  const newlySet = new Set(newlyAtRiskOrderIds);

  const counts = orders.reduce(
    (acc, o) => {
      const cat = classifyOrder(o, newlySet);
      acc[cat] += 1;
      return acc;
    },
    { NEWLY_AT_RISK: 0, AT_RISK: 0, PROTECTED: 0, UNAFFECTED: 0, UNKNOWN: 0 },
  );

  return (
    <Card>
      <CardHeader className="flex-col gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#461921] text-[#00A3FE]">
              <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle>Customer Impact Spotlight</CardTitle>
            {isSimulated && (
              <StatusPill label="SIMULATED IMPACT" tone="warning" showDot={false} />
            )}
            {counts.NEWLY_AT_RISK > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#FC1D95]/40 bg-[#FC1D95]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#FC1D95]">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {counts.NEWLY_AT_RISK} Newly At Risk
              </span>
            )}
          </div>
          <CardDescription>
            Live customer order exposure, delivery deadlines, and What-If sensitivity impact. Click an order to inspect it in the graph.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <StatusPill label={`${counts.PROTECTED} Protected`} tone="success" showDot={false} />
          <StatusPill label={`${counts.AT_RISK} At Risk`} tone="critical" showDot={false} />
          <StatusPill label={`${counts.UNAFFECTED} Unaffected`} tone="primary" showDot={false} />
        </div>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : orders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#2D2929] bg-[#232020] px-6 py-8 text-center text-xs text-[#B2ACAD]">
            No customer order records available yet. Connect to the backend or ingest a disruption to inspect customer exposure.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            {orders.map((order) => {
              const category = classifyOrder(order, newlySet);
              const meta = getCategoryMeta(category);
              const Icon = meta.icon;
              const isSelected =
                selectedOrderId === order.order_number || selectedOrderId === order.id;

              return (
                <button
                  key={order.id || order.order_number}
                  type="button"
                  onClick={() => onSelectOrderId?.(order.order_number)}
                  className={cn(
                    "flex min-w-0 flex-col justify-between rounded-xl border p-3.5 text-left transition-all duration-150 cursor-pointer",
                    meta.border,
                    isSelected && "ring-2 ring-[#00A3FE] ring-offset-1",
                    "hover:-translate-y-0.5 hover:shadow-sm",
                  )}
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="shrink-0 whitespace-nowrap font-mono text-xs font-bold text-[#FAF7F7]">
                        {order.order_number}
                      </span>
                      <StatusPill label={meta.label} tone={meta.tone} showDot={false} />
                    </div>
                    <p className="truncate text-xs font-semibold text-[#FAF7F7]">
                      {order.customer_name}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-[#2D2929]/70 pt-2 text-[11px] text-[#B2ACAD]">
                    <span className="inline-flex items-center gap-1 font-medium text-[#FAF7F7] tabular-nums">
                      <Icon className={cn("h-3 w-3", meta.iconColor)} aria-hidden="true" />
                      {formatQuantity(order.quantity)}
                    </span>
                    <span className="font-mono text-[10px]">
                      Due {order.delivery_deadline}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
