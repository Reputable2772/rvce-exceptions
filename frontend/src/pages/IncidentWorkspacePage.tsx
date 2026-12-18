import { lazy, Suspense, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { NormalizedApiError } from "@/api/client";
import { useOverviewQuery } from "@/api/overview";
import { useGeneratePlansMutation } from "@/api/plans";
import { CustomerImpactSpotlight } from "@/components/command-center/CustomerImpactSpotlight";
import { IncidentSubNav } from "@/components/incidents/IncidentSubNav";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useIncidentContext } from "@/context/IncidentContext";
import { formatQuantity } from "@/lib/formatters";

const BlastRadiusGraph = lazy(() =>
  import("@/components/command-center/BlastRadiusGraph").then((m) => ({
    default: m.BlastRadiusGraph,
  })),
);

export function IncidentWorkspacePage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const generateMutation = useGeneratePlansMutation();
  const [selectedGraphNodeId, setSelectedGraphNodeId] = useState<string | null>(null);

  const { data: overview } = useOverviewQuery();
  const {
    disruption,
    setDisruption,
    impactSummary,
    affectedOrders,
    blastRadiusGraph,
    networkInventory,
    blastLoading,
    blastError,
    refetchBlast,
    plansResult,
    setPlansResult,
  } = useIncidentContext();

  const activeDisruptions = overview?.active_disruptions ?? [];
  const matchedWarehouse =
    networkInventory.find(
      (w) =>
        (!disruption?.warehouse_code || w.warehouse_code === disruption.warehouse_code) &&
        (!disruption?.sku || !w.sku || w.sku === disruption.sku),
    ) ??
    (disruption?.warehouse_code
      ? networkInventory.find((w) => w.warehouse_code === disruption.warehouse_code)
      : undefined);

  const physicalStock = impactSummary?.physical_stock ?? matchedWarehouse?.physical ?? null;
  const reservedStock = impactSummary?.reserved_stock ?? matchedWarehouse?.reserved ?? null;
  const atpStock = impactSummary?.available_to_promise ?? matchedWarehouse?.available_to_promise ?? null;
  const netShortfall = impactSummary?.net_shortfall_boxes ?? null;

  const handleGeneratePlans = async () => {
    if (!disruption) {
      navigate("/incidents/intake");
      return;
    }
    if (disruption.status === "NEEDS_CONFIRMATION") {
      navigate("/incidents/confirm");
      return;
    }
    try {
      const res = await generateMutation.mutateAsync({
        disruptionId: disruption.id,
        payload: { allow_relaxed: false, include_baseline_comparison: true },
      });
      setPlansResult(res);
      notify({
        tone: "success",
        title: `Generated ${res.plans.length} Feasible Plan(s)`,
        description: "Proceeding to Recovery Planning & What-If Comparison.",
      });
      navigate("/incidents/planning");
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError
          ? `${err.code}: ${err.message}`
          : "Failed to generate plans.";
      notify({ tone: "error", title: "Plan Generation Failed", description: msg });
    }
  };

  return (
    <div className="flex max-w-[1200px] flex-col gap-6">
      <IncidentSubNav />

      {/* Top Strategy Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[var(--brand-tertiary)]/40 bg-[var(--bg-card)] px-6 py-4">
        <div className="flex flex-col gap-0.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-tertiary)]">
            {plansResult ? "Recovery Strategy Available" : "Disruption Impact & Blast Radius"}
          </span>
          <p className="text-sm text-[var(--text-secondary)]">
            {plansResult
              ? `${plansResult.feasible_count} feasible MILP plan(s) computed. Compare CHEAPEST, FASTEST, and CUSTOMER_PROTECTION.`
              : disruption?.status === "NEEDS_CONFIRMATION"
                ? "Extraction requires human confirmation before blast-radius analysis or MILP planning."
                : "Inspect downstream warehouse and customer order exposure, then generate recovery plans."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {disruption?.status === "NEEDS_CONFIRMATION" ? (
            <Link
              to="/incidents/confirm"
              className="rounded-[4px] border border-[var(--status-warning)] bg-[var(--status-warning)] px-4 py-2 text-sm font-medium text-[var(--bg-canvas)]"
            >
              Confirm Extraction
            </Link>
          ) : (
            <Link
              to="/incidents/planning"
              className="rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-card)]"
            >
              Review Plan Comparison
            </Link>
          )}
        </div>
      </div>

      {/* Active Disruption Workspace Header Card */}
      <article className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wider text-[var(--brand-primary)]">
              Active Disruption Workspace
            </span>
            {disruption && (
              <StatusPill
                label={disruption.status}
                tone={disruption.status === "NEEDS_CONFIRMATION" ? "warning" : "primary"}
              />
            )}
          </div>
          <h2 className="font-headline text-xl font-semibold text-[var(--text-primary)]">
            {disruption
              ? `${disruption.supplier_name ?? disruption.supplier_id ?? "Supplier"} (${disruption.supplier_id ?? "—"})`
              : "No Active Disruption Selected"}
          </h2>
          <p className="font-mono text-xs text-[var(--text-secondary)]">
            {disruption
              ? `${disruption.po_number ?? "PO-Pending"} · ${disruption.sku ?? "SKU-Pending"} · ${disruption.warehouse_code ?? matchedWarehouse?.warehouse_code ?? "—"} · Delayed ${disruption.delay_days ?? 0} Days · Revised Delivery ${disruption.revised_delivery ?? "Pending"}`
              : "Start by registering a disruption in Intake."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeDisruptions.length > 0 && (
            <select
              aria-label="Select active disruption"
              value={disruption?.id ?? ""}
              onChange={(e) => {
                const next = activeDisruptions.find((d) => d.id === e.target.value);
                if (next) setDisruption(next);
              }}
              className="h-9 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs font-mono text-[var(--text-primary)]"
            >
              {activeDisruptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.po_number ?? d.id} · {d.warehouse_code ?? "—"} ({d.status})
                </option>
              ))}
            </select>
          )}
          <Button asChild variant="outline" size="md">
            <Link to="/incidents/intake">New Disruption Intake</Link>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => void handleGeneratePlans()}
            disabled={generateMutation.isPending}
          >
            {generateMutation.isPending ? "Solving MILP..." : "Generate Plans"}
          </Button>
        </div>
      </article>

      {/* 4 KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Physical Stock</span>
          <p className="mt-1 font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {physicalStock !== null ? (
              <>
                {physicalStock}{" "}
                <span className="text-xs font-normal text-[var(--text-secondary)]">boxes</span>
              </>
            ) : (
              "—"
            )}
          </p>
        </div>
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Reserved Stock</span>
          <p className="mt-1 font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {reservedStock !== null ? (
              <>
                {reservedStock}{" "}
                <span className="text-xs font-normal text-[var(--text-secondary)]">boxes</span>
              </>
            ) : (
              "—"
            )}
          </p>
        </div>
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Available To Promise</span>
          <p className="mt-1 font-headline text-2xl font-bold tabular-nums text-[var(--status-success)]">
            {atpStock !== null ? (
              <>
                {atpStock}{" "}
                <span className="text-xs font-normal text-[var(--text-secondary)]">boxes</span>
              </>
            ) : (
              "—"
            )}
          </p>
        </div>
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Net Shortfall</span>
          <p className="mt-1 font-headline text-2xl font-bold tabular-nums text-[var(--status-danger)]">
            {netShortfall !== null ? formatQuantity(netShortfall, "boxes") : "—"}
          </p>
        </div>
      </section>

      {/* Blast-Radius Dependency Chain & Affected Customer Orders */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <Suspense fallback={<Skeleton className="h-[460px] w-full" />}>
            <BlastRadiusGraph
              graph={blastRadiusGraph}
              isLoading={blastLoading}
              error={blastError}
              hasActiveDisruption={Boolean(disruption)}
              onSelectNodeId={setSelectedGraphNodeId}
              onRetry={refetchBlast}
            />
          </Suspense>
        </div>
        <div className="xl:col-span-5">
          <CustomerImpactSpotlight
            orders={affectedOrders}
            selectedOrderId={selectedGraphNodeId}
            onSelectOrderId={setSelectedGraphNodeId}
          />
        </div>
      </div>
    </div>
  );
}
