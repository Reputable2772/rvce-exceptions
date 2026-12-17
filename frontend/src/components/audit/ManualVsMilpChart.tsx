import { BarChart3, Info } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { BaselineComparison } from "@/api/types";
import { StatusPill } from "@/components/layout/StatusPill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatUsd } from "@/lib/formatters";

interface ManualVsMilpChartProps {
  baseline: BaselineComparison | null | undefined;
}

export function ManualVsMilpChart({ baseline }: ManualVsMilpChartProps) {
  const chartData = baseline
    ? [
        {
          metric: "Recovery Cost ($)",
          Manual: baseline.manual_naive_expedite_cost_usd,
          Optimized: baseline.recommended_plan_cost_usd,
        },
        {
          metric: "Completion (hrs)",
          Manual: baseline.manual_completion_hours,
          Optimized: baseline.recommended_completion_hours,
        },
        {
          metric: "Orders Protected",
          Manual: baseline.manual_orders_protected_count,
          Optimized: baseline.recommended_orders_protected_count,
        },
        {
          metric: "Actions Required",
          Manual: baseline.manual_additional_actions_count,
          Optimized: baseline.recommended_additional_actions_count,
        },
      ]
    : [];

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#461921] text-[#FF4571]">
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div>
            <CardTitle>Manual vs. Optimised Baseline</CardTitle>
            <CardDescription>
              Solver-calculated comparison between naive manual expediting and HiGHS MILP recovery.
            </CardDescription>
          </div>
        </div>
        <StatusPill label="Estimated Baseline" tone="primary" showDot={false} />
      </CardHeader>

      <CardContent>
        {!baseline ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#2D2929] bg-[#060606]/80 px-4 py-12 text-center">
            <Info className="h-5 w-5 text-[#8A8384]" aria-hidden="true" />
            <p className="mt-2 text-xs font-semibold text-[#FAF7F7]">
              No Baseline Comparison Available Yet
            </p>
            <p className="mt-1 max-w-sm text-[11px] text-[#B2ACAD]">
              Generate recovery plans on the Recovery Command Center (/) to compute live Manual vs. MILP cost, duration, and SLA penalty deltas.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded-xl border border-[#2D2929] bg-[#060606] p-3">
                <p className="text-[10px] text-[#B2ACAD]">Est. Cost Savings</p>
                <p className="mt-1 text-base font-bold tabular-nums text-[#61DF84]">
                  {formatUsd(baseline.estimated_savings_usd)}
                </p>
              </div>
              <div className="rounded-xl border border-[#2D2929] bg-[#060606] p-3">
                <p className="text-[10px] text-[#B2ACAD]">SLA Penalties Avoided</p>
                <p className="mt-1 text-base font-bold tabular-nums text-[#FF4571]">
                  {formatUsd(baseline.sla_penalties_avoided_usd)}
                </p>
              </div>
              <div className="rounded-xl border border-[#2D2929] bg-[#060606] p-3">
                <p className="text-[10px] text-[#B2ACAD]">Time Saved</p>
                <p className="mt-1 text-base font-bold tabular-nums text-[#FAF7F7]">
                  {baseline.manual_completion_hours - baseline.recommended_completion_hours} hrs
                </p>
              </div>
              <div className="rounded-xl border border-[#2D2929] bg-[#060606] p-3">
                <p className="text-[10px] text-[#B2ACAD]">Protection Gain</p>
                <p className="mt-1 text-base font-bold tabular-nums text-[#FAF7F7]">
                  +{baseline.recommended_orders_protected_count - baseline.manual_orders_protected_count}{" "}
                  orders
                </p>
              </div>
            </div>

            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#E6EBF2" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="metric" stroke="#52627A" fontSize={11} tickLine={false} />
                  <YAxis stroke="#52627A" fontSize={11} tickLine={false} />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: "#FFFFFF",
                      borderColor: "#DCE4EE",
                      color: "#172338",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="Manual" name="Manual Baseline" fill="#A8B3C2" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Optimized" name="HiGHS MILP" fill="#FF4571" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
