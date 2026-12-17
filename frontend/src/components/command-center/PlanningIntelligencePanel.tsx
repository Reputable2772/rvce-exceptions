import { AlertTriangle, Leaf, PackageCheck, ShieldCheck, TrendingUp, Truck } from "lucide-react";
import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { isEndpointUnavailableError } from "@/api/client";
import {
  useDemandForecastQuery,
  useRestockRecommendationsQuery,
  useShortagePredictionsQuery,
  useTrackingShipmentsQuery,
} from "@/api/planning";
import { ShipmentTimelineDrawer } from "@/components/command-center/ShipmentTimelineDrawer";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatQuantity, formatTimestamp, formatUsd } from "@/lib/formatters";

export function PlanningIntelligencePanel() {
  const [forecastSku, setForecastSku] = useState("SKU-A4-WHT");
  const [forecastWarehouse, setForecastWarehouse] = useState("WH-SCR");
  const [horizonDays, setHorizonDays] = useState<14 | 28 | 56>(28);
  const [selectedShipmentCode, setSelectedShipmentCode] = useState<string | null>(null);

  const tracking = useTrackingShipmentsQuery();
  const forecast = useDemandForecastQuery(forecastSku, forecastWarehouse, horizonDays);
  const shortages = useShortagePredictionsQuery(horizonDays);
  const restock = useRestockRecommendationsQuery(horizonDays);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#461921] text-[#FF4571]">
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle>Proactive Planning &amp; Tracking Intelligence</CardTitle>
            <StatusPill label="Read-Only Advisory" tone="primary" showDot={false} />
          </div>
          <CardDescription>
            Live shipment tracking, weighted demand forecasting, shortage predictions, and advisory restock recommendations.
          </CardDescription>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <label htmlFor="planning-horizon-select" className="text-[11px] font-medium text-[#B2ACAD]">
            Horizon:
          </label>
          <select
            id="planning-horizon-select"
            aria-label="Planning horizon days"
            value={horizonDays}
            onChange={(e) => setHorizonDays(Number(e.target.value) as 14 | 28 | 56)}
            className="h-8 rounded-lg border border-[#2D2929] bg-[#1B1919] px-2.5 text-xs font-medium text-[#FAF7F7]"
          >
            <option value={14}>14 days</option>
            <option value={28}>28 days</option>
            <option value={56}>56 days</option>
          </select>
        </div>
      </CardHeader>

      <CardContent>
        <Tabs defaultValue="tracking">
          <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4">
            <TabsTrigger value="tracking">
              <Truck className="h-3 w-3" aria-hidden="true" />
              Shipments
            </TabsTrigger>
            <TabsTrigger value="forecast">
              <TrendingUp className="h-3 w-3" aria-hidden="true" />
              Demand Forecast
            </TabsTrigger>
            <TabsTrigger value="shortages">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              Shortage Risk
            </TabsTrigger>
            <TabsTrigger value="restock">
              <PackageCheck className="h-3 w-3" aria-hidden="true" />
              Restock &amp; SDG
            </TabsTrigger>
          </TabsList>

          {/* 1. Shipment Tracking */}
          <TabsContent value="tracking" className="mt-4">
            {tracking.isLoading ? (
              <Skeleton className="h-36 w-full" />
            ) : tracking.error ? (
              <EndpointUnavailableState
                endpoint="GET /api/v1/tracking/shipments"
                title="Shipment Tracking Unavailable"
                description="Live shipment progress will render once GET /api/v1/tracking/shipments is reachable."
                isUnavailable={isEndpointUnavailableError(tracking.error)}
                errorMessage={tracking.error instanceof Error ? tracking.error.message : undefined}
                onRetry={() => void tracking.refetch()}
              />
            ) : !tracking.data || tracking.data.shipments.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#8A8384]">No active shipments found.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {tracking.data.shipments.map((shp) => (
                  <div
                    key={shp.shipment_code}
                    className="rounded-xl border border-[#2D2929] bg-[#060606] p-3 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#FAF7F7]">
                        {shp.shipment_code} • {shp.po_number}
                      </span>
                      <StatusPill
                        label={shp.health}
                        tone={
                          shp.health === "ON_TRACK" || shp.health === "ARRIVED"
                            ? "success"
                            : shp.health === "DELAYED"
                              ? "warning"
                              : "critical"
                        }
                      />
                    </div>
                    <p className="text-[11px] text-[#B2ACAD]">
                      {shp.supplier_name ?? shp.supplier_code ?? "Supplier"} → {shp.warehouse_code} ({formatQuantity(shp.quantity)})
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-[#B2ACAD]">
                      <span>ETA: <strong className="font-mono text-[#FAF7F7]">{shp.expected_arrival}</strong></span>
                      {shp.delay_days > 0 && (
                        <span className="font-semibold text-[#FFC047]">+{shp.delay_days}d delay</span>
                      )}
                      {shp.event_source === "SIMULATED" && (
                        <span className="rounded bg-[#232020] px-1.5 py-0.5 font-medium text-[#FF4571]">
                          Simulated Telemetry
                        </span>
                      )}
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] text-[#8A8384]">
                        <span>{shp.carrier}</span>
                        <span className="tabular-nums">{shp.progress_pct}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#DCE4EE]">
                        <div
                          className="h-full rounded-full bg-[#FF4571]"
                          style={{ width: `${Math.min(100, Math.max(0, shp.progress_pct))}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[10px] text-[#8A8384]">
                        {shp.telemetry_events_count} event{shp.telemetry_events_count === 1 ? "" : "s"}
                        {shp.last_event_at ? ` • ${formatTimestamp(shp.last_event_at)}` : ""}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[11px] text-[#FF4571]"
                        onClick={() => setSelectedShipmentCode(shp.shipment_code)}
                      >
                        View Timeline
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* 2. Demand Forecast */}
          <TabsContent value="forecast" className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Forecast SKU"
                value={forecastSku}
                onChange={(e) => setForecastSku(e.target.value)}
                className="h-8 rounded-lg border border-[#2D2929] bg-[#1B1919] px-2.5 text-xs text-[#FAF7F7]"
              >
                <option value="SKU-A4-WHT">SKU-A4-WHT</option>
                <option value="SKU-LTR-GLS">SKU-LTR-GLS</option>
                <option value="SKU-LGL-CRM">SKU-LGL-CRM</option>
              </select>
              <select
                aria-label="Forecast Warehouse"
                value={forecastWarehouse}
                onChange={(e) => setForecastWarehouse(e.target.value)}
                className="h-8 rounded-lg border border-[#2D2929] bg-[#1B1919] px-2.5 text-xs text-[#FAF7F7]"
              >
                <option value="WH-SCR">WH-SCR (Scranton)</option>
                <option value="WH-STM">WH-STM (Stamford)</option>
                <option value="WH-NSH">WH-NSH (Nashua)</option>
              </select>
              {forecast.data && (
                <>
                  <StatusPill
                    label={`${forecast.data.trend.direction} (${Math.round(forecast.data.confidence * 100)}% conf)`}
                    tone="primary"
                    showDot={false}
                  />
                  <span className="rounded-md border border-[#2D2929] bg-[#232020] px-2 py-1 text-[11px] font-medium text-[#FAF7F7] tabular-nums">
                    {forecast.data.horizon_days}d Total:{" "}
                    <strong>{formatQuantity(forecast.data.summary.forecast_total_units)}</strong>
                  </span>
                </>
              )}
            </div>

            {forecast.isLoading ? (
              <Skeleton className="h-52 w-full" />
            ) : forecast.error ? (
              <EndpointUnavailableState
                endpoint="GET /api/v1/forecasts/demand"
                title="Demand Forecast Unavailable"
                description="Weekly demand forecast points will render once GET /api/v1/forecasts/demand is reachable."
                isUnavailable={isEndpointUnavailableError(forecast.error)}
                errorMessage={forecast.error instanceof Error ? forecast.error.message : undefined}
                onRetry={() => void forecast.refetch()}
              />
            ) : forecast.data ? (
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={forecast.data.points} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="#E6EBF2" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="week_start" stroke="#52627A" fontSize={11} />
                    <YAxis stroke="#52627A" fontSize={11} />
                    <RechartsTooltip
                      contentStyle={{
                        backgroundColor: "#FFFFFF",
                        borderColor: "#DCE4EE",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="upper_bound_units"
                      name="Upper Bound (boxes)"
                      stroke="#A8B3C2"
                      fill="#E5F2FC"
                    />
                    <Area
                      type="monotone"
                      dataKey="lower_bound_units"
                      name="Lower Bound (boxes)"
                      stroke="#8798AD"
                      fill="#FFFFFF"
                      fillOpacity={0.35}
                    />
                    <Area
                      type="monotone"
                      dataKey="predicted_units"
                      name="Predicted Demand (boxes)"
                      stroke="#FF4571"
                      fill="#FF4571"
                      fillOpacity={0.2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : null}
          </TabsContent>

          {/* 3. Shortage Predictions */}
          <TabsContent value="shortages" className="mt-4">
            {shortages.isLoading ? (
              <Skeleton className="h-36 w-full" />
            ) : shortages.error ? (
              <EndpointUnavailableState
                endpoint="GET /api/v1/shortage-predictions"
                title="Shortage Predictions Unavailable"
                description="Stockout projections will render once GET /api/v1/shortage-predictions is reachable."
                isUnavailable={isEndpointUnavailableError(shortages.error)}
                errorMessage={shortages.error instanceof Error ? shortages.error.message : undefined}
                onRetry={() => void shortages.refetch()}
              />
            ) : !shortages.data || shortages.data.predictions.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#8A8384]">No shortage predictions returned.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {shortages.data.predictions.map((p) => (
                  <div
                    key={`${p.warehouse_code}-${p.sku}`}
                    className="rounded-xl border border-[#2D2929] bg-[#060606] p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#FAF7F7]">
                        {p.warehouse_code} • {p.sku}
                      </span>
                      <StatusPill
                        label={p.risk_level}
                        tone={
                          p.risk_level === "CRITICAL" || p.risk_level === "HIGH"
                            ? "critical"
                            : p.risk_level === "MEDIUM"
                              ? "warning"
                              : "success"
                        }
                      />
                    </div>
                    <p className="text-[11px] text-[#B2ACAD] tabular-nums">
                      Projected shortage:{" "}
                      <strong className="text-[#FF676F]">
                        {formatQuantity(p.projected_shortage_units)}
                      </strong>{" "}
                      • {p.days_of_supply.toFixed(1)} days of supply
                    </p>
                    <p className="text-[10px] text-[#8A8384]">
                      {p.projected_stockout_date
                        ? `Stockout ETA: ${p.projected_stockout_date}`
                        : `No stockout within ${shortages.data.horizon_days}d horizon`}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* 4. Restock Recommendations & SDG */}
          <TabsContent value="restock" className="mt-4 space-y-3">
            {restock.isLoading ? (
              <Skeleton className="h-36 w-full" />
            ) : restock.error ? (
              <EndpointUnavailableState
                endpoint="GET /api/v1/restock-recommendations"
                title="Restock Recommendations Unavailable"
                description="Advisory restock and SDG impact metrics will render once GET /api/v1/restock-recommendations is reachable."
                isUnavailable={isEndpointUnavailableError(restock.error)}
                errorMessage={restock.error instanceof Error ? restock.error.message : undefined}
                onRetry={() => void restock.refetch()}
              />
            ) : !restock.data || restock.data.recommendations.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#8A8384]">
                No restock recommendations required for current stock levels.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#61DF84]/30 bg-[#61DF84]/8 px-3.5 py-2.5 text-xs text-[#FAF7F7]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1.5">
                      <Leaf className="h-4 w-4 text-[#61DF84]" aria-hidden="true" />
                      <span>
                        SDG 12 Estimated Waste Avoided:{" "}
                        <strong>{formatQuantity(restock.data.summary.estimated_waste_avoided_units)}</strong>
                      </span>
                    </span>
                    <span>•</span>
                    <span>
                      SDG 13 Estimated CO₂:{" "}
                      <strong>{restock.data.summary.estimated_co2_kg} kg</strong>
                    </span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#FF4571]" aria-hidden="true" />
                      SDG 9 Recovery Resilience:{" "}
                      <strong>{restock.data.recommendations.length} Advisory Plan(s)</strong>
                    </span>
                  </div>
                  <span className="text-[10px] font-medium text-[#B2ACAD]">
                    Advisory estimates only (not measured telemetry) • {restock.data.horizon_days}d horizon
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {restock.data.recommendations.map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-xl border border-[#2D2929] bg-[#232020] p-3.5 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-[#FAF7F7]">{rec.sku}</span>
                            <span className="text-[#B2ACAD]">•</span>
                            <span className="font-mono font-semibold text-[#FF4571]">
                              {rec.warehouse_code}
                            </span>
                            {rec.warehouse_name && (
                              <span className="text-[11px] text-[#B2ACAD]">
                                ({rec.warehouse_name})
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] font-semibold text-[#B2ACAD]">
                            {rec.strategy.replace(/_/g, " ")}
                            {rec.source_warehouse_code
                              ? ` • From ${rec.source_warehouse_code}`
                              : rec.supplier_code
                                ? ` • ${rec.supplier_name ?? rec.supplier_code}`
                                : ""}
                          </p>
                        </div>
                        <StatusPill
                          label={
                            rec.estimated_cost_usd !== undefined
                              ? formatUsd(rec.estimated_cost_usd)
                              : "Cost N/A"
                          }
                          tone="primary"
                          showDot={false}
                        />
                      </div>

                      <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-[#2D2929] bg-[#1B1919] px-3 py-2">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#B2ACAD]">
                            Recommended Quantity
                          </p>
                          <p className="text-base font-bold tabular-nums text-[#FF4571]">
                            {typeof rec.recommended_order_qty === "number"
                              ? formatQuantity(rec.recommended_order_qty)
                              : "Unavailable"}
                          </p>
                        </div>
                        <div className="text-right text-[10px] text-[#B2ACAD]">
                          <p className="font-mono">{restock.data.horizon_days}d horizon</p>
                          {typeof rec.projected_shortage_units === "number" && (
                            <p>
                              Shortage covered:{" "}
                              <strong className="text-[#61DF84]">
                                {formatQuantity(rec.projected_shortage_units)}
                              </strong>
                            </p>
                          )}
                          {rec.expected_delivery_date && (
                            <p>ETA: {rec.expected_delivery_date}</p>
                          )}
                        </div>
                      </div>

                      <p className="text-[11px] leading-relaxed text-[#B2ACAD]">
                        {rec.rationale || "No rationale provided."}
                      </p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </TabsContent>
        </Tabs>
      </CardContent>
      <ShipmentTimelineDrawer
        shipmentCode={selectedShipmentCode}
        onClose={() => setSelectedShipmentCode(null)}
      />
    </Card>
  );
}
