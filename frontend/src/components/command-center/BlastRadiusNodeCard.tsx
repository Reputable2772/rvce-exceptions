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
      ring: "ring-4 ring-[#E45B6B]/20 border-[#E45B6B]",
      circleBg: "bg-[#E45B6B]/15",
      iconColor: "text-[#E45B6B]",
      badge: "border-[#E45B6B]/40 bg-[#E45B6B]/12 text-[#E45B6B]",
      label: "Newly At Risk",
      isCritical: true,
    };
  }
  if (normalized === "DISRUPTED" || normalized === "AT_RISK" || normalized === "SHORTAGE") {
    return {
      ring: "ring-4 ring-[#E45B6B]/20 border-[#E45B6B]",
      circleBg: "bg-[#E45B6B]/15",
      iconColor: "text-[#E45B6B]",
      badge: "border-[#E45B6B]/35 bg-[#E45B6B]/10 text-[#E45B6B]",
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
      ring: "ring-4 ring-[#E9A23B]/20 border-[#E9A23B]",
      circleBg: "bg-[#E9A23B]/15",
      iconColor: "text-[#B87414]",
      badge: "border-[#E9A23B]/40 bg-[#E9A23B]/12 text-[#B87414]",
      label: "Delayed",
      isCritical: false,
    };
  }
  if (normalized === "SAFE" || normalized === "PROTECTED") {
    return {
      ring: "ring-4 ring-[#159B72]/15 border-[#159B72]",
      circleBg: "bg-[#159B72]/12",
      iconColor: "text-[#159B72]",
      badge: "border-[#159B72]/30 bg-[#159B72]/10 text-[#159B72]",
      label: normalized === "PROTECTED" ? "Protected" : "Safe",
      isCritical: false,
    };
  }
  return {
    ring: "ring-4 ring-[#1769AA]/12 border-[#1769AA]/50",
    circleBg: "bg-[#E5F2FC]",
    iconColor: "text-[#1769AA]",
    badge: "border-[#1769AA]/25 bg-[#E5F2FC] text-[#1769AA]",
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
        className="!top-[30px] !h-2.5 !w-2.5 !border-2 !border-white !bg-[#1769AA]"
      />

      {/* Circular Medallion Icon */}
      <div
        className={cn(
          "relative flex h-[60px] w-[60px] items-center justify-center rounded-full border-2 bg-white shadow-[0_4px_14px_rgba(23,35,56,0.08)] transition-transform duration-150 group-hover:scale-105",
          statusStyle.ring,
          data.isSelected && "ring-4 ring-[#1769AA]/35 border-[#1769AA]",
          data.isTraced && !data.isSelected && "ring-4 ring-[#1769AA]/25",
        )}
      >
        {statusStyle.isCritical && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-2 rounded-full border border-[#E45B6B]/40 motion-safe:animate-ping"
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
            className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-[#E45B6B] text-white shadow-xs"
            aria-hidden="true"
          >
            <AlertCircle className="h-3 w-3" />
          </span>
        )}
      </div>

      {/* Node Label & Metadata */}
      <div className="mt-2 rounded-lg border border-[#DCE4EE]/80 bg-white/95 px-2.5 py-1.5 shadow-2xs w-full">
        <div className="flex items-center justify-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#52627A]">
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
        <p className="mt-0.5 text-xs font-semibold text-[#172338] line-clamp-1">{data.label}</p>
        <p className="font-mono text-[10px] text-[#8290A3] truncate">
          {data.id}
          {data.metaText ? ` • ${data.metaText}` : ""}
        </p>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!top-[30px] !h-2.5 !w-2.5 !border-2 !border-white !bg-[#1769AA]"
      />
    </div>
  );
}
