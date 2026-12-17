import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { Boxes, Factory, FileSpreadsheet, Package, ShoppingCart } from "lucide-react";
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
  PURCHASE_ORDER: "Purchase Order",
  PRODUCT: "Product",
  WAREHOUSE: "Warehouse",
  CUSTOMER_ORDER: "Customer Order",
};

export function getBlastStatusStyle(status: string): {
  bar: string;
  badge: string;
  label: string;
} {
  const normalized = status.toUpperCase();
  if (normalized === "NEWLY_AT_RISK") {
    return {
      bar: "bg-[#E45B6B]",
      badge: "border-[#E45B6B]/40 bg-[#E45B6B]/12 text-[#E45B6B]",
      label: "Newly At Risk",
    };
  }
  if (normalized === "DISRUPTED" || normalized === "AT_RISK" || normalized === "SHORTAGE") {
    return {
      bar: "bg-[#E45B6B]",
      badge: "border-[#E45B6B]/35 bg-[#E45B6B]/10 text-[#E45B6B]",
      label:
        normalized === "DISRUPTED"
          ? "Disrupted"
          : normalized === "SHORTAGE"
            ? "Shortage"
            : "At Risk",
    };
  }
  if (normalized === "DELAYED") {
    return {
      bar: "bg-[#E9A23B]",
      badge: "border-[#E9A23B]/40 bg-[#E9A23B]/12 text-[#B87414]",
      label: "Delayed",
    };
  }
  if (normalized === "SAFE" || normalized === "PROTECTED") {
    return {
      bar: "bg-[#159B72]",
      badge: "border-[#159B72]/30 bg-[#159B72]/10 text-[#159B72]",
      label: normalized === "PROTECTED" ? "Protected" : "Safe",
    };
  }
  return {
    bar: "bg-[#1769AA]",
    badge: "border-[#1769AA]/25 bg-[#E5F2FC] text-[#1769AA]",
    label: status || "Normal",
  };
}

export function BlastRadiusNodeCard({ data }: NodeProps<BlastFlowNode>) {
  const Icon = TYPE_ICONS[data.nodeType] ?? Boxes;
  const statusStyle = getBlastStatusStyle(data.status);

  return (
    <div
      className={cn(
        "relative w-[236px] rounded-xl border bg-white px-3.5 py-3 text-left transition-all duration-200 shadow-[0_2px_8px_rgba(23,35,56,0.06)]",
        data.isSelected
          ? "border-[#1769AA] ring-2 ring-[#1769AA]/25 shadow-[0_6px_18px_rgba(23,105,170,0.14)]"
          : data.isTraced
            ? "border-[#1769AA] shadow-[0_4px_14px_rgba(23,105,170,0.12)]"
            : "border-[#DCE4EE] hover:border-[#1769AA]/50 hover:shadow-[0_4px_12px_rgba(23,35,56,0.08)]",
        data.isDimmed && "opacity-35",
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-[#1769AA]"
      />

      {/* Semantic left accent bar */}
      <span
        className={cn("absolute left-0 top-2.5 bottom-2.5 w-[3.5px] rounded-r", statusStyle.bar)}
        aria-hidden="true"
      />

      <div className="flex items-center justify-between gap-2 pl-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#52627A]">
          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#E5F2FC] text-[#1769AA]">
            <Icon className="h-3 w-3" aria-hidden="true" />
          </span>
          {TYPE_LABELS[data.nodeType] ?? data.nodeType}
        </span>
        <span
          className={cn(
            "rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide",
            statusStyle.badge,
          )}
        >
          {statusStyle.label}
        </span>
      </div>

      <p className="mt-2 pl-2 text-xs font-semibold leading-snug text-[#172338] line-clamp-2">
        {data.label}
      </p>

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#E6EBF2] pt-1.5 pl-2 text-[10px] text-[#8290A3]">
        <span className="font-mono font-medium text-[#52627A] truncate">{data.id}</span>
        {data.metaText && <span className="tabular-nums shrink-0">{data.metaText}</span>}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-[#1769AA]"
      />
    </div>
  );
}
