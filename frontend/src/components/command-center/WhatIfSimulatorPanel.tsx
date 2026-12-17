import { AlertTriangle, History, Play, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { isEndpointUnavailableError, NormalizedApiError } from "@/api/client";
import { simulateDisruption } from "@/api/plans";
import type { DisruptionRecord, SimulateDisruptionResponse } from "@/api/types";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { useToast } from "@/components/ui/toast";
import { formatQuantity, formatTimestamp, formatUsd } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface SimulationHistoryEntry {
  delayDays: number;
  timestamp: string;
  shortfallDelta: number;
  costDelta: number;
  newlyAtRiskCount: number;
}

interface WhatIfSimulatorPanelProps {
  disruption: DisruptionRecord | null;
  simulationResult: SimulateDisruptionResponse | null;
  onSimulationChange: (result: SimulateDisruptionResponse | null) => void;
}

export function WhatIfSimulatorPanel({
  disruption,
  simulationResult,
  onSimulationChange,
}: WhatIfSimulatorPanelProps) {
  const { notify } = useToast();
  const baselineDelay = disruption?.delay_days ?? 5;

  const [delayDays, setDelayDays] = useState<number>(baselineDelay);
  const [budgetCapInput, setBudgetCapInput] = useState<string>("");
  const [allowRelaxed, setAllowRelaxed] = useState<boolean>(false);

  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [lastSimulatedAt, setLastSimulatedAt] = useState<string | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [endpointUnavailable, setEndpointUnavailable] = useState<boolean>(false);
  const [history, setHistory] = useState<SimulationHistoryEntry[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef<number>(0);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    setDelayDays(disruption?.delay_days ?? 5);
    setSimError(null);
    setEndpointUnavailable(false);
    setLastSimulatedAt(null);
    setHistory([]);
    onSimulationChange(null);
  }, [disruption?.id, disruption?.delay_days, onSimulationChange]);

  const executeSimulation = useCallback(
    async (targetDelay: number, capStr: string, relaxed: boolean) => {
      if (!disruption || disruption.status === "NEEDS_CONFIRMATION") return;

      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;
      const requestSeq = ++seqRef.current;

      setIsSimulating(true);
      setSimError(null);
      setEndpointUnavailable(false);

      const parsedCap = capStr.trim() === "" ? null : Number(capStr.trim());

      try {
        const res = await simulateDisruption(
          disruption.id,
          {
            delay_days: targetDelay,
            budget_cap_usd: parsedCap !== null && !Number.isNaN(parsedCap) ? parsedCap : null,
            allow_relaxed: relaxed,
          },
          controller.signal,
        );

        if (requestSeq !== seqRef.current) return;

        const nowIso = new Date().toISOString();
        onSimulationChange(res);
        setLastSimulatedAt(nowIso);
        setHistory((prev) => [
          {
            delayDays: targetDelay,
            timestamp: nowIso,
            shortfallDelta: res.diff_from_baseline.shortfall_delta_boxes,
            costDelta: res.diff_from_baseline.min_feasible_cost_delta_usd,
            newlyAtRiskCount: res.diff_from_baseline.newly_at_risk_orders.length,
          },
          ...prev.slice(0, 4),
        ]);
      } catch (err) {
        if (controller.signal.aborted || requestSeq !== seqRef.current) return;

        if (isEndpointUnavailableError(err)) {
          setEndpointUnavailable(true);
          setSimError("POST /api/v1/disruptions/{id}/simulate is not yet implemented.");
          return;
        }
        const msg =
          err instanceof NormalizedApiError
            ? `${err.code}: ${err.message}`
            : err instanceof Error
              ? err.message
              : "Simulation failed.";
        setSimError(msg);
        notify({ tone: "error", title: "What-If Simulation Failed", description: msg });
      } finally {
        if (requestSeq === seqRef.current) {
          setIsSimulating(false);
        }
      }
    },
    [disruption, notify, onSimulationChange],
  );

  useEffect(() => {
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const handleSliderChange = (values: number[]) => {
    const next = values[0];
    setDelayDays(next);
    if (!disruption || disruption.status === "NEEDS_CONFIRMATION") return;

    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      void executeSimulation(next, budgetCapInput, allowRelaxed);
    }, 250);
  };

  const handleReset = () => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    if (abortRef.current) abortRef.current.abort();
    seqRef.current += 1;
    setIsSimulating(false);
    setDelayDays(baselineDelay);
    setBudgetCapInput("");
    setAllowRelaxed(false);
    setSimError(null);
    setEndpointUnavailable(false);
    setLastSimulatedAt(null);
    onSimulationChange(null);
  };

  const isDisabled = !disruption || disruption.status === "NEEDS_CONFIRMATION";
  const diff = simulationResult?.diff_from_baseline;

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#461921] text-[#FF4571]">
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle>What-If Delay Simulator</CardTitle>
            <StatusPill
              label="SIMULATED — NO OPERATIONAL CHANGES MADE"
              tone="warning"
              showDot={false}
            />
          </div>
          <CardDescription>
            Stateless sensitivity analysis (2–14 days). Compares simulated impact against baseline without mutating inventory or orders.
          </CardDescription>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isDisabled || (!simulationResult && delayDays === baselineDelay)}
            onClick={handleReset}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset to Baseline
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={isDisabled}
            isLoading={isSimulating}
            onClick={() => void executeSimulation(delayDays, budgetCapInput, allowRelaxed)}
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            Run Simulation
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isDisabled ? (
          <div className="py-6 text-center text-xs text-[#8A8384]">
            {disruption
              ? "Confirm the disruption fields first to unlock stateless What-If simulation."
              : "Ingest or select a disruption to run What-If delay simulations."}
          </div>
        ) : (
          <>
            <div className="space-y-4 rounded-xl border border-[#2D2929] bg-[#060606] p-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#FAF7F7]">
                    Simulated Delay Duration:{" "}
                    <strong className="font-mono text-[#FF4571]">{delayDays} days</strong>
                  </span>
                  <span className="text-[11px] text-[#B2ACAD] tabular-nums">
                    Baseline: {baselineDelay} days
                  </span>
                </div>
                <Slider
                  aria-label="Simulated delay days"
                  min={2}
                  max={14}
                  step={1}
                  value={[delayDays]}
                  onValueChange={handleSliderChange}
                />
                <div className="flex justify-between text-[10px] font-mono text-[#8A8384]">
                  <span>2d</span>
                  <span>5d</span>
                  <span>7d</span>
                  <span>10d</span>
                  <span>14d</span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-end">
                <div className="space-y-1.5">
                  <label htmlFor="sim-budget-cap" className="text-[11px] font-medium text-[#B2ACAD]">
                    Budget Cap (USD, Optional)
                  </label>
                  <Input
                    id="sim-budget-cap"
                    type="number"
                    min={0}
                    step={100}
                    placeholder="No cap"
                    value={budgetCapInput}
                    onChange={(e) => setBudgetCapInput(e.target.value)}
                  />
                </div>

                <div className="flex flex-col justify-between gap-1.5">
                  <label className="flex items-center gap-2 text-[11px] font-medium text-[#FAF7F7] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowRelaxed}
                      onChange={(e) => setAllowRelaxed(e.target.checked)}
                      className="accent-[#FF4571]"
                    />
                    Allow relaxed constraints
                  </label>
                  {lastSimulatedAt && (
                    <span className="text-[10px] font-mono text-[#8A8384]">
                      Last run: {formatTimestamp(lastSimulatedAt)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {endpointUnavailable && (
              <EndpointUnavailableState
                endpoint="POST /api/v1/disruptions/{id}/simulate"
                title="What-If Simulator Endpoint Not Yet Available"
                description="Live delay sensitivity deltas will render here once POST /api/v1/disruptions/{id}/simulate is wired on the backend."
                isUnavailable
                onRetry={() => void executeSimulation(delayDays, budgetCapInput, allowRelaxed)}
                isRetrying={isSimulating}
              />
            )}

            {simError && !endpointUnavailable && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-[#FF676F]/40 bg-[#FF676F]/10 px-3.5 py-2.5 text-xs text-[#FF676F]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{simError}</span>
              </div>
            )}

            {simulationResult && diff && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#2D2929] bg-[#060606]/70 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#B2ACAD]">
                      Shortfall Delta
                    </p>
                    <p
                      className={cn(
                        "mt-1 text-lg font-bold tabular-nums",
                        diff.shortfall_delta_boxes > 0 ? "text-[#FF676F]" : "text-[#61DF84]",
                      )}
                    >
                      {diff.shortfall_delta_boxes > 0 ? "+" : ""}
                      {formatQuantity(diff.shortfall_delta_boxes)}
                    </p>
                    <p className="mt-0.5 text-[10px] text-[#8A8384]">
                      Total: {formatQuantity(simulationResult.impact_summary.net_shortfall_boxes)}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#2D2929] bg-[#060606]/70 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#B2ACAD]">
                      Min Feasible Cost Delta
                    </p>
                    <p
                      className={cn(
                        "mt-1 text-lg font-bold tabular-nums",
                        diff.min_feasible_cost_delta_usd > 0 ? "text-[#B87414]" : "text-[#61DF84]",
                      )}
                    >
                      {diff.min_feasible_cost_delta_usd > 0 ? "+" : ""}
                      {formatUsd(diff.min_feasible_cost_delta_usd)}
                    </p>
                    <p className="mt-0.5 text-[10px] text-[#8A8384]">
                      {simulationResult.plans.length} simulated plan(s) feasible
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#2D2929] bg-[#060606]/70 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#B2ACAD]">
                      Protected Orders Delta
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-[#FAF7F7]">
                      {diff.protected_count_delta > 0 ? "+" : ""}
                      {diff.protected_count_delta} orders
                    </p>
                    <p className="mt-0.5 text-[10px] text-[#8A8384]">
                      Delay: {diff.original_delay_days}d → {diff.simulated_delay_days}d
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#2D2929] bg-[#060606]/70 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#B2ACAD]">
                      Newly At-Risk Orders
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-[#FF676F]">
                      {diff.newly_at_risk_orders.length}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-[#FAF7F7] truncate">
                      {diff.newly_at_risk_orders.length > 0
                        ? diff.newly_at_risk_orders.join(", ")
                        : "None"}
                    </p>
                  </div>
                </div>

                {history.length > 1 && (
                  <div className="rounded-xl border border-[#2D2929] bg-[#060606] px-3 py-2 text-[11px]">
                    <p className="flex items-center gap-1.5 font-medium text-[#B2ACAD]">
                      <History className="h-3 w-3 text-[#FF4571]" aria-hidden="true" />
                      Session Simulation History
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {history.map((h, i) => (
                        <span
                          key={`${h.timestamp}-${i}`}
                          className="rounded-md border border-[#2D2929] bg-[#1B1919] px-2 py-0.5 font-mono text-[10px] text-[#B2ACAD]"
                        >
                          {h.delayDays}d: {h.shortfallDelta >= 0 ? "+" : ""}
                          {h.shortfallDelta} boxes, {h.costDelta >= 0 ? "+" : ""}
                          {formatUsd(h.costDelta)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
