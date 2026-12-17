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
      ring: "ring-4 ring-[#FF676F]/25 border-[#FF676F]",
      circleBg: "bg-[#FF676F]/15",
      iconColor: "text-[#FF676F]",
      badge: "border-[#FF676F]/40 bg-[#FF676F]/12 text-[#FF676F]",
      label: "Newly At Risk",
      isCritical: true,
    };
  }
  if (normalized === "DISRUPTED" || normalized === "AT_RISK" || normalized === "SHORTAGE") {
    return {
      ring: "ring-4 ring-[#FF676F]/20 border-[#FF676F]",
      circleBg: "bg-[#FF676F]/15",
      iconColor: "text-[#FF676F]",
      badge: "border-[#FF676F]/35 bg-[#FF676F]/10 text-[#FF676F]",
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
      ring: "ring-4 ring-[#FFC047]/20 border-[#FFC047]",
      circleBg: "bg-[#FFC047]/15",
      iconColor: "text-[#B87414]",
      badge: "border-[#FFC047]/40 bg-[#FFC047]/12 text-[#B87414]",
      label: "Delayed",
      isCritical: false,
    };
  }
  if (normalized === "SAFE" || normalized === "PROTECTED") {
    return {
      ring: "ring-4 ring-[#61DF84]/18 border-[#61DF84]",
      circleBg: "bg-[#61DF84]/12",
      iconColor: "text-[#61DF84]",
      badge: "border-[#61DF84]/30 bg-[#61DF84]/10 text-[#61DF84]",
      label: normalized === "PROTECTED" ? "Protected" : "Safe",
      isCritical: false,
    };
  }
  return {
    ring: "ring-4 ring-[#FF4571]/15 border-[#FF4571]/55",
    circleBg: "bg-[#461921]",
    iconColor: "text-[#FF4571]",
    badge: "border-[#FF4571]/25 bg-[#461921] text-[#FF4571]",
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
        className="!top-[30px] !h-2.5 !w-2.5 !border-2 !border-white !bg-[#FF4571]"
      />

      {/* Circular Medallion Icon */}
      <div
        className={cn(
          "relative flex h-[60px] w-[60px] items-center justify-center rounded-full border-2 bg-[#1B1919] shadow-[0_4px_14px_rgba(23,35,56,0.08)] transition-transform duration-150 group-hover:scale-105",
          statusStyle.ring,
          data.isSelected && "ring-4 ring-[#FF4571]/35 border-[#FF4571]",
          data.isTraced && !data.isSelected && "ring-4 ring-[#FF4571]/25",
        )}
      >
        {statusStyle.isCritical && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-2 rounded-full border border-[#FF676F]/40 motion-safe:animate-ping"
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
            className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-[#FF676F] text-white shadow-xs"
            aria-hidden="true"
          >
            <AlertCircle className="h-3 w-3" />
          </span>
        )}
      </div>

      {/* Node Label & Metadata */}
      <div className="mt-2 rounded-lg border border-[#2D2929]/80 bg-[#1B1919]/95 px-2.5 py-1.5 shadow-2xs w-full">
        <div className="flex items-center justify-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#B2ACAD]">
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
        <p className="mt-0.5 text-xs font-semibold text-[#FAF7F7] line-clamp-1">{data.label}</p>
        <p className="font-mono text-[10px] text-[#8A8384] truncate">
          {data.id}
          {data.metaText ? ` • ${data.metaText}` : ""}
        </p>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!top-[30px] !h-2.5 !w-2.5 !border-2 !border-white !bg-[#FF4571]"
      />
    </div>
  );
}
