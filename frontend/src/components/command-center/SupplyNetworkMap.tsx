import { Box, Compass, MapPin, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { useMemo, useState } from "react";
import type {
  AffectedOrder,
  BlastRadiusGraph,
  NetworkInventoryItem,
  SupplierSummary,
} from "@/api/types";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const CITY_COORDINATES: Record<string, { lat: number; lng: number }> = {
  "scranton, pa": { lat: 41.409, lng: -75.6624 },
  "stamford, ct": { lat: 41.0534, lng: -73.5387 },
  "nashua, nh": { lat: 42.7654, lng: -71.4676 },
  "new york, ny": { lat: 40.7128, lng: -74.006 },
  "chicago, il": { lat: 41.8781, lng: -87.6298 },
  "dallas, tx": { lat: 32.7767, lng: -96.797 },
};

/**
 * Frontend fallback coordinates used when the backend API omits lat/lng or city fields.
 * Clearly badged as "Demo Locations (Mock)" in the UI.
 */
const MOCK_ENTITY_COORDINATES: Record<string, { lat: number; lng: number; city: string }> = {
  "WH-SCR": { lat: 41.409, lng: -75.6624, city: "Scranton, PA" },
  "WH-STM": { lat: 41.0534, lng: -73.5387, city: "Stamford, CT" },
  "WH-NSH": { lat: 42.7654, lng: -71.4676, city: "Nashua, NH" },
  "SUP-01": { lat: 42.1292, lng: -80.0851, city: "Erie, PA" },
  "SUP-02": { lat: 39.9612, lng: -82.9988, city: "Columbus, OH" },
  "SUP-03": { lat: 43.0731, lng: -76.1474, city: "Syracuse, NY" },
  "SUP-04": { lat: 42.7742, lng: -73.7001, city: "Cohoes, NY" },
  "SUP-05": { lat: 40.4406, lng: -79.9959, city: "Pittsburgh, PA" },
  "ORD-8801": { lat: 41.52, lng: -75.55, city: "Lackawanna, PA" },
  "ORD-8802": { lat: 41.32, lng: -75.78, city: "Scranton West, PA" },
  "ORD-8803": { lat: 41.2459, lng: -75.8813, city: "Wilkes-Barre, PA" },
  "ORD-8804": { lat: 41.4198, lng: -75.6324, city: "Dunmore, PA" },
};

interface GeoEntity {
  id: string;
  label: string;
  city?: string;
  kind: "SUPPLIER" | "WAREHOUSE" | "CUSTOMER_ORDER";
  status: string;
  lat: number;
  lng: number;
  isMocked: boolean;
}

interface SupplyNetworkMapProps {
  warehouses?: NetworkInventoryItem[];
  suppliers?: SupplierSummary[];
  orders?: AffectedOrder[];
  graph?: BlastRadiusGraph | null;
  selectedNodeId?: string | null;
  onSelectNodeId?: (id: string) => void;
}

function extractCoordinates(
  id: string,
  record: Record<string, unknown>,
): { lat: number; lng: number; isMocked: boolean; city?: string } | null {
  const lat = record.latitude ?? record.lat;
  const lng = record.longitude ?? record.lng;
  if (typeof lat === "number" && typeof lng === "number" && !Number.isNaN(lat) && !Number.isNaN(lng)) {
    return { lat, lng, isMocked: false };
  }
  const cityRaw = record.city ?? record.location;
  if (typeof cityRaw === "string") {
    const match = CITY_COORDINATES[cityRaw.trim().toLowerCase()];
    if (match) return { ...match, isMocked: false, city: cityRaw };
  }
  const mock = MOCK_ENTITY_COORDINATES[id];
  if (mock) {
    return { lat: mock.lat, lng: mock.lng, isMocked: true, city: mock.city };
  }
  return null;
}

function getRouteColor(status: string): string {
  const s = status.toUpperCase();
  if (s === "SAFE" || s === "PROTECTED" || s === "ON_TRACK") return "#0FA879";
  if (s === "DELAYED") return "#F2A23A";
  if (s === "AT_RISK" || s === "DISRUPTED" || s === "SHORTAGE" || s === "NEWLY_AT_RISK") {
    return "#F05265";
  }
  return "#0877D1";
}

export function SupplyNetworkMap({
  warehouses = [],
  suppliers = [],
  orders = [],
  graph,
  selectedNodeId,
  onSelectNodeId,
}: SupplyNetworkMapProps) {
  const [zoom, setZoom] = useState(1);
  const [tilted3d, setTilted3d] = useState(false);

  const nodeStatusMap = useMemo(
    () => new Map((graph?.nodes ?? []).map((n) => [n.id, n.status])),
    [graph],
  );

  const geoEntities = useMemo(() => {
    const seen = new Set<string>();
    const list: GeoEntity[] = [];

    for (const w of warehouses) {
      if (seen.has(w.warehouse_code)) continue;
      const coords = extractCoordinates(
        w.warehouse_code,
        w as unknown as Record<string, unknown>,
      );
      if (coords) {
        seen.add(w.warehouse_code);
        list.push({
          id: w.warehouse_code,
          label: w.warehouse_name ?? w.warehouse_code,
          kind: "WAREHOUSE",
          status: nodeStatusMap.get(w.warehouse_code) ?? (w.is_stale ? "DELAYED" : "NORMAL"),
          ...coords,
        });
      }
    }

    for (const s of suppliers) {
      if (seen.has(s.code)) continue;
      const coords = extractCoordinates(s.code, s as unknown as Record<string, unknown>);
      if (coords) {
        seen.add(s.code);
        list.push({
          id: s.code,
          label: s.name,
          kind: "SUPPLIER",
          status: nodeStatusMap.get(s.code) ?? "NORMAL",
          ...coords,
        });
      }
    }

    for (const o of orders) {
      if (seen.has(o.order_number)) continue;
      const coords = extractCoordinates(o.order_number, o as unknown as Record<string, unknown>);
      if (coords) {
        seen.add(o.order_number);
        list.push({
          id: o.order_number,
          label: o.customer_name,
          kind: "CUSTOMER_ORDER",
          status: nodeStatusMap.get(o.order_number) ?? o.risk_status ?? o.status ?? "ON_TRACK",
          ...coords,
        });
      }
    }

    return list;
  }, [warehouses, suppliers, orders, nodeStatusMap]);

  const usingMockLocations = geoEntities.some((g) => g.isMocked);
  const geoMap = useMemo(() => new Map(geoEntities.map((g) => [g.id, g])), [geoEntities]);

  const linkedRoutes = useMemo(() => {
    if (graph && graph.edges.length > 0) {
      // Collapse multi-hop supplier -> PO -> SKU -> WH into geo-drawable links if intermediate nodes lack coords
      const directRoutes: Array<{ id: string; from: GeoEntity; to: GeoEntity; color: string }> = [];
      graph.edges.forEach((e, idx) => {
        const from = geoMap.get(e.source);
        const to = geoMap.get(e.target);
        if (from && to) {
          directRoutes.push({
            id: `${e.source}-${e.target}-${idx}`,
            from,
            to,
            color: getRouteColor(to.status || from.status),
          });
        }
      });

      // Also bridge SUP -> WH when connected via PO/SKU in the graph
      const supplierNodes = graph.nodes.filter((n) => n.type === "SUPPLIER");
      const warehouseNodes = graph.nodes.filter((n) => n.type === "WAREHOUSE");
      if (directRoutes.length > 0 || (supplierNodes.length > 0 && warehouseNodes.length > 0)) {
        for (const s of supplierNodes) {
          for (const w of warehouseNodes) {
            const from = geoMap.get(s.id);
            const to = geoMap.get(w.id);
            if (from && to) {
              directRoutes.push({
                id: `bridge-${s.id}-${w.id}`,
                from,
                to,
                color: getRouteColor(s.status),
              });
            }
          }
        }
      }
      return directRoutes;
    }

    // Default inter-hub lines when overview warehouses are loaded before a disruption is selected
    const scr = geoMap.get("WH-SCR");
    const stm = geoMap.get("WH-STM");
    const nsh = geoMap.get("WH-NSH");
    const defaults: Array<{ id: string; from: GeoEntity; to: GeoEntity; color: string }> = [];
    if (stm && scr) defaults.push({ id: "lane-stm-scr", from: stm, to: scr, color: "#0877D1" });
    if (nsh && scr) defaults.push({ id: "lane-nsh-scr", from: nsh, to: scr, color: "#0877D1" });
    return defaults;
  }, [graph, geoMap]);

  const projectedPoints = useMemo(() => {
    if (geoEntities.length === 0) return new Map<string, { x: number; y: number }>();
    const lats = geoEntities.map((g) => g.lat);
    const lngs = geoEntities.map((g) => g.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const latSpan = Math.max(0.5, maxLat - minLat);
    const lngSpan = Math.max(0.5, maxLng - minLng);

    const map = new Map<string, { x: number; y: number }>();
    for (const g of geoEntities) {
      const x = 90 + ((g.lng - minLng) / lngSpan) * 620;
      const y = 240 - ((g.lat - minLat) / latSpan) * 180;
      map.set(g.id, { x, y });
    }
    return map;
  }, [geoEntities]);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E4F1FF] text-[#0877D1]">
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle>Supply Network Map</CardTitle>
            {geoEntities.length > 0 && (
              <StatusPill
                label={
                  usingMockLocations
                    ? `${geoEntities.length} Nodes (Mock Locations)`
                    : `${geoEntities.length} Geo Nodes`
                }
                tone={usingMockLocations ? "warning" : "primary"}
                showDot={false}
              />
            )}
          </div>
          <CardDescription>
            Geographic visualization of suppliers, warehouses, and customers linked by backend relationships.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Zoom out map"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
            disabled={geoEntities.length === 0}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Zoom in map"
            onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
            disabled={geoEntities.length === 0}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setZoom(1)}
            disabled={geoEntities.length === 0}
          >
            <Maximize2 className="h-3 w-3" aria-hidden="true" />
            Fit view
          </Button>
          <Button
            type="button"
            variant={tilted3d ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTilted3d((t) => !t)}
            disabled={geoEntities.length === 0}
          >
            <Box className="h-3 w-3" aria-hidden="true" />
            3D View
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        {geoEntities.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#DCE6F2] bg-[#F8FBFF] px-6 py-10 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#DCE6F2] bg-white text-[#8798AD] shadow-2xs">
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </div>
            <p className="mt-3 text-xs font-semibold text-[#102747]">Waiting for network entities</p>
            <p className="mt-1 max-w-md text-[11px] text-[#5F7390]">
              Connect to the backend overview endpoint to plot warehouses, suppliers, and customer nodes.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#DCE6F2] bg-[#F8FBFF]">
            <div
              className="transition-transform duration-300 ease-out"
              style={{
                transform: tilted3d
                  ? `perspective(950px) rotateX(22deg) scale(${zoom})`
                  : `scale(${zoom})`,
                transformOrigin: "center center",
              }}
            >
              <svg viewBox="0 0 800 300" className="h-[260px] sm:h-[300px] w-full">
                <defs>
                  <pattern id="map-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                    <path
                      d="M 40 0 L 0 0 0 40"
                      fill="none"
                      stroke="#DCE6F2"
                      strokeWidth="0.75"
                    />
                  </pattern>
                </defs>
                <rect width="800" height="300" fill="url(#map-grid)" />

                {linkedRoutes.map((r) => {
                  const p1 = projectedPoints.get(r.from.id);
                  const p2 = projectedPoints.get(r.to.id);
                  if (!p1 || !p2) return null;
                  const cx = (p1.x + p2.x) / 2;
                  const cy = Math.min(p1.y, p2.y) - 35;
                  return (
                    <path
                      key={r.id}
                      d={`M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`}
                      fill="none"
                      stroke={r.color}
                      strokeWidth={2}
                      className="dm-traced-edge"
                    />
                  );
                })}

                {geoEntities.map((g) => {
                  const pt = projectedPoints.get(g.id);
                  if (!pt) return null;
                  const color = getRouteColor(g.status);
                  const isSelected = selectedNodeId === g.id;
                  return (
                    <g
                      key={g.id}
                      transform={`translate(${pt.x}, ${pt.y})`}
                      onClick={() => onSelectNodeId?.(g.id)}
                      className="cursor-pointer"
                    >
                      <circle
                        r={isSelected ? 11 : 8}
                        fill="#FFFFFF"
                        stroke={color}
                        strokeWidth={isSelected ? 3 : 2.5}
                      />
                      <circle r={3.5} fill={color} />
                      <text
                        y={-12}
                        textAnchor="middle"
                        className="fill-[#102747] text-[10px] font-semibold"
                      >
                        {g.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE6F2] bg-white px-4 py-2 text-[10px] text-[#5F7390]">
              <div className="flex items-center gap-3">
                <span className={cn("inline-flex items-center gap-1")}>
                  <span className="h-2 w-2 rounded-full bg-[#0FA879]" /> Protected
                </span>
                <span className={cn("inline-flex items-center gap-1")}>
                  <span className="h-2 w-2 rounded-full bg-[#F2A23A]" /> Delayed
                </span>
                <span className={cn("inline-flex items-center gap-1")}>
                  <span className="h-2 w-2 rounded-full bg-[#F05265]" /> At Risk
                </span>
              </div>
              <span>Click any marker to inspect node details</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
