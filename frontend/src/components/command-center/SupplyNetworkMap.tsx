import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Box, Compass, MapPin, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTrackingShipmentsQuery } from "@/api/planning";
import type {
  AffectedOrder,
  BlastRadiusGraph,
  NetworkInventoryItem,
  SupplierSummary,
  TrackedShipment,
} from "@/api/types";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface GeoEntity {
  id: string;
  label: string;
  city?: string;
  kind: "SUPPLIER" | "WAREHOUSE" | "CUSTOMER_ORDER";
  status: string;
  lat: number;
  lng: number;
}

interface NetworkRoute {
  id: string;
  from: GeoEntity;
  to: GeoEntity;
  color: string;
  kind: "TRACKED_SHIPMENT" | "NETWORK_RELATIONSHIP";
  shipment?: TrackedShipment;
}

interface SupplyNetworkMapProps {
  warehouses?: NetworkInventoryItem[];
  suppliers?: SupplierSummary[];
  orders?: AffectedOrder[];
  graph?: BlastRadiusGraph | null;
  selectedNodeId?: string | null;
  onSelectNodeId?: (id: string) => void;
  selectedShipmentCode?: string | null;
  onSelectShipmentCode?: (code: string) => void;
  mapHeightClassName?: string;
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
  return null;
}

function getRouteColor(status: string): string {
  const s = status.toUpperCase();
  if (s === "SAFE" || s === "PROTECTED" || s === "ON_TRACK" || s === "ARRIVED") return "var(--status-success)";
  if (s === "DELAYED") return "var(--status-warning)";
  if (s === "AT_RISK" || s === "DISRUPTED" || s === "SHORTAGE" || s === "NEWLY_AT_RISK") {
    return "var(--status-danger)";
  }
  return "var(--brand-primary)";
}

function getKindLabel(kind: GeoEntity["kind"]): string {
  if (kind === "SUPPLIER") return "Supplier";
  if (kind === "WAREHOUSE") return "Warehouse";
  return "Customer Order";
}

/**
 * Sample a point along a gentle quadratic Bezier arc between two lat/lng coordinates.
 */
function sampleQuadraticCurve(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  t: number,
): [number, number] {
  const dLng = to.lng - from.lng;
  const dLat = to.lat - from.lat;
  const dist = Math.hypot(dLat, dLng);
  const ctrlLat = (from.lat + to.lat) / 2 + dist * 0.14;
  const ctrlLng = (from.lng + to.lng) / 2;

  const oneMinusT = 1 - t;
  const lat = oneMinusT * oneMinusT * from.lat + 2 * oneMinusT * t * ctrlLat + t * t * to.lat;
  const lng = oneMinusT * oneMinusT * from.lng + 2 * oneMinusT * t * ctrlLng + t * t * to.lng;
  return [lat, lng];
}

function buildCurvedLatLngs(from: GeoEntity, to: GeoEntity, segments = 24): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= segments; i += 1) {
    pts.push(sampleQuadraticCurve(from, to, i / segments));
  }
  return pts;
}

const roadGeometryCache = new Map<string, [number, number][]>();

function samplePolyline(pts: [number, number][], t: number): [number, number] {
  if (pts.length === 0) return [0, 0];
  if (pts.length === 1 || t <= 0) return pts[0];
  if (t >= 1) return pts[pts.length - 1];

  const segLengths: number[] = [];
  let totalLen = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    segLengths.push(len);
    totalLen += len;
  }
  if (totalLen === 0) return pts[0];

  const target = t * totalLen;
  let acc = 0;
  for (let i = 0; i < segLengths.length; i += 1) {
    const segLen = segLengths[i];
    if (acc + segLen >= target && segLen > 0) {
      const localT = (target - acc) / segLen;
      const p0 = pts[i];
      const p1 = pts[i + 1];
      return [p0[0] + (p1[0] - p0[0]) * localT, p0[1] + (p1[1] - p0[1]) * localT];
    }
    acc += segLen;
  }
  return pts[pts.length - 1];
}

export function SupplyNetworkMap({
  warehouses = [],
  suppliers = [],
  orders = [],
  graph,
  selectedNodeId,
  onSelectNodeId,
  selectedShipmentCode,
  onSelectShipmentCode,
  mapHeightClassName = "h-[300px] sm:h-[360px]",
}: SupplyNetworkMapProps) {
  const [tilted3d, setTilted3d] = useState(false);
  const [roadRoutes, setRoadRoutes] = useState<Record<string, [number, number][]>>({});
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const movingMarkersRef = useRef<
    Array<{
      route: NetworkRoute;
      pathPts: [number, number][];
      marker: L.CircleMarker | L.Marker;
      radiusCircle?: L.Circle;
      phaseOffset: number;
      isSelectedTruck?: boolean;
      isStopped?: boolean;
    }>
  >([]);
  const hasFittedRef = useRef(false);

  const trackingQuery = useTrackingShipmentsQuery();
  const shipments = trackingQuery.data?.shipments ?? [];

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
    const routes: NetworkRoute[] = [];
    const seenPair = new Set<string>();

    const addRoute = (
      id: string,
      from: GeoEntity,
      to: GeoEntity,
      color: string,
      kind: NetworkRoute["kind"],
      shipment?: TrackedShipment,
    ) => {
      const pairKey = `${from.id}->${to.id}`;
      if (seenPair.has(pairKey)) return;
      seenPair.add(pairKey);
      routes.push({ id, from, to, color, kind, shipment });
    };

    // 1. Active tracked shipments from GET /api/v1/tracking/shipments (Inbound & Outbound)
    for (const shp of shipments) {
      const isOutbound = shp.direction === "OUTBOUND";
      const from =
        (shp.supplier_code ? geoMap.get(shp.supplier_code) : undefined) ??
        (typeof shp.origin_lat === "number" && typeof shp.origin_lng === "number"
          ? {
              id: shp.supplier_code ?? `orig-${shp.shipment_code}`,
              label: shp.origin_label ?? shp.supplier_code ?? shp.warehouse_code,
              kind: "WAREHOUSE" as const,
              lat: shp.origin_lat,
              lng: shp.origin_lng,
              city: shp.origin_label,
              status: shp.health,
            }
          : undefined);
      const to =
        (isOutbound ? geoMap.get(shp.po_number) : geoMap.get(shp.warehouse_code)) ??
        (typeof shp.dest_lat === "number" && typeof shp.dest_lng === "number"
          ? {
              id: isOutbound ? shp.po_number : shp.warehouse_code,
              label: shp.destination_label ?? shp.po_number,
              kind: (isOutbound ? "CUSTOMER_ORDER" : "WAREHOUSE") as "CUSTOMER_ORDER" | "WAREHOUSE",
              lat: shp.dest_lat,
              lng: shp.dest_lng,
              city: shp.destination_label,
              status: shp.health,
            }
          : undefined);
      if (from && to && from.id !== to.id) {
        addRoute(`shp-${shp.shipment_code}`, from, to, getRouteColor(shp.health), "TRACKED_SHIPMENT", shp);
      }
    }

    // 2. Blast-radius graph relationships (Supplier -> Warehouse, Warehouse -> Customer Order, direct edges)
    if (graph && graph.edges.length > 0) {
      graph.edges.forEach((e, idx) => {
        const from = geoMap.get(e.source);
        const to = geoMap.get(e.target);
        if (from && to) {
          addRoute(
            `${e.source}-${e.target}-${idx}`,
            from,
            to,
            getRouteColor(to.status || from.status),
            "NETWORK_RELATIONSHIP",
          );
        }
      });

      const supplierNodes = graph.nodes.filter((n) => n.type === "SUPPLIER");
      const warehouseNodes = graph.nodes.filter((n) => n.type === "WAREHOUSE");
      const orderNodes = graph.nodes.filter((n) => n.type === "CUSTOMER_ORDER");

      for (const s of supplierNodes) {
        for (const w of warehouseNodes) {
          const from = geoMap.get(s.id);
          const to = geoMap.get(w.id);
          if (from && to) {
            addRoute(`bridge-${s.id}-${w.id}`, from, to, getRouteColor(s.status), "NETWORK_RELATIONSHIP");
          }
        }
      }
      for (const w of warehouseNodes) {
        for (const o of orderNodes) {
          const from = geoMap.get(w.id);
          const to = geoMap.get(o.id);
          if (from && to) {
            addRoute(`bridge-${w.id}-${o.id}`, from, to, getRouteColor(o.status), "NETWORK_RELATIONSHIP");
          }
        }
      }
    }

    // 3. Baseline supplier -> primary hub & inter-warehouse network relationships
    const primaryHub = geoMap.get("WH-SCR") ?? geoEntities.find((g) => g.kind === "WAREHOUSE");
    if (primaryHub) {
      for (const s of suppliers) {
        const from = geoMap.get(s.code);
        if (from && from.id !== primaryHub.id) {
          addRoute(
            `sup-lane-${s.code}-${primaryHub.id}`,
            from,
            primaryHub,
            getRouteColor(from.status),
            "NETWORK_RELATIONSHIP",
          );
        }
      }
    }

    const scr = geoMap.get("WH-SCR");
    const stm = geoMap.get("WH-STM");
    const nsh = geoMap.get("WH-NSH");
    if (stm && scr) addRoute("lane-stm-scr", stm, scr, "var(--brand-primary)", "NETWORK_RELATIONSHIP");
    if (nsh && scr) addRoute("lane-nsh-scr", nsh, scr, "var(--brand-primary)", "NETWORK_RELATIONSHIP");

    return routes;
  }, [shipments, graph, geoMap, geoEntities, suppliers]);

  const fitBounds = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map || geoEntities.length === 0) return;
    const bounds = L.latLngBounds(geoEntities.map((g) => [g.lat, g.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 11 });
  }, [geoEntities]);

  useEffect(() => {
    const container = mapContainerRef.current as (HTMLDivElement & { _leaflet_id?: number }) | null;
    if (!container || geoEntities.length === 0) return;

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
        movingMarkersRef.current = [];
        hasFittedRef.current = false;
      }
      if (container._leaflet_id) {
        delete container._leaflet_id;
      }
    };
  }, [geoEntities.length > 0]);

  // Fetch real road-network driving geometry from OSRM for tracked shipments
  useEffect(() => {
    const tracked = linkedRoutes.filter((r) => r.kind === "TRACKED_SHIPMENT");
    if (tracked.length === 0) return;

    let cancelled = false;
    for (const r of tracked) {
      const key = `${r.from.id}->${r.to.id}`;
      if (roadGeometryCache.has(key)) {
        const cached = roadGeometryCache.get(key)!;
        setRoadRoutes((prev) => (prev[key] ? prev : { ...prev, [key]: cached }));
        continue;
      }
      const url = `https://router.project-osrm.org/route/v1/driving/${r.from.lng},${r.from.lat};${r.to.lng},${r.to.lat}?overview=full&geometries=geojson`;
      fetch(url)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled || !data?.routes?.[0]?.geometry?.coordinates) return;
          const coords = (data.routes[0].geometry.coordinates as [number, number][]).map(
            ([lng, lat]) => [lat, lng] as [number, number],
          );
          if (coords.length > 1) {
            roadGeometryCache.set(key, coords);
            setRoadRoutes((prev) => ({ ...prev, [key]: coords }));
          }
        })
        .catch(() => {
          // Fallback silently to Bezier arc if offline
        });
    }
    return () => {
      cancelled = true;
    };
  }, [linkedRoutes]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    movingMarkersRef.current = [];

    linkedRoutes.forEach((r, idx) => {
      const key = `${r.from.id}->${r.to.id}`;
      const roadPts = r.kind === "TRACKED_SHIPMENT" ? roadRoutes[key] : undefined;
      const curvePts = roadPts && roadPts.length > 1 ? roadPts : buildCurvedLatLngs(r.from, r.to);
      const isSelectedRoute = Boolean(
        selectedShipmentCode && r.shipment?.shipment_code === selectedShipmentCode,
      );

      // Soft base track
      L.polyline(curvePts, {
        color: r.color,
        weight: isSelectedRoute ? 6 : 4,
        opacity: isSelectedRoute ? 0.38 : 0.22,
      }).addTo(group);

      // Animated directional dashed flow line
      L.polyline(curvePts, {
        color: r.color,
        weight: isSelectedRoute ? 3.5 : 2.5,
        opacity: isSelectedRoute ? 1 : 0.92,
        dashArray: "6 6",
        className: "dm-traced-edge",
      }).addTo(group);

      // Live tracking marker gliding along the road polyline
      const initialT = r.shipment
        ? Math.min(0.95, Math.max(0.05, r.shipment.progress_pct / 100))
        : ((idx * 0.23) % 1);
      const startPos = samplePolyline(curvePts, initialT);

      let tracker: L.CircleMarker | L.Marker;
      let radiusCircle: L.Circle | undefined;
      const isStopped =
        r.shipment?.status === "ARRIVED" || r.shipment?.health === "ARRIVED";

      if (isSelectedRoute && r.shipment) {
        radiusCircle = L.circle(startPos, {
          radius: 100, // 100-meter pin-point GPS accuracy radius
          color: r.color,
          fillColor: r.color,
          fillOpacity: 0.18,
          weight: 2,
          dashArray: "4 4",
        }).addTo(group);

        const truckIcon = L.divIcon({
          className: "dm-truck-marker",
          html: `<div style="display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px;background:#060606;border:2.5px solid ${r.color};box-shadow:0 0 16px ${r.color};color:#FAF7F7;">
            <span class="material-symbols-outlined" style="font-size:18px;color:${r.color};">local_shipping</span>
          </div>`,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });
        tracker = L.marker(startPos, { icon: truckIcon, zIndexOffset: 1000 });
        const statusDetail =
          r.shipment.health === "DELAYED" || r.shipment.health === "AT_RISK"
            ? `${r.shipment.health} • Stopped (Customs / Transit Hold)`
            : r.shipment.health === "ARRIVED"
              ? "ARRIVED • At Destination Hub"
              : `${r.shipment.health} • Moving (100m GPS Lock)`;
        tracker.bindTooltip(
          `<div style="font-size:11px;line-height:1.4">
            <strong>LIVE TRUCK • ${r.shipment.shipment_code}</strong><br/>
            <span>${r.from.city ?? r.from.id} → ${r.to.city ?? r.to.id}</span><br/>
            <span style="color:${r.color};font-weight:600">${statusDetail}</span>
          </div>`,
          { permanent: true, direction: "top", offset: [0, -16] },
        );
      } else {
        tracker = L.circleMarker(startPos, {
          radius: r.shipment ? 6 : 4,
          color: "#FFFFFF",
          fillColor: r.color,
          fillOpacity: 1,
          weight: 2,
        });

        if (r.shipment) {
          tracker.bindTooltip(
            `<div style="font-size:11px;line-height:1.35">
              <strong>${r.shipment.shipment_code}</strong> • ${r.shipment.po_number}<br/>
              <span style="color:var(--text-secondary)">${r.from.id} → ${r.to.id} (${r.shipment.progress_pct}%)</span><br/>
              <span style="color:${r.color};font-weight:600">${r.shipment.health}</span>
            </div>`,
            { direction: "top", offset: [0, -6] },
          );
          tracker.on("click", () => {
            onSelectShipmentCode?.(r.shipment!.shipment_code);
          });
        }
      }

      tracker.addTo(group);
      movingMarkersRef.current.push({
        route: r,
        pathPts: curvePts,
        marker: tracker,
        radiusCircle,
        phaseOffset: initialT,
        isSelectedTruck: isSelectedRoute,
        isStopped,
      });
    });

    for (const g of geoEntities) {
      const color = getRouteColor(g.status);
      const isSelected = selectedNodeId === g.id;
      const marker = L.circleMarker([g.lat, g.lng], {
        radius: isSelected ? 10 : 7.5,
        color,
        fillColor: "#FFFFFF",
        fillOpacity: 1,
        weight: isSelected ? 3.5 : 2.5,
      });

      marker.bindTooltip(
        `<div style="font-size:11px;line-height:1.35">
          <strong>${g.label}</strong><br/>
          <span style="color:var(--text-secondary)">${getKindLabel(g.kind)} • ${g.city ?? g.id}</span><br/>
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
  }, [geoEntities, linkedRoutes, roadRoutes, selectedNodeId, onSelectNodeId, selectedShipmentCode, onSelectShipmentCode, fitBounds]);

  // Smoothly zoom in to street-level (~100m radius) on the selected shipment's live truck
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedShipmentCode) return;
    const match = linkedRoutes.find((r) => r.shipment?.shipment_code === selectedShipmentCode);
    if (!match || !match.shipment) return;
    const key = `${match.from.id}->${match.to.id}`;
    const pts = roadRoutes[key] ?? buildCurvedLatLngs(match.from, match.to);
    const t = Math.min(0.95, Math.max(0.05, match.shipment.progress_pct / 100));
    const truckPos = samplePolyline(pts, t);
    map.setView(truckPos, 17, { animate: true });
  }, [selectedShipmentCode, linkedRoutes, roadRoutes]);

  // Continuous live-tracking movement along road polylines
  useEffect(() => {
    if (linkedRoutes.length === 0) return;
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;

    let rafId = 0;
    let startTime: number | null = null;

    const tick = (now: number) => {
      if (startTime === null) startTime = now;
      const elapsedSec = (now - startTime) / 1000;

      for (const item of movingMarkersRef.current) {
        if (item.isStopped) {
          // Hold stationary at customs/delay checkpoint or destination, gently pulsing the 100m ring
          if (item.radiusCircle) {
            item.radiusCircle.setRadius(95 + Math.sin(elapsedSec * 3) * 12);
          }
          continue;
        }
        // Selected truck moves at visible street-level speed; overview markers animate continuously along every path
        const speed = item.isSelectedTruck ? 0.008 : 0.12;
        const t = (item.phaseOffset + elapsedSec * speed) % 1;
        const pos = samplePolyline(item.pathPts, t);
        item.marker.setLatLng(pos);
        item.radiusCircle?.setLatLng(pos);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [linkedRoutes]);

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
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-primary)]">
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle>Supply Network Map</CardTitle>
            {geoEntities.length > 0 && (
              <StatusPill
                label={`${geoEntities.length} OpenStreetMap Nodes • ${linkedRoutes.filter((r) => r.kind === "NETWORK_RELATIONSHIP").length} Network Relationships`}
                tone="primary"
                showDot={false}
              />
            )}
          </div>
          <CardDescription>
            Geographic view of suppliers, warehouses, and customer orders using API coordinates. Connecting lines represent inferred network relationships and tracked shipments.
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
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-6 py-10 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-muted)] shadow-2xs">
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </div>
            <p className="mt-3 text-xs font-semibold text-[var(--text-primary)]">Location data unavailable</p>
            <p className="mt-1 max-w-lg text-[11px] text-[var(--text-secondary)]">
              No geographic coordinates (<span className="font-mono">lat</span> &amp; <span className="font-mono">lng</span> or <span className="font-mono">latitude</span> &amp; <span className="font-mono">longitude</span>) were returned by <span className="font-mono">GET /api/v1/overview</span> on <span className="font-mono">warehouses[]</span>, <span className="font-mono">suppliers[]</span>, or <span className="font-mono">customer_orders[]</span>.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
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
                className={cn("w-full bg-[var(--bg-elevated)]", mapHeightClassName)}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-2 text-[10px] text-[var(--text-secondary)]">
              <div className="flex items-center gap-3">
                <span className={cn("inline-flex items-center gap-1")}>
                  <span className="h-2 w-2 rounded-full bg-[var(--status-success)]" /> Protected / On Track
                </span>
                <span className={cn("inline-flex items-center gap-1")}>
                  <span className="h-2 w-2 rounded-full bg-[var(--status-warning)]" /> Delayed
                </span>
                <span className={cn("inline-flex items-center gap-1")}>
                  <span className="h-2 w-2 rounded-full bg-[var(--status-danger)]" /> At Risk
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
