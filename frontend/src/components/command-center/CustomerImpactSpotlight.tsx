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
        border: "border-[var(--brand-primary)] bg-[var(--brand-soft)]",
        tone: "critical" as const,
        icon: Sparkles,
        iconColor: "text-[var(--brand-primary)]",
      };
    case "AT_RISK":
      return {
        label: "At Risk",
        border: "border-[var(--status-danger)]/45 bg-[var(--status-danger)]/5",
        tone: "critical" as const,
        icon: ShieldAlert,
        iconColor: "text-[var(--status-danger)]",
      };
    case "PROTECTED":
      return {
        label: "Protected",
        border: "border-[var(--status-success)]/40 bg-[var(--status-success)]/5",
        tone: "success" as const,
        icon: CheckCircle2,
        iconColor: "text-[var(--status-success)]",
      };
    case "UNAFFECTED":
      return {
        label: "Unaffected",
        border: "border-[var(--border-subtle)] bg-[var(--bg-elevated)]",
        tone: "primary" as const,
        icon: CheckCircle2,
        iconColor: "text-[var(--brand-tertiary)]",
      };
    default:
      return {
        label: "Unknown",
        border: "border-[var(--border-subtle)] bg-[var(--bg-elevated)]",
        tone: "neutral" as const,
        icon: HelpCircle,
        iconColor: "text-[var(--text-muted)]",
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
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-tertiary)]">
              <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle>Customer Impact Spotlight</CardTitle>
            {isSimulated && (
              <StatusPill label="SIMULATED IMPACT" tone="warning" showDot={false} />
            )}
            {counts.NEWLY_AT_RISK > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--brand-primary)]/40 bg-[var(--brand-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--brand-primary)]">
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
          <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-6 py-8 text-center text-xs text-[var(--text-secondary)]">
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
                    isSelected && "ring-2 ring-[var(--brand-primary)] ring-offset-1",
                    "hover:-translate-y-0.5 hover:shadow-sm",
                  )}
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="shrink-0 whitespace-nowrap font-mono text-xs font-bold text-[var(--text-primary)]">
                        {order.order_number}
                      </span>
                      <StatusPill label={meta.label} tone={meta.tone} showDot={false} />
                    </div>
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {order.customer_name}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)]/70 pt-2 text-[11px] text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)] tabular-nums">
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
