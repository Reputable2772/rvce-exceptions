import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Box, Compass, MapPin, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  "erie, pa": { lat: 42.1292, lng: -80.0851 },
  "atlanta, ga": { lat: 33.749, lng: -84.388 },
  "boise, id": { lat: 43.615, lng: -116.2023 },
  "cohoes, ny": { lat: 42.7742, lng: -73.7001 },
  "fort mill, sc": { lat: 35.0074, lng: -80.9451 },
  "dunmore, pa": { lat: 41.4198, lng: -75.6324 },
  "clarks summit, pa": { lat: 41.4884, lng: -75.7085 },
};

interface GeoEntity {
  id: string;
  label: string;
  city?: string;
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

function extractCoordinates(
  record: Record<string, unknown>,
): { lat: number; lng: number; city?: string } | null {
  const lat = record.latitude ?? record.lat;
  const lng = record.longitude ?? record.lng;
  const cityRaw = record.city ?? record.location;
  const city = typeof cityRaw === "string" ? cityRaw : undefined;

  if (
    typeof lat === "number" &&
    typeof lng === "number" &&
    !Number.isNaN(lat) &&
    !Number.isNaN(lng)
  ) {
    return { lat, lng, city };
  }
  if (city) {
    const match = CITY_COORDINATES[city.trim().toLowerCase()];
    if (match) return { ...match, city };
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

function getKindLabel(kind: GeoEntity["kind"]): string {
  if (kind === "SUPPLIER") return "Supplier";
  if (kind === "WAREHOUSE") return "Warehouse";
  return "Customer Order";
}

export function SupplyNetworkMap({
  warehouses = [],
  suppliers = [],
  orders = [],
  graph,
  selectedNodeId,
  onSelectNodeId,
}: SupplyNetworkMapProps) {
  const [tilted3d, setTilted3d] = useState(false);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const hasFittedRef = useRef(false);

  const nodeStatusMap = useMemo(
    () => new Map((graph?.nodes ?? []).map((n) => [n.id, n.status])),
    [graph],
  );

  const geoEntities = useMemo(() => {
    const seen = new Set<string>();
    const list: GeoEntity[] = [];

    for (const w of warehouses) {
      if (seen.has(w.warehouse_code)) continue;
      const coords = extractCoordinates(w as unknown as Record<string, unknown>);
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
      const coords = extractCoordinates(s as unknown as Record<string, unknown>);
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
      const coords = extractCoordinates(o as unknown as Record<string, unknown>);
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

  const geoMap = useMemo(() => new Map(geoEntities.map((g) => [g.id, g])), [geoEntities]);

  const linkedRoutes = useMemo(() => {
    if (graph && graph.edges.length > 0) {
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

    const scr = geoMap.get("WH-SCR");
    const stm = geoMap.get("WH-STM");
    const nsh = geoMap.get("WH-NSH");
    const defaults: Array<{ id: string; from: GeoEntity; to: GeoEntity; color: string }> = [];
    if (stm && scr) defaults.push({ id: "lane-stm-scr", from: stm, to: scr, color: "#0877D1" });
    if (nsh && scr) defaults.push({ id: "lane-nsh-scr", from: nsh, to: scr, color: "#0877D1" });
    return defaults;
  }, [graph, geoMap]);

  const fitBounds = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map || geoEntities.length === 0) return;
    const bounds = L.latLngBounds(geoEntities.map((g) => [g.lat, g.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 11 });
  }, [geoEntities]);

  useEffect(() => {
    const container = mapContainerRef.current as (HTMLDivElement & { _leaflet_id?: number }) | null;
    if (!container || geoEntities.length === 0) return;

    // Prevent Leaflet's "Map container is already initialized" error on HMR or StrictMode remounts
    if (container._leaflet_id) {
      delete container._leaflet_id;
    }

    let map: L.Map | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let rafId = 0;

    try {
      map = L.map(container, {
        zoomControl: false,
        attributionControl: true,
        center: [41.409, -75.6624],
        zoom: 5,
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 18,
      }).addTo(map);

      const group = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
      layerGroupRef.current = group;

      rafId = window.requestAnimationFrame(() => {
        map?.invalidateSize();
      });

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          map?.invalidateSize();
        });
        resizeObserver.observe(container);
      }
    } catch {
      // Non-DOM test environments (e.g., minimal jsdom) may omit layout primitives
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        layerGroupRef.current = null;
        hasFittedRef.current = false;
      }
      if (container._leaflet_id) {
        delete container._leaflet_id;
      }
    };
  }, [geoEntities.length > 0]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    for (const r of linkedRoutes) {
      const midLat = (r.from.lat + r.to.lat) / 2 + Math.abs(r.from.lng - r.to.lng) * 0.08;
      const midLng = (r.from.lng + r.to.lng) / 2;
      L.polyline(
        [
          [r.from.lat, r.from.lng],
          [midLat, midLng],
          [r.to.lat, r.to.lng],
        ],
        {
          color: r.color,
          weight: 2.5,
          opacity: 0.85,
          dashArray: "6 6",
          className: "dm-traced-edge",
        },
      ).addTo(group);
    }

    for (const g of geoEntities) {
      const color = getRouteColor(g.status);
      const isSelected = selectedNodeId === g.id;
      const marker = L.circleMarker([g.lat, g.lng], {
        radius: isSelected ? 10 : 7,
        color,
        fillColor: "#FFFFFF",
        fillOpacity: 1,
        weight: isSelected ? 3.5 : 2.5,
      });

      marker.bindTooltip(
        `<div style="font-size:11px;line-height:1.35">
          <strong>${g.label}</strong><br/>
          <span style="color:#5F7390">${getKindLabel(g.kind)} • ${g.city ?? g.id}</span><br/>
          <span style="color:${color};font-weight:600">${g.status}</span>
        </div>`,
        { direction: "top", offset: [0, -6] },
      );

      marker.on("click", () => {
        onSelectNodeId?.(g.id);
      });

      marker.addTo(group);
    }

    if (!hasFittedRef.current && geoEntities.length > 0) {
      fitBounds();
      hasFittedRef.current = true;
    }
  }, [geoEntities, linkedRoutes, selectedNodeId, onSelectNodeId, fitBounds]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 310);
    return () => window.clearTimeout(timer);
  }, [tilted3d]);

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
                label={`${geoEntities.length} OpenStreetMap Nodes`}
                tone="primary"
                showDot={false}
              />
            )}
          </div>
          <CardDescription>
            Live OpenStreetMap geographic view of suppliers, warehouses, and customer orders linked by backend relationships.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Zoom out map"
            onClick={() => mapInstanceRef.current?.zoomOut()}
            disabled={geoEntities.length === 0}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Zoom in map"
            onClick={() => mapInstanceRef.current?.zoomIn()}
            disabled={geoEntities.length === 0}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fitBounds}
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
            <p className="mt-3 text-xs font-semibold text-[#102747]">Location data unavailable</p>
            <p className="mt-1 max-w-md text-[11px] text-[#5F7390]">
              Connect to the backend overview endpoint with geographic coordinates (lat, lng, city) to plot the OpenStreetMap network.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#DCE6F2] bg-[#F8FBFF]">
            <div
              className="relative z-0 transition-transform duration-300 ease-out"
              style={{
                transform: tilted3d ? "perspective(950px) rotateX(18deg)" : "none",
                transformOrigin: "center center",
              }}
            >
              <div
                ref={mapContainerRef}
                aria-label="OpenStreetMap Supply Network"
                className="h-[300px] sm:h-[360px] w-full bg-[#EAF2FB]"
              />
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
              <span>Click any marker to inspect node details • Tiles © OpenStreetMap</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
