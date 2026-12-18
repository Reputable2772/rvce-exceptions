import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { AlertCircle, Boxes, Factory, FileSpreadsheet, Package, ShoppingCart } from "lucide-react";
import type { BlastNodeType } from "@/api/types";
import { cn } from "@/lib/utils";

export interface BlastNodeData extends Record<string, unknown> {
  id: string;
  nodeType: BlastNodeType;
  label: string;
  status: string;
  metaText?: string;
  isSelected?: boolean;
  isTraced?: boolean;
  isDimmed?: boolean;
}

export type BlastFlowNode = Node<BlastNodeData, "blastNode">;

const TYPE_ICONS: Record<BlastNodeType, typeof Factory> = {
  SUPPLIER: Factory,
  PURCHASE_ORDER: FileSpreadsheet,
  PRODUCT: Package,
  WAREHOUSE: Boxes,
  CUSTOMER_ORDER: ShoppingCart,
};

const TYPE_LABELS: Record<BlastNodeType, string> = {
  SUPPLIER: "Supplier",
  PURCHASE_ORDER: "PO",
  PRODUCT: "Product",
  WAREHOUSE: "Warehouse",
  CUSTOMER_ORDER: "Customer",
};

export function getBlastStatusStyle(status: string): {
  ring: string;
  circleBg: string;
  iconColor: string;
  badge: string;
  label: string;
  isCritical: boolean;
} {
  const normalized = status.toUpperCase();
  if (normalized === "NEWLY_AT_RISK") {
    return {
      ring: "ring-4 ring-[var(--status-danger)]/25 border-[var(--status-danger)]",
      circleBg: "bg-[var(--status-danger)]/15",
      iconColor: "text-[var(--status-danger)]",
      badge: "border-[var(--status-danger)]/40 bg-[var(--status-danger)]/12 text-[var(--status-danger)]",
      label: "Newly At Risk",
      isCritical: true,
    };
  }
  if (normalized === "DISRUPTED" || normalized === "AT_RISK" || normalized === "SHORTAGE") {
    return {
      ring: "ring-4 ring-[var(--status-danger)]/20 border-[var(--status-danger)]",
      circleBg: "bg-[var(--status-danger)]/15",
      iconColor: "text-[var(--status-danger)]",
      badge: "border-[var(--status-danger)]/35 bg-[var(--status-danger)]/10 text-[var(--status-danger)]",
      label:
        normalized === "DISRUPTED"
          ? "Disrupted"
          : normalized === "SHORTAGE"
            ? "Shortage"
            : "At Risk",
      isCritical: true,
    };
  }
  if (normalized === "DELAYED") {
    return {
      ring: "ring-4 ring-[var(--status-warning)]/20 border-[var(--status-warning)]",
      circleBg: "bg-[var(--status-warning)]/15",
      iconColor: "text-[#B87414]",
      badge: "border-[var(--status-warning)]/40 bg-[var(--status-warning)]/12 text-[#B87414]",
      label: "Delayed",
      isCritical: false,
    };
  }
  if (normalized === "SAFE" || normalized === "PROTECTED") {
    return {
      ring: "ring-4 ring-[var(--status-success)]/18 border-[var(--status-success)]",
      circleBg: "bg-[var(--status-success)]/12",
      iconColor: "text-[var(--status-success)]",
      badge: "border-[var(--status-success)]/30 bg-[var(--status-success)]/10 text-[var(--status-success)]",
      label: normalized === "PROTECTED" ? "Protected" : "Safe",
      isCritical: false,
    };
  }
  return {
    ring: "ring-4 ring-[var(--brand-primary)]/15 border-[var(--brand-primary)]/55",
    circleBg: "bg-[var(--brand-soft)]",
    iconColor: "text-[var(--brand-primary)]",
    badge: "border-[var(--brand-primary)]/25 bg-[var(--brand-soft)] text-[var(--brand-primary)]",
    label: status || "Normal",
    isCritical: false,
  };
}

export function BlastRadiusNodeCard({ data }: NodeProps<BlastFlowNode>) {
  const Icon = TYPE_ICONS[data.nodeType] ?? Boxes;
  const statusStyle = getBlastStatusStyle(data.status);

  return (
    <div
      className={cn(
        "group relative flex w-[184px] flex-col items-center text-center transition-all duration-200",
        data.isDimmed && "opacity-35",
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!top-[30px] !h-2.5 !w-2.5 !border-2 !border-white !bg-[var(--brand-primary)]"
      />

      {/* Circular Medallion Icon */}
      <div
        className={cn(
          "relative flex h-[60px] w-[60px] items-center justify-center rounded-full border-2 bg-[var(--bg-card)] shadow-[0_4px_14px_rgba(23,35,56,0.08)] transition-transform duration-150 group-hover:scale-105",
          statusStyle.ring,
          data.isSelected && "ring-4 ring-[var(--brand-primary)]/35 border-[var(--brand-primary)]",
          data.isTraced && !data.isSelected && "ring-4 ring-[var(--brand-primary)]/25",
        )}
      >
        {statusStyle.isCritical && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-2 rounded-full border border-[var(--status-danger)]/40 motion-safe:animate-ping"
          />
        )}
        <div
          className={cn(
            "flex h-11 w-11 items-center justify-center rounded-full",
            statusStyle.circleBg,
            statusStyle.iconColor,
          )}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>

        {statusStyle.isCritical && (
          <span
            className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-[var(--status-danger)] text-white shadow-xs"
            aria-hidden="true"
          >
            <AlertCircle className="h-3 w-3" />
          </span>
        )}
      </div>

      {/* Node Label & Metadata */}
      <div className="mt-2 rounded-lg border border-[var(--border-subtle)]/80 bg-[var(--bg-card)]/95 px-2.5 py-1.5 shadow-2xs w-full">
        <div className="flex items-center justify-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            {TYPE_LABELS[data.nodeType] ?? data.nodeType}
          </span>
          <span
            className={cn(
              "rounded-full border px-1.5 py-0.2 text-[9px] font-semibold uppercase",
              statusStyle.badge,
            )}
          >
            {statusStyle.label}
          </span>
        </div>
        <p className="mt-0.5 text-xs font-semibold text-[var(--text-primary)] line-clamp-1">{data.label}</p>
        <p className="font-mono text-[10px] text-[var(--text-muted)] truncate">
          {data.id}
          {data.metaText ? ` • ${data.metaText}` : ""}
        </p>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!top-[30px] !h-2.5 !w-2.5 !border-2 !border-white !bg-[var(--brand-primary)]"
      />
    </div>
  );
}
