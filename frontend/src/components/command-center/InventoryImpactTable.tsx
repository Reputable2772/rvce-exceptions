import { Info, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { isEndpointUnavailableError } from "@/api/client";
import type { NetworkInventoryItem } from "@/api/types";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatQuantity, formatTimestamp } from "@/lib/formatters";

interface InventoryImpactTableProps {
  items: NetworkInventoryItem[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}

function getProvenanceLabel(source: string): { label: string; tone: "success" | "primary" | "warning" | "neutral" } {
  switch (source) {
    case "ERP_SYNC":
    case "CYCLE_COUNT":
      return { label: `Verified (${source})`, tone: "success" };
    case "SEED_DEMO":
      return { label: "Demo Seed", tone: "primary" };
    case "UNVERIFIED":
      return { label: "Unverified", tone: "warning" };
    default:
      return { label: source || "Unknown", tone: "neutral" };
  }
}

export function InventoryImpactTable({
  items,
  isLoading,
  error,
  onRetry,
}: InventoryImpactTableProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "stale" | "low_atp">("all");

  const filtered = useMemo(() => {
    if (!items) return [];
    return items.filter((item) => {
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        item.warehouse_code.toLowerCase().includes(q) ||
        (item.warehouse_name ?? "").toLowerCase().includes(q) ||
        (item.sku ?? "").toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (filter === "stale") return item.is_stale;
      if (filter === "low_atp") return item.available_to_promise <= 150;
      return true;
    });
  }, [items, search, filter]);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5">
            <CardTitle>Inventory &amp; Available to Promise (ATP)</CardTitle>
            <Tooltip>
              <TooltipTrigger asChild>
                <Info className="h-3.5 w-3.5 text-[var(--brand-primary)] cursor-help" aria-label="ATP formula" />
              </TooltipTrigger>
              <TooltipContent>
                Available to Promise (ATP) = max(0, Physical - Reserved - Safety Buffer). Stale or unverified stock requires explicit override before transfer.
              </TooltipContent>
            </Tooltip>
          </div>
          <CardDescription>
            Warehouse stock breakdown with safety buffers, freshness status, and source provenance.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-48">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <Input
              aria-label="Filter inventory by warehouse or SKU"
              placeholder="Search warehouse/SKU..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs"
            />
          </div>
          <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-[11px]">
            {(
              [
                { id: "all", label: "All" },
                { id: "stale", label: "Stale" },
                { id: "low_atp", label: "Low ATP" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={
                  filter === opt.id
                    ? "rounded-md px-2.5 py-1 bg-[var(--bg-card)] text-[var(--brand-primary)] font-semibold shadow-2xs cursor-pointer"
                    : "rounded-md px-2.5 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : error ? (
          <EndpointUnavailableState
            endpoint="GET /api/v1/overview"
            title={
              isEndpointUnavailableError(error)
                ? "Inventory Endpoint Not Yet Available"
                : "Failed to Load Inventory"
            }
            description="Warehouse ATP and freshness metrics will populate once GET /api/v1/overview is wired on the backend."
            isUnavailable={isEndpointUnavailableError(error)}
            errorMessage={error instanceof Error ? error.message : undefined}
            onRetry={onRetry}
          />
        ) : filtered.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            No warehouse inventory rows match your current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-2.5 pr-3 font-semibold">Warehouse</th>
                  <th className="py-2.5 px-3 font-semibold">Product</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Physical</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Reserved</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Safety Buffer</th>
                  <th className="py-2.5 px-3 font-semibold text-right">ATP</th>
                  <th className="py-2.5 px-3 font-semibold">Freshness</th>
                  <th className="py-2.5 px-3 font-semibold">Source</th>
                  <th className="py-2.5 pl-3 font-semibold text-right">Last Verified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filtered.map((row) => {
                  const prov = getProvenanceLabel(row.stock_source);
                  return (
                    <tr
                      key={`${row.warehouse_code}-${row.sku ?? "default"}`}
                      className="hover:bg-[var(--bg-canvas)]/80 transition-colors"
                    >
                      <td className="py-3 pr-3 font-medium text-[var(--text-primary)]">
                        <span className="font-mono font-semibold">{row.warehouse_code}</span>
                        {row.warehouse_name && (
                          <span className="ml-1.5 text-[var(--text-secondary)] font-normal">
                            {row.warehouse_name}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-[var(--text-secondary)]">
                        {row.sku ?? "All SKUs"}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--text-primary)]">
                        {formatQuantity(row.physical)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--text-secondary)]">
                        {formatQuantity(row.reserved)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--text-secondary)]">
                        {formatQuantity(row.safety_buffer_qty)}
                      </td>
                      <td className="py-3 px-3 text-right font-bold tabular-nums text-[var(--brand-primary)]">
                        {formatQuantity(row.available_to_promise)}
                      </td>
                      <td className="py-3 px-3">
                        <StatusPill
                          label={row.is_stale ? "Stale" : "Fresh"}
                          tone={row.is_stale ? "warning" : "success"}
                        />
                      </td>
                      <td className="py-3 px-3">
                        <StatusPill label={prov.label} tone={prov.tone} showDot={false} />
                      </td>
                      <td className="py-3 pl-3 text-right font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {formatTimestamp(row.last_verified_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
