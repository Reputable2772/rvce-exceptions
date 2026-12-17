import { AlertTriangle, Leaf, PackageCheck, TrendingUp, Truck } from "lucide-react";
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
import { formatQuantity, formatUsd } from "@/lib/formatters";

export function PlanningIntelligencePanel() {
  const [forecastSku, setForecastSku] = useState("SKU-A4-WHT");
  const [forecastWarehouse, setForecastWarehouse] = useState("WH-SCR");
  const [selectedShipmentCode, setSelectedShipmentCode] = useState<string | null>(null);

  const tracking = useTrackingShipmentsQuery();
  const forecast = useDemandForecastQuery(forecastSku, forecastWarehouse, 28);
  const shortages = useShortagePredictionsQuery(28);
  const restock = useRestockRecommendationsQuery(28);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E5F2FC] text-[#1769AA]">
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle>Proactive Planning &amp; Tracking Intelligence</CardTitle>
            <StatusPill label="Read-Only Advisory" tone="primary" showDot={false} />
          </div>
          <CardDescription>
            Live shipment tracking, weighted demand forecasting, shortage predictions, and advisory restock recommendations.
          </CardDescription>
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
              <p className="py-6 text-center text-xs text-[#8290A3]">No active shipments found.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {tracking.data.shipments.map((shp) => (
                  <div
                    key={shp.shipment_code}
                    className="rounded-xl border border-[#DCE4EE] bg-[#F4F7FB] p-3 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#172338]">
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
                    <p className="text-[11px] text-[#52627A]">
                      {shp.supplier_name} → {shp.warehouse_code} ({formatQuantity(shp.quantity)})
                    </p>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] text-[#8290A3]">
                        <span>{shp.carrier}</span>
                        <span className="tabular-nums">{shp.progress_pct}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#DCE4EE]">
                        <div
                          className="h-full rounded-full bg-[#1769AA]"
                          style={{ width: `${Math.min(100, Math.max(0, shp.progress_pct))}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[10px] text-[#8290A3]">
                        {shp.telemetry_events_count} telemetry event{shp.telemetry_events_count === 1 ? "" : "s"}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[11px] text-[#1769AA]"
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
                className="h-8 rounded-lg border border-[#DCE4EE] bg-white px-2.5 text-xs text-[#172338]"
              >
                <option value="SKU-A4-WHT">SKU-A4-WHT</option>
                <option value="SKU-LTR-GLS">SKU-LTR-GLS</option>
                <option value="SKU-LGL-CRM">SKU-LGL-CRM</option>
              </select>
              <select
                aria-label="Forecast Warehouse"
                value={forecastWarehouse}
                onChange={(e) => setForecastWarehouse(e.target.value)}
                className="h-8 rounded-lg border border-[#DCE4EE] bg-white px-2.5 text-xs text-[#172338]"
              >
                <option value="WH-SCR">WH-SCR (Scranton)</option>
                <option value="WH-STM">WH-STM (Stamford)</option>
                <option value="WH-NSH">WH-NSH (Nashua)</option>
              </select>
              {forecast.data && (
                <StatusPill
                  label={`${forecast.data.trend.direction} (${Math.round(forecast.data.confidence * 100)}% conf)`}
                  tone="primary"
                  showDot={false}
                />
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
                      dataKey="predicted_units"
                      name="Predicted Demand (boxes)"
                      stroke="#1769AA"
                      fill="#1769AA"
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
              <p className="py-6 text-center text-xs text-[#8290A3]">No shortage predictions returned.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {shortages.data.predictions.map((p) => (
                  <div
                    key={`${p.warehouse_code}-${p.sku}`}
                    className="rounded-xl border border-[#DCE4EE] bg-[#F4F7FB] p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#172338]">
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
                    <p className="text-[11px] text-[#52627A] tabular-nums">
                      Projected shortage:{" "}
                      <strong className="text-[#E45B6B]">
                        {formatQuantity(p.projected_shortage_units)}
                      </strong>{" "}
                      • {p.days_of_supply.toFixed(1)} days of supply
                    </p>
                    {p.projected_stockout_date && (
                      <p className="text-[10px] text-[#8290A3]">
                        Stockout ETA: {p.projected_stockout_date}
                      </p>
                    )}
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
              <p className="py-6 text-center text-xs text-[#8290A3]">
                No restock recommendations required for current stock levels.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#159B72]/25 bg-[#159B72]/8 px-3.5 py-2 text-xs text-[#172338]">
                  <Leaf className="h-4 w-4 text-[#159B72]" aria-hidden="true" />
                  <span>
                    SDG-12 Waste Avoided:{" "}
                    <strong>{formatQuantity(restock.data.summary.estimated_waste_avoided_units)}</strong>
                  </span>
                  <span>•</span>
                  <span>
                    SDG-13 Est. CO₂: <strong>{restock.data.summary.estimated_co2_kg} kg</strong>
                  </span>
                  <span>•</span>
                  <span>
                    Total Est. Cost:{" "}
                    <strong>{formatUsd(restock.data.summary.total_estimated_cost_usd)}</strong>
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {restock.data.recommendations.map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-xl border border-[#DCE4EE] bg-[#F4F7FB] p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#172338]">
                          {rec.strategy.replace(/_/g, " ")}
                        </span>
                        <StatusPill label={formatUsd(rec.estimated_cost_usd)} tone="primary" showDot={false} />
                      </div>
                      <p className="text-[11px] text-[#52627A]">{rec.rationale}</p>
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
