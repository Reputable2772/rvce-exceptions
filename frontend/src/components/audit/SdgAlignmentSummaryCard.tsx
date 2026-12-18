import { Leaf } from "lucide-react";
import type { SdgAlignmentResponse } from "@/api/types";
import { StatusPill } from "@/components/layout/StatusPill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface SdgAlignmentSummaryCardProps {
  sdgData: SdgAlignmentResponse | undefined;
  isLoading: boolean;
}

export function SdgAlignmentSummaryCard({ sdgData, isLoading }: SdgAlignmentSummaryCardProps) {
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-[var(--status-success)]/15 text-[var(--status-success)]">
              <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle>Sustainability &amp; SDG 9 / 12 / 13</CardTitle>
          </div>
          <StatusPill label="Measured vs Estimated" tone="neutral" showDot={false} />
        </div>
        <CardDescription>
          Measured execution outcomes explicitly separated from modeled environmental estimates.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        {isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : sdgData ? (
          <>
            <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)]">{sdgData.sdg_9.title}</span>
                <StatusPill label="Measured" tone="success" showDot={false} />
              </div>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Verified plans:{" "}
                <span className="font-mono text-[var(--text-primary)]">
                  {sdgData.sdg_9.measured_outcomes.verified_recovery_plans_count}
                </span>{" "}
                • Executed actions:{" "}
                <span className="font-mono text-[var(--text-primary)]">
                  {sdgData.sdg_9.measured_outcomes.executed_actions_count}
                </span>{" "}
                • Human confirmed:{" "}
                <span className="font-mono text-[var(--text-primary)]">
                  {sdgData.sdg_9.measured_outcomes.human_confirmed_disruptions_count}
                </span>
              </p>
            </div>

            <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)]">{sdgData.sdg_12.title}</span>
                <StatusPill label="Measured + Estimate" tone="warning" showDot={false} />
              </div>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Recovered boxes (measured):{" "}
                <span className="font-mono text-[var(--text-primary)]">
                  {sdgData.sdg_12.measured_outcomes.boxes_recovered_executed}
                </span>{" "}
                • Inventory freshness:{" "}
                <span className="font-mono text-[var(--status-success)]">
                  {sdgData.sdg_12.measured_outcomes.inventory_freshness_pct.toFixed(0)}%
                </span>{" "}
                • Est. waste avoided:{" "}
                <span className="font-mono text-[var(--status-warning)]">
                  {sdgData.sdg_12.estimates.restock_waste_avoided_units_estimate} units
                </span>
              </p>
            </div>

            <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)]">{sdgData.sdg_13.title}</span>
                <StatusPill label="Modeled Estimate" tone="primary" showDot={false} />
              </div>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Transfer share (measured):{" "}
                <span className="font-mono text-[var(--text-primary)]">
                  {sdgData.sdg_13.measured_outcomes.executed_transfer_share_pct !== null
                    ? `${sdgData.sdg_13.measured_outcomes.executed_transfer_share_pct.toFixed(1)}%`
                    : "—"}
                </span>{" "}
                • Est. CO2 avoided:{" "}
                <span className="font-mono text-[var(--status-success)]">
                  {sdgData.sdg_13.estimates.estimated_co2_avoided_kg.toFixed(1)} kg
                </span>{" "}
                (vs {sdgData.sdg_13.estimates.naive_hotshot_baseline_co2_kg.toFixed(1)} kg hotshot)
              </p>
            </div>
          </>
        ) : (
          <p className="text-[11px] text-[var(--text-muted)]">
            SDG alignment endpoint unavailable.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
