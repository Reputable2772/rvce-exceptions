import { ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { isEndpointUnavailableError } from "@/api/client";
import type { AuditLogEntry } from "@/api/types";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTimestamp } from "@/lib/formatters";

interface AuditTimelineTableProps {
  logs: AuditLogEntry[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}

const PAGE_SIZE = 10;

function formatActionLabel(action: string): string {
  return action
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function AuditTimelineTable({
  logs,
  isLoading,
  error,
  onRetry,
}: AuditTimelineTableProps) {
  const [search, setSearch] = useState("");
  const [entityFilter, setEntityFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const entityTypes = useMemo(() => {
    const set = new Set<string>();
    for (const l of logs ?? []) {
      set.add(l.entity_type);
    }
    return ["ALL", ...Array.from(set)];
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (logs ?? []).filter((l) => {
      if (entityFilter !== "ALL" && l.entity_type !== entityFilter) return false;
      if (!q) return true;
      return (
        l.id.toLowerCase().includes(q) ||
        l.actor.toLowerCase().includes(q) ||
        l.entity_id.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q)
      );
    });
  }, [logs, search, entityFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>Audit Timeline</CardTitle>
          <CardDescription>
            Append-only operational ledger of disruption intakes, confirmations, manager decisions, executions, and verifications.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-52">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <Input
              aria-label="Search audit logs"
              placeholder="Search actor, entity, action..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="h-8 pl-8 text-xs"
            />
          </div>
          <select
            aria-label="Filter by entity type"
            value={entityFilter}
            onChange={(e) => {
              setEntityFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 text-xs text-[var(--text-primary)]"
          >
            {entityTypes.map((et) => (
              <option key={et} value={et}>
                {et === "ALL" ? "All Entities" : et}
              </option>
            ))}
          </select>
        </div>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : error ? (
          <EndpointUnavailableState
            endpoint="GET /api/v1/audit-logs"
            title={
              isEndpointUnavailableError(error)
                ? "Audit Logs Endpoint Unavailable"
                : "Failed to Load Audit Timeline"
            }
            description="Operational audit history will appear once GET /api/v1/audit-logs is implemented on the backend."
            isUnavailable={isEndpointUnavailableError(error)}
            errorMessage={error instanceof Error ? error.message : undefined}
            onRetry={onRetry}
          />
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            No audit log entries match your current filters.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase text-[var(--text-muted)]">
                    <th className="py-2 pr-2 w-6" />
                    <th className="py-2 px-2 font-semibold">Timestamp</th>
                    <th className="py-2 px-2 font-semibold">Actor</th>
                    <th className="py-2 px-2 font-semibold">Entity</th>
                    <th className="py-2 px-2 font-semibold">Action</th>
                    <th className="py-2 pl-2 font-semibold text-right">Audit ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {paginated.map((entry) => {
                    const isExpanded = expandedId === entry.id;
                    return (
                      <Fragment key={entry.id}>
                        <tr
                          onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                          className="cursor-pointer hover:bg-[var(--bg-canvas)] transition-colors"
                        >
                          <td className="py-2.5 pr-2 text-[var(--text-muted)]">
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </td>
                          <td className="py-2.5 px-2 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                            {formatTimestamp(entry.created_at)}
                          </td>
                          <td className="py-2.5 px-2 font-medium text-[var(--text-primary)]">{entry.actor}</td>
                          <td className="py-2.5 px-2">
                            <StatusPill label={entry.entity_type} tone="neutral" showDot={false} />
                            <span className="ml-2 font-mono text-[11px] text-[var(--text-primary)]">
                              {entry.entity_id}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-[var(--brand-primary)] font-semibold">
                            {formatActionLabel(entry.action)}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-mono text-[11px] text-[var(--text-muted)]">
                            {entry.id}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-[var(--bg-canvas)]">
                            <td colSpan={6} className="px-4 py-3">
                              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-[11px]">
                                <div>
                                  <p className="mb-1 font-semibold text-[var(--text-secondary)]">Previous State</p>
                                  <pre className="max-h-40 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5 font-mono text-[10px] text-[var(--text-secondary)]">
                                    {JSON.stringify(entry.previous_state, null, 2)}
                                  </pre>
                                </div>
                                <div>
                                  <p className="mb-1 font-semibold text-[var(--brand-primary)]">New State</p>
                                  <pre className="max-h-40 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5 font-mono text-[10px] text-[var(--text-primary)]">
                                    {JSON.stringify(entry.new_state, null, 2)}
                                  </pre>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-secondary)]">
                <span>
                  Showing {(currentPage - 1) * PAGE_SIZE + 1}–
                  {Math.min(currentPage * PAGE_SIZE, filtered.length)} of {filtered.length} entries
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={currentPage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Prev
                  </Button>
                  <span className="px-2 font-mono text-[11px]">
                    {currentPage} / {totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
