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
  if (objective === "CHEAPEST") return "#FF4571";
  if (objective === "FASTEST") return "#FFC047";
  return "#61DF84";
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
    <div className="rounded-xl border border-[#2D2929] bg-[#232020] p-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ScatterIcon className="h-3.5 w-3.5 text-[#FF4571]" aria-hidden="true" />
          <h4 className="text-xs font-semibold text-[#FAF7F7]">
            Cost vs. Recovery Time Trade-Off ({plans.length} Returned Plan{plans.length === 1 ? "" : "s"})
          </h4>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#B2ACAD]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#FF4571]" /> Cheapest
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#FFC047]" /> Fastest
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#61DF84]" /> Customer Protection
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
              cursor={{ strokeDasharray: "3 3", stroke: "#FF4571" }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const pt = payload[0].payload as ScatterPoint;
                return (
                  <div className="rounded-lg border border-[#2D2929] bg-[#1B1919] px-3 py-2 text-[11px] shadow-md">
                    <p className="font-bold text-[#FAF7F7]">{pt.label}</p>
                    <p className="text-[#B2ACAD]">
                      Cost: <strong className="text-[#FAF7F7]">{formatUsd(pt.estimated_cost_usd)}</strong>
                    </p>
                    <p className="text-[#B2ACAD]">
                      Duration: <strong className="text-[#FAF7F7]">{pt.completion_hours}h</strong>
                    </p>
                    <p className="text-[#61DF84]">
                      Protected: <strong>{pt.orders_protected_count}</strong> • At Risk:{" "}
                      <strong className="text-[#FF676F]">{pt.orders_at_risk_count}</strong>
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
