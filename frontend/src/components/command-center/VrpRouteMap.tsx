import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Maximize2, Route } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export interface VrpMapStop {
  stopNumber: number;
  orderNumber: string;
  label: string;
  loadBoxes: number;
  etaWindow: string;
  lat: number;
  lng: number;
}

interface VrpRouteMapProps {
  hubCode: string;
  hubName: string;
  hubLat: number;
  hubLng: number;
  stops: VrpMapStop[];
  selectedOrderNumber?: string | null;
  onSelectOrderNumber?: (orderNumber: string) => void;
}

const vrpRoadCache = new Map<string, [number, number][]>();

export function VrpRouteMap({
  hubCode,
  hubName,
  hubLat,
  hubLng,
  stops,
  selectedOrderNumber,
  onSelectOrderNumber,
}: VrpRouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const [roadPts, setRoadPts] = useState<[number, number][] | null>(null);

  const validStops = useMemo(
    () => stops.filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng)),
    [stops],
  );

  // Fetch multi-stop OSRM driving route: Hub -> Stop 1 -> Stop 2 -> ...
  useEffect(() => {
    if (validStops.length === 0) {
      setRoadPts(null);
      return;
    }
    const waypoints = [[hubLng, hubLat], ...validStops.map((s) => [s.lng, s.lat])];
    const cacheKey = waypoints.map(([lng, lat]) => `${lng.toFixed(4)},${lat.toFixed(4)}`).join(";");
    if (vrpRoadCache.has(cacheKey)) {
      setRoadPts(vrpRoadCache.get(cacheKey)!);
      return;
    }
    let cancelled = false;
    const url = `https://router.project-osrm.org/route/v1/driving/${cacheKey}?overview=full&geometries=geojson`;
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.routes?.[0]?.geometry?.coordinates) return;
        const coords = (data.routes[0].geometry.coordinates as [number, number][]).map(
          ([lng, lat]) => [lat, lng] as [number, number],
        );
        if (coords.length > 1) {
          vrpRoadCache.set(cacheKey, coords);
          setRoadPts(coords);
        }
      })
      .catch(() => {
        // Fallback silently to straight segments
      });
    return () => {
      cancelled = true;
    };
  }, [hubLat, hubLng, validStops]);

  useEffect(() => {
    const el = containerRef.current as (HTMLDivElement & { _leaflet_id?: number }) | null;
    if (!el) return;
    if (el._leaflet_id) delete el._leaflet_id;

    let map: L.Map | null = null;
    try {
      map = L.map(el, {
        zoomControl: true,
        attributionControl: true,
        center: [hubLat, hubLng],
        zoom: 8,
      });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);
      mapRef.current = map;
      layerRef.current = L.layerGroup().addTo(map);
    } catch {
      return;
    }

    return () => {
      map?.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const fallbackLine: [number, number][] = [
      [hubLat, hubLng],
      ...validStops.map((s) => [s.lat, s.lng] as [number, number]),
    ];
    const polylinePts = roadPts && roadPts.length > 1 ? roadPts : fallbackLine;

    if (polylinePts.length > 1) {
      L.polyline(polylinePts, { color: "#FF4571", weight: 4, opacity: 0.85 }).addTo(group);
    }

    // Hub origin marker
    const hubIcon = L.divIcon({
      className: "dm-vrp-hub",
      html: `<div style="display:flex;align-items:center;justify-content:center;padding:2px 7px;border-radius:6px;background:#060606;border:2px solid #28D5D1;color:#28D5D1;font-family:monospace;font-size:10px;font-weight:700;white-space:nowrap;">${hubCode}</div>`,
      iconSize: [58, 22],
      iconAnchor: [29, 11],
    });
    L.marker([hubLat, hubLng], { icon: hubIcon })
      .bindTooltip(`<strong>Origin Hub: ${hubName} (${hubCode})</strong>`, { direction: "top" })
      .addTo(group);

    // Numbered customer stop markers
    for (const stop of validStops) {
      const isSelected = selectedOrderNumber === stop.orderNumber;
      const stopIcon = L.divIcon({
        className: "dm-vrp-stop",
        html: `<div style="display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:9999px;background:${isSelected ? "#FF4571" : "#1B1919"};border:2px solid ${isSelected ? "#FFFFFF" : "#61DF84"};color:${isSelected ? "#280A0F" : "#FAF7F7"};font-family:monospace;font-size:11px;font-weight:700;">${stop.stopNumber}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      const marker = L.marker([stop.lat, stop.lng], { icon: stopIcon });
      marker.bindTooltip(
        `<div style="font-size:11px;line-height:1.35">
          <strong>Stop ${stop.stopNumber} · ${stop.orderNumber}</strong><br/>
          <span>${stop.label}</span><br/>
          <span style="color:#61DF84">${stop.loadBoxes} boxes • ${stop.etaWindow}</span>
        </div>`,
        { direction: "top", offset: [0, -10] },
      );
      marker.on("click", () => onSelectOrderNumber?.(stop.orderNumber));
      marker.addTo(group);
    }

    if (selectedOrderNumber) {
      const target = validStops.find((s) => s.orderNumber === selectedOrderNumber);
      if (target) {
        map.setView([target.lat, target.lng], 13, { animate: true });
        return;
      }
    }

    if (fallbackLine.length > 1) {
      map.fitBounds(L.latLngBounds(fallbackLine), { padding: [36, 36], maxZoom: 11 });
    } else {
      map.setView([hubLat, hubLng], 9);
    }
  }, [hubCode, hubName, hubLat, hubLng, validStops, roadPts, selectedOrderNumber, onSelectOrderNumber]);

  const handleFitAll = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts: [number, number][] = [
      [hubLat, hubLng],
      ...validStops.map((s) => [s.lat, s.lng] as [number, number]),
    ];
    if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 11 });
    }
  };

  return (
    <section className="bg-surface border border-line rounded-md overflow-hidden">
      <header className="px-gutter-lg py-gutter-sm border-b border-line flex items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-2">
          <Route className="h-4 w-4 text-primary" aria-hidden="true" />
          <h3 className="font-headline text-headline-sm text-ink">
            Multi-Stop Delivery Route Map ({hubCode} → {validStops.length} Stops)
          </h3>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={handleFitAll}>
          <Maximize2 className="h-3 w-3" aria-hidden="true" />
          Fit route
        </Button>
      </header>
      <div
        ref={containerRef}
        aria-label="Multi-Stop VRP Route Map"
        className="h-[340px] w-full bg-surface-2"
      />
    </section>
  );
}
