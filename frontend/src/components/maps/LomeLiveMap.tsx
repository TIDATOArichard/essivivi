"use client";

import React, { useEffect } from "react";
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
    html: `<div style="background:${bgColor};color:#fff;font-weight:800;font-size:11px;padding:4px 8px;border-radius:9999px;border:2px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.35);white-space:nowrap;display:inline-flex;align-items:center;gap:4px;">${label}</div>`,
    iconSize: [72, 26],
    iconAnchor: [36, 13],
  });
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
  AVAILABLE: "#10b981",
  EN_ROUTE: "#06b6d4",
  RESTOCKING: "#8b5cf6",
  PAUSED: "#f59e0b",
  OFFLINE: "#64748b",
};

export default function LomeLiveMap({
  center = [6.1612, 1.2218],
  zoom = 13,
  heightClass = "h-[420px]",
  zones = [],
  warehouses = [],
  drivers = [],
  orders = [],
  pickedLocation = null,
  onPickLocation,
  routeLine,
}: LomeLiveMapProps) {
  return (
    <div className={`w-full ${heightClass} rounded-2xl overflow-hidden border border-slate-200 dark:border-cyan-950/70 shadow-inner`}>
      <MapContainer
        center={center}
        zoom={zoom}
        scrollWheelZoom={true}
        className="w-full h-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {onPickLocation ? <MapClickPicker onPick={onPickLocation} /> : null}
        {pickedLocation ? (
          <RecenterView center={[pickedLocation.lat, pickedLocation.lng]} />
        ) : null}

        {/* Lomé neighborhood polygons */}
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
                color: z.color_hex || "#0ea5e9",
                weight: 1.5,
                fillOpacity: 0.08,
              }}
            >
              <Popup>
                <div className="text-xs">
                  <p className="font-bold">{z.name}</p>
                  <p className="text-slate-600">
                    Livraison : {z.base_delivery_fee_fcfa} FCFA
                  </p>
                </div>
              </Popup>
            </Polygon>
          );
        })}

        {/* ESSIVIVI Warehouses / Depots */}
        {warehouses.map((w) => (
          <Marker
            key={w.id}
            position={[w.lat, w.lng]}
            icon={buildBadgeIcon(
              w.is_main ? "#0f172a" : "#334155",
              w.is_main ? "🏭 Dépôt Central" : "🏬 Dépôt Agoè"
            )}
          >
            <Popup>
              <div className="text-xs space-y-0.5">
                <p className="font-bold">{w.name}</p>
                <p className="text-slate-500">Magasin ESSIVIVI Lomé</p>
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
              DRIVER_STATUS_COLOR[d.status] || "#06b6d4",
              `🛵 ${d.full_name.split(" ")[0]}`
            )}
          >
            <Popup>
              <div className="text-xs space-y-1">
                <p className="font-bold">{d.full_name}</p>
                <p>
                  {d.vehicle_type} • <strong>{d.vehicle_plate}</strong>
                </p>
                <p>Statut : {d.status}</p>
                {typeof d.rating_avg === "number" ? (
                  <p>Note : ★ {d.rating_avg.toFixed(1)}/5</p>
                ) : null}
              </div>
            </Popup>
          </Marker>
        ))}

        {/* Active Orders & Delivery lines */}
        {orders.map((o) => {
          const assignedDrv = o.assigned_driver_id
            ? drivers.find((d) => d.id === o.assigned_driver_id)
            : undefined;
          return (
            <React.Fragment key={o.id}>
              <Marker
                position={[o.lat, o.lng]}
                icon={buildBadgeIcon("#f59e0b", `📦 ${o.order_number.slice(-4)}`)}
              >
                <Popup>
                  <div className="text-xs space-y-1">
                    <p className="font-bold">{o.order_number}</p>
                    {o.client_name ? <p>Client : {o.client_name}</p> : null}
                    <p>{o.address}</p>
                    <p className="font-semibold">
                      {o.total_fcfa.toLocaleString("fr-FR")} FCFA • {o.status}
                    </p>
                    {o.eta_minutes ? <p>ETA : ~{o.eta_minutes} min</p> : null}
                  </div>
                </Popup>
              </Marker>
              {assignedDrv ? (
                <Polyline
                  positions={[
                    [assignedDrv.lat, assignedDrv.lng],
                    [o.lat, o.lng],
                  ]}
                  pathOptions={{
                    color: "#06b6d4",
                    weight: 3,
                    dashArray: "6 6",
                  }}
                />
              ) : null}
            </React.Fragment>
          );
        })}

        {/* Explicit Route Polyline (Client or Driver Tracking) */}
        {routeLine && routeLine.length >= 2 ? (
          <Polyline
            positions={routeLine}
            pathOptions={{ color: "#06b6d4", weight: 4 }}
          />
        ) : null}

        {/* Picked Delivery Point for Client Checkout */}
        {pickedLocation ? (
          <CircleMarker
            center={[pickedLocation.lat, pickedLocation.lng]}
            radius={10}
            pathOptions={{
              color: "#ef4444",
              fillColor: "#f97316",
              fillOpacity: 0.85,
              weight: 3,
            }}
          >
            <Popup>
              <span className="text-xs font-semibold">
                Point de livraison sélectionné ({pickedLocation.lat.toFixed(4)},{" "}
                {pickedLocation.lng.toFixed(4)})
              </span>
            </Popup>
          </CircleMarker>
        ) : null}
      </MapContainer>
    </div>
  );
}
