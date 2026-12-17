import { useReducedMotion } from "framer-motion";
import { ScatterChart as ScatterIcon } from "lucide-react";
import {
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import type { RecoveryPlan } from "@/api/types";
import { formatUsd } from "@/lib/formatters";

interface RecoveryPlanScatterPlotProps {
  plans: RecoveryPlan[];
  selectedPlanId: string | null;
  onSelectPlan: (planId: string) => void;
}

interface ScatterPoint {
  id: string;
  objective: string;
  label: string;
  completion_hours: number;
  estimated_cost_usd: number;
  orders_protected_count: number;
  orders_at_risk_count: number;
  color: string;
}

function getObjectiveColor(objective: string): string {
  if (objective === "CHEAPEST") return "#0877D1";
  if (objective === "FASTEST") return "#F2A23A";
  return "#0FA879";
}

export function RecoveryPlanScatterPlot({
  plans,
  selectedPlanId,
  onSelectPlan,
}: RecoveryPlanScatterPlotProps) {
  const prefersReducedMotion = useReducedMotion();

  if (plans.length === 0) {
    return null;
  }

  const data: ScatterPoint[] = plans.map((p) => ({
    id: p.id,
    objective: p.objective,
    label: p.objective.replace(/_/g, " "),
    completion_hours: p.completion_hours,
    estimated_cost_usd: p.estimated_cost_usd,
    orders_protected_count: p.orders_protected_count,
    orders_at_risk_count: p.orders_at_risk_count,
    color: getObjectiveColor(p.objective),
  }));

  return (
    <div className="rounded-xl border border-[#DCE6F2] bg-[#F8FBFF] p-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ScatterIcon className="h-3.5 w-3.5 text-[#0877D1]" aria-hidden="true" />
          <h4 className="text-xs font-semibold text-[#102747]">
            Cost vs. Recovery Time Trade-Off ({plans.length} Returned Plan{plans.length === 1 ? "" : "s"})
          </h4>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#5F7390]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#0877D1]" /> Cheapest
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#F2A23A]" /> Fastest
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#0FA879]" /> Customer Protection
          </span>
        </div>
      </div>

      <div className="h-48 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 10, right: 18, bottom: 8, left: 6 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#DCE6F2" />
            <XAxis
              type="number"
              dataKey="completion_hours"
              name="Completion"
              unit="h"
              tick={{ fontSize: 10, fill: "#5F7390" }}
              stroke="#DCE6F2"
            />
            <YAxis
              type="number"
              dataKey="estimated_cost_usd"
              name="Cost"
              tickFormatter={(v: number) => `$${v}`}
              tick={{ fontSize: 10, fill: "#5F7390" }}
              stroke="#DCE6F2"
              width={56}
            />
            <ZAxis
              type="number"
              dataKey="orders_protected_count"
              range={[120, 340]}
              name="Protected Orders"
            />
            <RechartsTooltip
              cursor={{ strokeDasharray: "3 3", stroke: "#0877D1" }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const pt = payload[0].payload as ScatterPoint;
                return (
                  <div className="rounded-lg border border-[#DCE6F2] bg-white px-3 py-2 text-[11px] shadow-md">
                    <p className="font-bold text-[#102747]">{pt.label}</p>
                    <p className="text-[#5F7390]">
                      Cost: <strong className="text-[#102747]">{formatUsd(pt.estimated_cost_usd)}</strong>
                    </p>
                    <p className="text-[#5F7390]">
                      Duration: <strong className="text-[#102747]">{pt.completion_hours}h</strong>
                    </p>
                    <p className="text-[#0FA879]">
                      Protected: <strong>{pt.orders_protected_count}</strong> • At Risk:{" "}
                      <strong className="text-[#F05265]">{pt.orders_at_risk_count}</strong>
                    </p>
                  </div>
                );
              }}
            />
            <Scatter
              data={data}
              isAnimationActive={!prefersReducedMotion}
              onClick={(entry: unknown) => {
                const pt = entry as Partial<ScatterPoint>;
                if (pt?.id) onSelectPlan(pt.id);
              }}
              className="cursor-pointer"
            >
              {data.map((entry) => {
                const isSelected = entry.id === selectedPlanId;
                return (
                  <Cell
                    key={entry.id}
                    fill={entry.color}
                    stroke={isSelected ? "#102747" : "#FFFFFF"}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                  />
                );
              })}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
