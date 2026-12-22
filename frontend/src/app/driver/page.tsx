"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  Boxes,
  CheckCircle2,
  CloudOff,
  Compass,
  Crosshair,
  MapPin,
  Navigation,
  Phone,
  Power,
  RefreshCw,
  RotateCcw,
  Star,
  Wallet,
} from "lucide-react";
import TopBar from "@/components/ui/TopBar";
import SignaturePad from "@/components/client/SignaturePad";
import { useAuth } from "@/hooks/useAuth";
import { useOfflineDriverQueue } from "@/hooks/useOfflineDriverQueue";
import { apiRequest, formatFcfa } from "@/lib/api";
import { getRealtimeSocket } from "@/lib/socket";
import {
  fetchRealLomeRoadRoute,
  reverseGeocodeLome,
  type OsrmRoadRoute,
} from "@/lib/togoGeo";
import type {
  DriverFleetItem,
  DriverStatus,
  Order,
  Warehouse,
} from "@/lib/types";

const LomeLiveMap = dynamic(() => import("@/components/maps/LomeLiveMap"), {
  ssr: false,
  loading: () => (
    <div className="h-[280px] rounded-2xl bg-stone-200/70 dark:bg-zinc-900 animate-pulse flex items-center justify-center text-xs font-bold text-[#067A46]">
      Chargement de l&apos;itinéraire routier Grand Lomé...
    </div>
  ),
});

type DriverTab = "missions" | "stock" | "earnings";

interface EarningsData {
  total_earnings_fcfa: number;
  today_earnings_fcfa: number;
  total_deliveries: number;
  today_deliveries: number;
  rating_avg: number;
  rating_count: number;
  recent_deliveries: Array<{
    id: string;
    order_number: string;
    delivery_address: string;
    total_fcfa: number;
    commission_fcfa: number;
    delivered_at: string | null;
  }>;
  recent_reviews: Array<{
    id: string;
    rating: number;
    comment: string | null;
    created_at: string;
  }>;
}

const MISSION_STATUS_FR: Record<string, string> = {
  ASSIGNED: "Nouvelle course à accepter",
  ACCEPTED: "Prête au départ",
  RESTOCKING: "Passage dépôt requis",
  EN_ROUTE: "En route vers le client",
  ARRIVED: "Arrivé chez le client",
};

export default function DriverSpacePage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const {
    isOnline,
    pendingCount,
    syncing,
    enqueueLocation,
    enqueueStageAction,
    flushQueue,
  } = useOfflineDriverQueue();

  const [tab, setTab] = useState<DriverTab>("missions");
  const [socketConnected, setSocketConnected] = useState(false);
  const [gpsSharing, setGpsSharing] = useState(true);
  const [refreshingGps, setRefreshingGps] = useState(false);
  const [currentStreetLabel, setCurrentStreetLabel] = useState<string>(
    "Grand Lomé, Togo"
  );
  const [toast, setToast] = useState<string | null>(null);

  const [profile, setProfile] = useState<DriverFleetItem | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [earnings, setEarnings] = useState<EarningsData | null>(null);
  const [missionRoadRoute, setMissionRoadRoute] =
    useState<OsrmRoadRoute | null>(null);

  const [proofCodes, setProofCodes] = useState<Record<string, string>>({});
  const [proofSignatures, setProofSignatures] = useState<
    Record<string, string>
  >({});
  const [restockProductId, setRestockProductId] = useState<string>("");
  const [restockWarehouseId, setRestockWarehouseId] = useState<string>("");
  const [restockQty, setRestockQty] = useState<number>(6);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4200);
  }, []);

  const loadDriverWorkspace = useCallback(async () => {
    try {
      const [profRes, ordersRes, whRes, earnRes] = await Promise.all([
        apiRequest<DriverFleetItem>("/drivers/me"),
        apiRequest<Order[]>("/orders?limit=50"),
        apiRequest<Warehouse[]>("/warehouses"),
        apiRequest<EarningsData>("/drivers/me/earnings"),
      ]);
      setProfile(profRes);
      setOrders(ordersRes);
      setWarehouses(whRes);
      setEarnings(earnRes);
      if (profRes.stocks[0] && !restockProductId) {
        setRestockProductId(profRes.stocks[0].product_id);
      }
      if (whRes[0] && !restockWarehouseId) {
        setRestockWarehouseId(whRes[0].id);
      }
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : "Mode hors ligne : affichage des dernières données connues"
      );
    }
  }, [notify, restockProductId, restockWarehouseId]);

  useEffect(() => {
    if (!loading && (!user || user.role !== "DRIVER")) {
      router.replace("/");
      return;
    }
    if (user?.role === "DRIVER") {
      void loadDriverWorkspace();
    }
  }, [user, loading, router, loadDriverWorkspace]);

  // Resolve real Lomé street & neighborhood label from driver's current GPS coordinates
  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    void reverseGeocodeLome(profile.current_lat, profile.current_lng).then(
      (addr) => {
        if (!cancelled) setCurrentStreetLabel(addr);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [profile?.current_lat, profile?.current_lng]);

  // Real-time Socket.IO events for Driver missions & restock approvals
  useEffect(() => {
    if (!user || user.role !== "DRIVER") return;
    const socket = getRealtimeSocket();
    if (!socket) return;

    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    setSocketConnected(socket.connected);

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("order:mission_offered", () => {
      notify("Nouvelle course de livraison attribuée dans le Grand Lomé !");
      void loadDriverWorkspace();
    });
    socket.on("order:assigned", () => void loadDriverWorkspace());
    socket.on("order:status_changed", () => void loadDriverWorkspace());
    socket.on("stock:updated", () => void loadDriverWorkspace());
    socket.on("restock:updated", () => {
      notify("Demande de réapprovisionnement dépôt mise à jour !");
      void loadDriverWorkspace();
    });

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("order:mission_offered");
      socket.off("order:assigned");
      socket.off("order:status_changed");
      socket.off("stock:updated");
      socket.off("restock:updated");
    };
  }, [user, loadDriverWorkspace, notify]);

  const transmitRealGpsPoint = useCallback(
    async (
      lat: number,
      lng: number,
      speedKmh: number,
      headingDeg: number
    ) => {
      const point = {
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        speed_kmh: speedKmh,
        heading_deg: headingDeg,
      };
      setProfile((prev) =>
        prev ? { ...prev, current_lat: point.lat, current_lng: point.lng } : prev
      );

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        enqueueLocation(point);
        return;
      }

      const socket = getRealtimeSocket();
      if (socket?.connected) {
        socket.emit("driver:ping_location", point);
      } else {
        await apiRequest("/drivers/me/location", {
          method: "POST",
          body: JSON.stringify(point),
        }).catch(() => enqueueLocation(point));
      }
    },
    [enqueueLocation]
  );

  // Continuous real hardware/browser Geolocation GPS watch when online & sharing active
  useEffect(() => {
    if (!gpsSharing || !profile || profile.status === "OFFLINE") return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator))
      return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        void transmitRealGpsPoint(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 0,
          pos.coords.heading || 0
        );
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 6000, timeout: 12000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [gpsSharing, profile?.status, transmitRealGpsPoint]);

  const handleRefreshRealDeviceGps = () => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      notify("Capteur GPS indisponible sur cet appareil.");
      return;
    }
    setRefreshingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        await transmitRealGpsPoint(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 0,
          pos.coords.heading || 0
        );
        setRefreshingGps(false);
        notify("Position GPS réelle transmise au client et au gestionnaire !");
      },
      () => {
        setRefreshingGps(false);
        notify(
          "Autorisez l'accès à la localisation du navigateur pour actualiser le GPS."
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const activeMissions = useMemo(
    () =>
      orders.filter((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"),
    [orders]
  );

  const primaryMission = activeMissions[0] || null;

  // Compute real OSRM street route along Lomé roads for the driver's primary mission
  useEffect(() => {
    if (!profile || !primaryMission) {
      setMissionRoadRoute(null);
      return;
    }
    let cancelled = false;
    void fetchRealLomeRoadRoute(
      profile.current_lat,
      profile.current_lng,
      primaryMission.delivery_lat,
      primaryMission.delivery_lng
    ).then((route) => {
      if (!cancelled) setMissionRoadRoute(route);
    });
    return () => {
      cancelled = true;
    };
  }, [
    profile?.current_lat,
    profile?.current_lng,
    primaryMission?.id,
    primaryMission?.delivery_lat,
    primaryMission?.delivery_lng,
  ]);

  const handleToggleStatus = async (nextStatus: DriverStatus) => {
    try {
      const updated = await apiRequest<DriverFleetItem>("/drivers/me/status", {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setProfile(updated);
      notify(
        nextStatus === "AVAILABLE"
          ? "Vous êtes en ligne sur le réseau Grand Lomé"
          : nextStatus === "PAUSED"
          ? "Statut passé en pause"
          : "Vous êtes hors ligne"
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur changement de statut");
    }
  };

  const handleAcceptMission = async (orderId: string) => {
    try {
      await apiRequest(`/orders/${orderId}/accept`, { method: "POST" });
      notify("Course acceptée ! Suivez l'itinéraire routier vers le client.");
      await loadDriverWorkspace();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur acceptation");
    }
  };

  const handleRejectMission = async (orderId: string) => {
    try {
      await apiRequest(`/orders/${orderId}/reject`, {
        method: "POST",
        body: JSON.stringify({
          reason: "Indisponible immédiatement — réattribution demandée",
        }),
      });
      notify("Course transférée automatiquement au livreur suivant.");
      await loadDriverWorkspace();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur refus");
    }
  };

  const handleAdvanceStage = async (
    orderId: string,
    nextStage: "EN_ROUTE" | "ARRIVED"
  ) => {
    if (!isOnline) {
      enqueueStageAction(orderId, nextStage);
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, status: nextStage } : o))
      );
      notify(`Étape ${nextStage} enregistrée hors ligne (synchronisation auto).`);
      return;
    }
    try {
      await apiRequest(`/orders/${orderId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStage }),
      });
      notify(
        nextStage === "EN_ROUTE"
          ? "Départ confirmé : votre itinéraire est visible en direct par le client !"
          : "Arrivée notifiée au client !"
      );
      await loadDriverWorkspace();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur transition étape");
    }
  };

  const handleConfirmDelivery = async (orderId: string) => {
    const code = (proofCodes[orderId] || "").trim();
    const signature = (proofSignatures[orderId] || "").trim();
    if (!code && !signature) {
      notify(
        "Saisissez le code à 4 chiffres du client OU faites signer le client sur l'écran."
      );
      return;
    }
    try {
      await apiRequest(`/orders/${orderId}/confirm-delivery`, {
        method: "POST",
        body: JSON.stringify({
          confirmation_code: code || null,
          signature_svg: signature || null,
        }),
      });
      notify("Livraison confirmée ! Stock véhicule mis à jour et gain crédité.");
      await loadDriverWorkspace();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "Preuve de livraison invalide"
      );
    }
  };

  const handleRequestStoreRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockProductId) return;
    try {
      await apiRequest("/stocks/restock-requests", {
        method: "POST",
        body: JSON.stringify({
          warehouse_id: restockWarehouseId || null,
          items: [{ product_id: restockProductId, quantity: restockQty }],
          notes: "Demande retour dépôt depuis application Livreur",
        }),
      });
      notify("Demande de réapprovisionnement transmise au dépôt !");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur demande réappro");
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm font-bold text-[#067A46]">
        Chargement de l&apos;Espace Livreur ESSIVIVI...
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col pb-20">
      <TopBar spaceLabel="Espace Livreur" socketConnected={socketConnected} />

      {/* Partial Offline Queue Banner (§11) */}
      {!isOnline || pendingCount > 0 ? (
        <div className="bg-amber-500 text-slate-950 px-4 py-2 text-xs font-black flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CloudOff className="w-4 h-4" />
            <span>
              {!isOnline
                ? `Mode hors ligne actif — ${pendingCount} opération(s) en mémoire`
                : `${pendingCount} opération(s) prêtes à synchroniser`}
            </span>
          </div>
          {isOnline && pendingCount > 0 ? (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void flushQueue()}
              className="px-2.5 py-1 rounded-lg bg-slate-950 text-amber-400 font-bold"
            >
              {syncing ? "Sync..." : "Synchroniser"}
            </button>
          ) : null}
        </div>
      ) : null}

      {toast ? (
        <div className="fixed bottom-20 right-4 left-4 sm:left-auto z-50 px-4 py-3 rounded-2xl bg-slate-900 text-white border border-emerald-500/40 shadow-2xl text-xs font-bold">
          {toast}
        </div>
      ) : null}

      <main className="max-w-2xl w-full mx-auto px-4 py-5 space-y-5 flex-1">
        {/* Driver Status & Real GPS Position Card */}
        {profile ? (
          <div className="p-4 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-base font-black text-slate-900 dark:text-white">
                  {profile.full_name}
                </h1>
                <p className="text-xs text-stone-500 dark:text-zinc-400">
                  {profile.vehicle_type} • <strong>{profile.vehicle_plate}</strong>{" "}
                  • <span className="text-amber-500 font-bold">★ {profile.rating_avg.toFixed(1)}/5</span>
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {(["AVAILABLE", "PAUSED", "OFFLINE"] as DriverStatus[]).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => void handleToggleStatus(st)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-black transition-all ${
                        profile.status === st ||
                        (st === "AVAILABLE" && profile.status === "EN_ROUTE")
                          ? "bg-[#067A46] text-white shadow-sm"
                          : "bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300"
                      }`}
                    >
                      {st === "AVAILABLE"
                        ? "En ligne"
                        : st === "PAUSED"
                        ? "Pause"
                        : "Hors ligne"}
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800 flex items-start gap-2 text-xs">
              <MapPin className="w-4 h-4 text-[#067A46] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-slate-800 dark:text-zinc-200 truncate">
                  {currentStreetLabel}
                </p>
                <p className="text-[10px] text-stone-500">
                  GPS exact : {profile.current_lat.toFixed(5)}°N,{" "}
                  {profile.current_lng.toFixed(5)}°E
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <button
                type="button"
                onClick={() => setGpsSharing((v) => !v)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border ${
                  gpsSharing
                    ? "bg-emerald-600/10 text-[#067A46] dark:text-emerald-300 border-emerald-600/25"
                    : "bg-stone-100 dark:bg-zinc-800 text-stone-500 border-stone-200 dark:border-zinc-700"
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                {gpsSharing ? "Partage GPS continu actif" : "Partage GPS en pause"}
              </button>

              <button
                type="button"
                disabled={refreshingGps}
                onClick={handleRefreshRealDeviceGps}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 dark:bg-zinc-800 hover:border-[#067A46] border border-stone-200 dark:border-zinc-700 text-slate-800 dark:text-zinc-200 font-bold transition-colors"
              >
                <Crosshair className="w-3.5 h-3.5 text-[#067A46]" />
                {refreshingGps ? "Lecture GPS..." : "Actualiser position GPS"}
              </button>
            </div>
          </div>
        ) : null}

        {/* TAB 1: MISSIONS & REAL OSRM STREET NAVIGATION */}
        {tab === "missions" ? (
          <div className="space-y-4">
            {profile ? (
              <LomeLiveMap
                heightClass="h-[275px]"
                center={[profile.current_lat, profile.current_lng]}
                zoom={13}
                warehouses={warehouses}
                routeLine={missionRoadRoute?.coordinates}
                drivers={[
                  {
                    id: profile.id,
                    full_name: profile.full_name,
                    vehicle_type: profile.vehicle_type,
                    vehicle_plate: profile.vehicle_plate,
                    status: profile.status,
                    lat: profile.current_lat,
                    lng: profile.current_lng,
                  },
                ]}
                orders={activeMissions.map((m) => ({
                  id: m.id,
                  order_number: m.order_number,
                  status: m.status,
                  client_name: m.client_name,
                  address: m.delivery_address,
                  lat: m.delivery_lat,
                  lng: m.delivery_lng,
                  total_fcfa: m.total_fcfa,
                  eta_minutes: m.estimated_eta_minutes,
                  assigned_driver_id: profile.id,
                }))}
              />
            ) : null}

            {activeMissions.length === 0 ? (
              <div className="p-8 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 text-center space-y-2 shadow-commercial">
                <Compass className="w-8 h-8 text-[#067A46] mx-auto" />
                <p className="text-sm font-black">
                  Aucune course active pour l&apos;instant
                </p>
                <p className="text-xs text-stone-500">
                  Restez « En ligne » : toute commande passée dans votre secteur
                  du Grand Lomé vous sera attribuée instantanément.
                </p>
              </div>
            ) : (
              activeMissions.map((m) => (
                <div
                  key={m.id}
                  className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border-2 border-[#067A46]/35 shadow-commercial-lg space-y-4 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="px-2.5 py-1 rounded-full bg-[#067A46] text-white font-black">
                        {MISSION_STATUS_FR[m.status] || m.status}
                      </span>
                      {m.requires_restock ? (
                        <span className="ml-2 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold">
                          Chargement au {m.warehouse_name}
                        </span>
                      ) : null}
                      <h2 className="text-base font-black mt-2 text-slate-900 dark:text-white">
                        {m.order_number} — {m.client_name}
                      </h2>
                      <p className="text-stone-500 dark:text-zinc-400">
                        📍 {m.delivery_address} ({m.zone_name || "Grand Lomé"})
                      </p>
                      <a
                        href={`tel:${m.client_phone}`}
                        className="inline-flex items-center gap-1 text-[#067A46] font-bold mt-1 hover:underline"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        Appeler le client ({m.client_phone})
                      </a>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-black text-[#067A46] dark:text-emerald-400">
                        +{formatFcfa(m.driver_commission_fcfa)}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        Commande : {formatFcfa(m.total_fcfa)}
                      </p>
                      <p className="text-[11px] font-bold text-amber-600 mt-0.5">
                        {m.payment_method} • {m.payment_status}
                      </p>
                    </div>
                  </div>

                  {/* Beverage Items with Real Bottle Photos */}
                  <div className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800 space-y-2">
                    <p className="font-bold text-stone-500">
                      Boissons à livrer :
                    </p>
                    {m.items.map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between gap-2.5 font-semibold"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={
                              it.image_url ||
                              "/images/products/flag-speciale.jpg"
                            }
                            alt={it.product_name}
                            className="w-9 h-9 rounded-lg object-cover shrink-0"
                          />
                          <span className="truncate">
                            {it.quantity}× {it.product_name}
                          </span>
                        </div>
                        <span className="shrink-0 font-bold">
                          {formatFcfa(it.line_total_fcfa)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Real Street Distance & Turn-by-Turn GPS Links */}
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-600/20">
                    <span className="font-bold text-slate-800 dark:text-zinc-200">
                      Itinéraire routier :{" "}
                      {missionRoadRoute
                        ? `${missionRoadRoute.distanceKm} km (~${missionRoadRoute.durationMinutes} min)`
                        : `${m.distance_km.toFixed(1)} km (~${m.estimated_eta_minutes} min)`}
                    </span>
                    <div className="flex items-center gap-3">
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&origin=${profile?.current_lat},${profile?.current_lng}&destination=${m.delivery_lat},${m.delivery_lng}&travelmode=driving`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[#067A46] dark:text-emerald-400 font-black hover:underline"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        Google Maps
                      </a>
                      <a
                        href={`https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${profile?.current_lat},${profile?.current_lng};${m.delivery_lat},${m.delivery_lng}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-stone-600 dark:text-zinc-300 font-bold hover:underline"
                      >
                        OSM Route
                      </a>
                    </div>
                  </div>

                  {/* Step 1: Accept / Reject when ASSIGNED */}
                  {m.status === "ASSIGNED" ? (
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleAcceptMission(m.id)}
                        className="py-3 rounded-xl bg-[#067A46] hover:bg-[#056339] text-white font-black text-sm shadow-sm"
                      >
                        Accepter la course
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRejectMission(m.id)}
                        className="py-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-bold text-sm"
                      >
                        Refuser
                      </button>
                    </div>
                  ) : null}

                  {/* Step 2: ACCEPTED or RESTOCKING -> EN_ROUTE */}
                  {m.status === "ACCEPTED" || m.status === "RESTOCKING" ? (
                    <button
                      type="button"
                      onClick={() => void handleAdvanceStage(m.id, "EN_ROUTE")}
                      className="w-full py-3 rounded-xl bg-[#067A46] hover:bg-[#056339] text-white font-black text-sm shadow-sm"
                    >
                      {m.status === "RESTOCKING"
                        ? "Stock chargé au dépôt → Démarrer vers le client"
                        : "Démarrer l'itinéraire vers le client"}
                    </button>
                  ) : null}

                  {/* Step 3: EN_ROUTE -> ARRIVED */}
                  {m.status === "EN_ROUTE" ? (
                    <button
                      type="button"
                      onClick={() => void handleAdvanceStage(m.id, "ARRIVED")}
                      className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-sm shadow-sm"
                    >
                      Notifier mon arrivée chez le client
                    </button>
                  ) : null}

                  {/* Step 4: ARRIVED (or EN_ROUTE) -> Proof of Delivery */}
                  {m.status === "ARRIVED" || m.status === "EN_ROUTE" ? (
                    <div className="p-4 rounded-2xl bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 space-y-3">
                      <p className="font-black text-[#067A46] dark:text-emerald-400">
                        Preuve de remise au client (Code à 4 chiffres OU
                        Signature)
                      </p>
                      <input
                        type="text"
                        maxLength={6}
                        placeholder="Code à 4 chiffres communiqué par le client"
                        value={proofCodes[m.id] || ""}
                        onChange={(e) =>
                          setProofCodes({
                            ...proofCodes,
                            [m.id]: e.target.value,
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-stone-300 dark:border-zinc-700 font-mono text-base tracking-widest text-center"
                      />

                      <SignaturePad
                        onChangeSvg={(svg) =>
                          setProofSignatures({
                            ...proofSignatures,
                            [m.id]: svg,
                          })
                        }
                      />

                      <button
                        type="button"
                        onClick={() => void handleConfirmDelivery(m.id)}
                        className="w-full py-3 rounded-xl bg-[#067A46] hover:bg-[#056339] text-white font-black text-sm shadow-md"
                      >
                        Valider la livraison ({m.payment_method})
                      </button>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        ) : null}

        {/* TAB 2: EMBEDDED VEHICLE STOCK WITH REAL PHOTOS & RESTOCK REQUEST */}
        {tab === "stock" && profile ? (
          <div className="space-y-5">
            <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black">
                  Stock embarqué dans votre véhicule ({profile.vehicle_plate})
                </h2>
                <button
                  type="button"
                  onClick={() => void loadDriverWorkspace()}
                  className="text-xs text-[#067A46] flex items-center gap-1 font-bold"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Actualiser
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {profile.stocks.map((s) => (
                  <div
                    key={s.product_id}
                    className="p-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800 flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={
                          s.image_url || "/images/products/flag-speciale.jpg"
                        }
                        alt={s.product_name}
                        className="w-10 h-10 rounded-lg object-cover shrink-0"
                      />
                      <span className="font-bold truncate">
                        {s.product_name}
                      </span>
                    </div>
                    <span className="font-black text-sm text-[#067A46] dark:text-emerald-400 px-2">
                      {s.available_quantity}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Return to Warehouse Request Form */}
            <form
              onSubmit={handleRequestStoreRestock}
              className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3 text-xs"
            >
              <h3 className="text-sm font-black flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-amber-500" />
                Demander un réapprovisionnement en dépôt Grand Lomé
              </h3>

              {warehouses.length > 0 ? (
                <select
                  value={restockWarehouseId}
                  onChange={(e) => setRestockWarehouseId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={restockProductId}
                  onChange={(e) => setRestockProductId(e.target.value)}
                  className="sm:col-span-2 px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                >
                  {profile.stocks.map((s) => (
                    <option key={s.product_id} value={s.product_id}>
                      {s.product_name} (embarqué : {s.available_quantity})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={restockQty}
                  onChange={(e) => setRestockQty(Number(e.target.value))}
                  className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black"
              >
                Transmettre la demande au Gestionnaire
              </button>
            </form>
          </div>
        ) : null}

        {/* TAB 3: EARNINGS & HISTORY */}
        {tab === "earnings" && earnings ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-4 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial">
                <p className="text-xs text-stone-500">Commissions cumulées</p>
                <p className="text-xl font-black text-[#067A46] dark:text-emerald-400 mt-1">
                  {formatFcfa(earnings.total_earnings_fcfa)}
                </p>
                <p className="text-[11px] text-stone-400 mt-1">
                  Aujourd&apos;hui : {formatFcfa(earnings.today_earnings_fcfa)}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial">
                <p className="text-xs text-stone-500">Livraisons &amp; Note</p>
                <p className="text-xl font-black mt-1">
                  {earnings.total_deliveries} courses
                </p>
                <p className="text-[11px] text-amber-500 font-bold mt-1 flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  {earnings.rating_avg.toFixed(1)} / 5 ({earnings.rating_count}{" "}
                  avis)
                </p>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-2.5 text-xs">
              <h3 className="text-sm font-black">Historique des livraisons</h3>
              {earnings.recent_deliveries.map((d) => (
                <div
                  key={d.id}
                  className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/70 dark:border-zinc-800 flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-bold">{d.order_number}</p>
                    <p className="text-stone-500">{d.delivery_address}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-black text-[#067A46] dark:text-emerald-400">
                      +{formatFcfa(d.commission_fcfa)}
                    </p>
                    <p className="text-[10px] text-stone-400">
                      Cmd {formatFcfa(d.total_fcfa)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </main>

      {/* Mobile Bottom PWA Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-stone-200 dark:border-zinc-800 bg-white/95 dark:bg-[#171A1E]/95 backdrop-blur-lg">
        <div className="max-w-md mx-auto grid grid-cols-3 h-16">
          <button
            type="button"
            onClick={() => setTab("missions")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "missions"
                ? "text-[#067A46] dark:text-emerald-400"
                : "text-stone-400"
            }`}
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>Courses ({activeMissions.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("stock")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "stock"
                ? "text-[#067A46] dark:text-emerald-400"
                : "text-stone-400"
            }`}
          >
            <Boxes className="w-5 h-5" />
            <span>Stock Véhicule</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("earnings")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "earnings"
                ? "text-[#067A46] dark:text-emerald-400"
                : "text-stone-400"
            }`}
          >
            <Wallet className="w-5 h-5" />
            <span>Gains &amp; Avis</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
