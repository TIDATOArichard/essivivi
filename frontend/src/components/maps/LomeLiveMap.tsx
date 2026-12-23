"use client";

import React, { useEffect, useState } from "react";
import L from "leaflet";
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { fetchRealLomeRoadRoute, type OsrmRoadRoute } from "@/lib/togoGeo";
import type { Zone } from "@/lib/types";

export interface MapDriverMarker {
  id: string;
  full_name: string;
  vehicle_type: string;
  vehicle_plate: string;
  status: string;
  lat: number;
  lng: number;
  active_orders_count?: number;
  rating_avg?: number;
}

export interface MapOrderMarker {
  id: string;
  order_number: string;
  status: string;
  client_name?: string;
  address: string;
  lat: number;
  lng: number;
  total_fcfa: number;
  eta_minutes?: number;
  assigned_driver_id?: string | null;
}

export interface MapWarehouseMarker {
  id: string;
  name: string;
  lat: number;
  lng: number;
  is_main: boolean;
}

interface LomeLiveMapProps {
  center?: [number, number];
  zoom?: number;
  heightClass?: string;
  tileMode?: "STREET" | "SATELLITE";
  zones?: Zone[];
  warehouses?: MapWarehouseMarker[];
  drivers?: MapDriverMarker[];
  orders?: MapOrderMarker[];
  pickedLocation?: { lat: number; lng: number } | null;
  onPickLocation?: (lat: number, lng: number) => void;
  routeLine?: Array<[number, number]>;
}

function buildBadgeIcon(bgColor: string, label: string): L.DivIcon {
  return L.divIcon({
    className: "essivivi-custom-marker",
    html: `<div style="background:${bgColor};color:#fff;font-weight:800;font-size:11px;padding:4px 10px;border-radius:9999px;border:2px solid #fff;box-shadow:0 4px 14px rgba(15,23,42,0.32);white-space:nowrap;display:inline-flex;align-items:center;gap:4px;">${label}</div>`,
    iconSize: [96, 28],
    iconAnchor: [48, 14],
  });
}

function shortDepotLabel(name: string, isMain: boolean): string {
  if (isMain) return "🏭 Dépôt Tokoin";
  if (name.toLowerCase().includes("ago")) return "🏬 Dépôt Agoè";
  if (name.toLowerCase().includes("baguida")) return "🏬 Dépôt Baguida";
  return "🏬 Dépôt ESSIVIVI";
}

function MapClickPicker({
  onPick,
}: {
  onPick?: (lat: number, lng: number) => void;
}) {
  useMapEvents({
    click(e) {
      if (onPick) {
        onPick(
          Number(e.latlng.lat.toFixed(6)),
          Number(e.latlng.lng.toFixed(6))
        );
      }
    },
  });
  return null;
}

function RecenterView({ center }: { center?: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    if (center) {
      map.setView(center, map.getZoom(), { animate: true });
    }
  }, [center, map]);
  return null;
}

const DRIVER_STATUS_COLOR: Record<string, string> = {
  AVAILABLE: "#067A46",
  EN_ROUTE: "#0284c7",
  RESTOCKING: "#7c3aed",
  PAUSED: "#d97706",
  OFFLINE: "#64748b",
};

const DRIVER_STATUS_FR: Record<string, string> = {
  AVAILABLE: "Disponible",
  EN_ROUTE: "En livraison",
  RESTOCKING: "Au dépôt",
  PAUSED: "En pause",
  OFFLINE: "Hors ligne",
};

export default function LomeLiveMap({
  center = [6.1655, 1.2218],
  zoom = 12,
  heightClass = "h-[420px]",
  tileMode = "STREET",
  zones = [],
  warehouses = [],
  drivers = [],
  orders = [],
  pickedLocation = null,
  onPickLocation,
  routeLine,
}: LomeLiveMapProps) {
  const [osrmRoutes, setOsrmRoutes] = useState<Record<string, OsrmRoadRoute>>(
    {}
  );

  // Fetch real Lomé street-network polylines (OSRM) for active driver -> client assignments
  useEffect(() => {
    let cancelled = false;
    const pairs = orders
      .map((o) => {
        const drv = o.assigned_driver_id
          ? drivers.find((d) => d.id === o.assigned_driver_id)
          : undefined;
        if (!drv) return null;
        const key = `${o.id}:${drv.lat.toFixed(4)},${drv.lng.toFixed(4)}->${o.lat.toFixed(4)},${o.lng.toFixed(4)}`;
        return { orderId: o.id, key, drv, order: o };
      })
      .filter(Boolean) as Array<{
      orderId: string;
      key: string;
      drv: MapDriverMarker;
      order: MapOrderMarker;
    }>;

    if (pairs.length === 0) return;

    void Promise.all(
      pairs.slice(0, 8).map(async ({ orderId, drv, order }) => {
        const route = await fetchRealLomeRoadRoute(
          drv.lat,
          drv.lng,
          order.lat,
          order.lng
        );
        return { orderId, route };
      })
    ).then((results) => {
      if (cancelled) return;
      const next: Record<string, OsrmRoadRoute> = {};
      for (const r of results) {
        if (r.route) next[r.orderId] = r.route;
      }
      if (Object.keys(next).length > 0) {
        setOsrmRoutes((prev) => ({ ...prev, ...next }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [orders, drivers]);

  return (
    <div
      className={`w-full ${heightClass} rounded-2xl overflow-hidden border border-stone-200 dark:border-zinc-800 shadow-sm relative`}
    >
      <MapContainer
        center={center}
        zoom={zoom}
        scrollWheelZoom={true}
        className="w-full h-full"
      >
        {tileMode === "SATELLITE" ? (
          <TileLayer
            attribution='&copy; Esri, Maxar, Earthstar Geographics • Vue Satellite Réelle Grand Lomé, Togo'
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          />
        ) : (
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> • Grand Lomé, Togo'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
        )}

        {onPickLocation ? <MapClickPicker onPick={onPickLocation} /> : null}
        {pickedLocation ? (
          <RecenterView center={[pickedLocation.lat, pickedLocation.lng]} />
        ) : null}

        {/* Grand Lomé & Environs commune/neighborhood polygons */}
        {zones.map((z) => {
          if (!z.polygon?.coordinates?.[0]) return null;
          const latLngs: Array<[number, number]> = z.polygon.coordinates[0].map(
            ([lng, lat]) => [lat, lng]
          );
          return (
            <Polygon
              key={z.id}
              positions={latLngs}
              pathOptions={{
                color: z.color_hex || "#067A46",
                weight: 1.6,
                fillOpacity: 0.09,
              }}
            >
              <Popup>
                <div className="text-xs space-y-0.5">
                  <p className="font-black text-slate-900">{z.name}</p>
                  {z.description ? (
                    <p className="text-[11px] text-slate-500 max-w-[220px]">
                      {z.description}
                    </p>
                  ) : null}
                  <p className="font-bold text-[#067A46]">
                    Frais de livraison : {z.base_delivery_fee_fcfa} FCFA
                  </p>
                </div>
              </Popup>
            </Polygon>
          );
        })}

        {/* ESSIVIVI Warehouses / Depots across Grand Lomé */}
        {warehouses.map((w) => (
          <Marker
            key={w.id}
            position={[w.lat, w.lng]}
            icon={buildBadgeIcon(
              w.is_main ? "#111827" : "#374151",
              shortDepotLabel(w.name, w.is_main)
            )}
          >
            <Popup>
              <div className="text-xs space-y-0.5">
                <p className="font-bold">{w.name}</p>
                <p className="text-slate-500">
                  GPS : {w.lat.toFixed(4)}°N, {w.lng.toFixed(4)}°E
                </p>
              </div>
            </Popup>
          </Marker>
        ))}

        {/* Live Fleet Drivers */}
        {drivers.map((d) => (
          <Marker
            key={d.id}
            position={[d.lat, d.lng]}
            icon={buildBadgeIcon(
              DRIVER_STATUS_COLOR[d.status] || "#067A46",
              `🛵 ${d.full_name.split(" ")[0]}`
            )}
          >
            <Popup>
              <div className="text-xs space-y-1">
                <p className="font-bold text-slate-900">{d.full_name}</p>
                <p>
                  {d.vehicle_type} • <strong>{d.vehicle_plate}</strong>
                </p>
                <p>
                  Statut :{" "}
                  <strong>{DRIVER_STATUS_FR[d.status] || d.status}</strong>
                </p>
                {typeof d.rating_avg === "number" ? (
                  <p className="text-amber-600 font-bold">
                    ★ {d.rating_avg.toFixed(1)} / 5
                  </p>
                ) : null}
              </div>
            </Popup>
          </Marker>
        ))}

        {/* Active Orders & Real Street Road Polylines (OSRM) */}
        {orders.map((o) => {
          const assignedDrv = o.assigned_driver_id
            ? drivers.find((d) => d.id === o.assigned_driver_id)
            : undefined;
          const roadRoute = osrmRoutes[o.id];
          const polylinePositions: Array<[number, number]> | null = roadRoute
            ? roadRoute.coordinates
            : assignedDrv
            ? [
                [assignedDrv.lat, assignedDrv.lng],
                [o.lat, o.lng],
              ]
            : null;

          return (
            <React.Fragment key={o.id}>
              <Marker
                position={[o.lat, o.lng]}
                icon={buildBadgeIcon("#D97706", `📍 ${o.order_number.slice(-4)}`)}
              >
                <Popup>
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-slate-900">{o.order_number}</p>
                    {o.client_name ? <p>Client : {o.client_name}</p> : null}
                    <p className="text-slate-600">{o.address}</p>
                    <p className="font-bold text-[#067A46]">
                      {o.total_fcfa.toLocaleString("fr-FR")} FCFA • {o.status}
                    </p>
                    {roadRoute ? (
                      <p className="text-[11px] font-semibold text-slate-700">
                        Itinéraire routier : {roadRoute.distanceKm} km (~
                        {roadRoute.durationMinutes} min)
                      </p>
                    ) : o.eta_minutes ? (
                      <p>Arrivée estimée : ~{o.eta_minutes} min</p>
                    ) : null}
                  </div>
                </Popup>
              </Marker>
              {polylinePositions && !routeLine ? (
                <Polyline
                  positions={polylinePositions}
                  pathOptions={{
                    color: "#067A46",
                    weight: roadRoute ? 4.5 : 3,
                    opacity: 0.9,
                    dashArray: roadRoute ? undefined : "6 6",
                  }}
                />
              ) : null}
            </React.Fragment>
          );
        })}

        {/* Explicit Street Route Polyline (when passed directly by Client or Driver view) */}
        {routeLine && routeLine.length >= 2 ? (
          <Polyline
            positions={routeLine}
            pathOptions={{ color: "#067A46", weight: 5, opacity: 0.92 }}
          />
        ) : null}

        {/* Picked Delivery Point for Client Checkout */}
        {pickedLocation ? (
          <CircleMarker
            center={[pickedLocation.lat, pickedLocation.lng]}
            radius={10}
            pathOptions={{
              color: "#ffffff",
              fillColor: "#067A46",
              fillOpacity: 0.95,
              weight: 3,
            }}
          >
            <Popup>
              <span className="text-xs font-semibold">
                Point exact de livraison : {pickedLocation.lat.toFixed(5)}°N,{" "}
                {pickedLocation.lng.toFixed(5)}°E
              </span>
            </Popup>
          </CircleMarker>
        ) : null}
      </MapContainer>
    </div>
  );
}
