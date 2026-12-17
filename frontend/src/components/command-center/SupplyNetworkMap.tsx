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

/**
 * Small real-coordinate lookup used ONLY when the backend returns a city/location string
 * without explicit lat/lng coordinates. Never used to guess locations from entity IDs.
 */
const CITY_COORDINATES: Record<string, { lat: number; lng: number }> = {
  "scranton, pa": { lat: 41.409, lng: -75.6624 },
  "stamford, ct": { lat: 41.0534, lng: -73.5387 },
  "nashua, nh": { lat: 42.7654, lng: -71.4676 },
  "new york, ny": { lat: 40.7128, lng: -74.006 },
  "chicago, il": { lat: 41.8781, lng: -87.6298 },
  "dallas, tx": { lat: 32.7767, lng: -96.797 },
};

interface GeoEntity {
  id: string;
  label: string;
  kind: "SUPPLIER" | "WAREHOUSE" | "CUSTOMER_ORDER";
  status: string;
  lat: number;
  lng: number;
}

interface SupplyNetworkMapProps {
  warehouses?: NetworkInventoryItem[];
  suppliers?: SupplierSummary[];
  orders?: AffectedOrder[];
  graph?: BlastRadiusGraph | null;
  selectedNodeId?: string | null;
  onSelectNodeId?: (id: string) => void;
}

function extractCoordinates(record: Record<string, unknown>): { lat: number; lng: number } | null {
  const lat = record.latitude ?? record.lat;
  const lng = record.longitude ?? record.lng;
  if (typeof lat === "number" && typeof lng === "number" && !Number.isNaN(lat) && !Number.isNaN(lng)) {
    return { lat, lng };
  }
  const cityRaw = record.city ?? record.location;
  if (typeof cityRaw === "string") {
    const match = CITY_COORDINATES[cityRaw.trim().toLowerCase()];
    if (match) return match;
  }
  return null;
}

function getRouteColor(status: string): string {
  const s = status.toUpperCase();
  if (s === "SAFE" || s === "PROTECTED" || s === "ON_TRACK") return "#159B72";
  if (s === "DELAYED") return "#E9A23B";
  if (s === "AT_RISK" || s === "DISRUPTED" || s === "SHORTAGE" || s === "NEWLY_AT_RISK") {
    return "#E45B6B";
  }
  return "#1769AA";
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
    const list: GeoEntity[] = [];

    for (const w of warehouses) {
      const coords = extractCoordinates(w as unknown as Record<string, unknown>);
      if (coords) {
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
      const coords = extractCoordinates(s as unknown as Record<string, unknown>);
      if (coords) {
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
      const coords = extractCoordinates(o as unknown as Record<string, unknown>);
      if (coords) {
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

  const geoMap = useMemo(() => new Map(geoEntities.map((g) => [g.id, g])), [geoEntities]);

  const linkedRoutes = useMemo(() => {
    if (!graph) return [];
    return graph.edges
      .map((e, idx) => {
        const from = geoMap.get(e.source);
        const to = geoMap.get(e.target);
        if (!from || !to) return null;
        return {
          id: `${e.source}-${e.target}-${idx}`,
          from,
          to,
          color: getRouteColor(to.status || from.status),
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
  }, [graph, geoMap]);

  // Project lat/lng into a normalized 800x300 SVG viewport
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
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E5F2FC] text-[#1769AA]">
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle>Supply Network Map</CardTitle>
            <StatusPill
              label={geoEntities.length > 0 ? `${geoEntities.length} Geo Nodes` : "Awaiting Coordinates"}
              tone={geoEntities.length > 0 ? "primary" : "neutral"}
              showDot={false}
            />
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
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#DCE4EE] bg-[#F4F7FB] px-6 py-10 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#DCE4EE] bg-white text-[#8290A3] shadow-2xs">
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </div>
            <p className="mt-3 text-xs font-semibold text-[#172338]">Location data unavailable</p>
            <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-[#52627A]">
              The backend API currently does not return geographic coordinates or city names for suppliers, warehouses, or customer orders. To enable live map markers and routes, add{" "}
              <code className="rounded bg-[#E8EEF6] px-1 py-0.5 font-mono text-[10px] text-[#172338]">
                lat
              </code>{" "}
              /{" "}
              <code className="rounded bg-[#E8EEF6] px-1 py-0.5 font-mono text-[10px] text-[#172338]">
                lng
              </code>{" "}
              (or{" "}
              <code className="rounded bg-[#E8EEF6] px-1 py-0.5 font-mono text-[10px] text-[#172338]">
                city
              </code>{" "}
              /{" "}
              <code className="rounded bg-[#E8EEF6] px-1 py-0.5 font-mono text-[10px] text-[#172338]">
                location
              </code>
              ) fields to{" "}
              <span className="font-mono text-[#1769AA]">warehouses</span>,{" "}
              <span className="font-mono text-[#1769AA]">suppliers</span>, and{" "}
              <span className="font-mono text-[#1769AA]">customer_orders</span> in{" "}
              <span className="font-mono">GET /api/v1/overview</span>.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#DCE4EE] bg-[#F4F7FB]">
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
                {/* Subtle map grid */}
                <defs>
                  <pattern id="map-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                    <path
                      d="M 40 0 L 0 0 0 40"
                      fill="none"
                      stroke="#DCE4EE"
                      strokeWidth="0.75"
                    />
                  </pattern>
                </defs>
                <rect width="800" height="300" fill="url(#map-grid)" />

                {/* Curved animated routes between API-linked nodes */}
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

                {/* Clickable Markers */}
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
                        className="fill-[#172338] text-[10px] font-semibold"
                      >
                        {g.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE4EE] bg-white px-4 py-2 text-[10px] text-[#52627A]">
              <div className="flex items-center gap-3">
                <span className={cn("inline-flex items-center gap-1")}>
                  <span className="h-2 w-2 rounded-full bg-[#159B72]" /> Protected
                </span>
                <span className={cn("inline-flex items-center gap-1")}>
                  <span className="h-2 w-2 rounded-full bg-[#E9A23B]" /> Delayed
                </span>
                <span className={cn("inline-flex items-center gap-1")}>
                  <span className="h-2 w-2 rounded-full bg-[#E45B6B]" /> At Risk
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
