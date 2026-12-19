"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  Boxes,
  CheckCircle2,
  CloudOff,
  Compass,
  Navigation,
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
import type {
  DriverFleetItem,
  DriverStatus,
  Order,
  Warehouse,
} from "@/lib/types";

const LomeLiveMap = dynamic(() => import("@/components/maps/LomeLiveMap"), {
  ssr: false,
  loading: () => (
    <div className="h-[280px] rounded-2xl bg-slate-900/50 animate-pulse flex items-center justify-center text-xs text-cyan-400">
      Chargement de l&apos;itinéraire GPS Lomé...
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
  const [toast, setToast] = useState<string | null>(null);

  const [profile, setProfile] = useState<DriverFleetItem | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [earnings, setEarnings] = useState<EarningsData | null>(null);

  const [proofCodes, setProofCodes] = useState<Record<string, string>>({});
  const [proofSignatures, setProofSignatures] = useState<
    Record<string, string>
  >({});
  const [restockProductId, setRestockProductId] = useState<string>("");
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
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : "Mode hors ligne : affichage des dernières données connues"
      );
    }
  }, [notify, restockProductId]);

  useEffect(() => {
    if (!loading && (!user || user.role !== "DRIVER")) {
      router.replace("/");
      return;
    }
    if (user?.role === "DRIVER") {
      void loadDriverWorkspace();
    }
  }, [user, loading, router, loadDriverWorkspace]);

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
      notify("Nouvelle mission de livraison attribuée !");
      void loadDriverWorkspace();
    });
    socket.on("order:assigned", () => void loadDriverWorkspace());
    socket.on("order:status_changed", () => void loadDriverWorkspace());
    socket.on("stock:updated", () => void loadDriverWorkspace());
    socket.on("restock:updated", () => {
      notify("Votre demande de réapprovisionnement magasin a été mise à jour !");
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

  // Continuous browser Geolocation GPS watch when online & sharing active
  useEffect(() => {
    if (!gpsSharing || !profile || profile.status === "OFFLINE") return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator))
      return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const point = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          speed_kmh: pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 20,
          heading_deg: pos.coords.heading || 0,
        };
        if (!navigator.onLine) {
          enqueueLocation(point);
          return;
        }
        const socket = getRealtimeSocket();
        if (socket?.connected) {
          socket.emit("driver:ping_location", point);
        } else {
          void apiRequest("/drivers/me/location", {
            method: "POST",
            body: JSON.stringify(point),
          }).catch(() => enqueueLocation(point));
        }
      },
      () => {
        // Desktop browser without GPS hardware: silent fallback (user can also click Simulate Step)
      },
      { enableHighAccuracy: true, maximumAge: 6000, timeout: 10000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [gpsSharing, profile, enqueueLocation]);

  const activeMissions = useMemo(
    () =>
      orders.filter((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"),
    [orders]
  );

  const primaryMission = activeMissions[0] || null;

  const handleToggleStatus = async (nextStatus: DriverStatus) => {
    try {
      const updated = await apiRequest<DriverFleetItem>("/drivers/me/status", {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setProfile(updated);
      notify(`Statut passé à : ${nextStatus}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur changement de statut");
    }
  };

  // Interactive step simulation toward active order destination for instant live demo
  const handleSimulateGpsStepTowardClient = async () => {
    if (!profile) return;
    const targetLat = primaryMission ? primaryMission.delivery_lat : 6.1585;
    const targetLng = primaryMission ? primaryMission.delivery_lng : 1.2195;
    const nextLat = Number(
      (profile.current_lat + (targetLat - profile.current_lat) * 0.38).toFixed(6)
    );
    const nextLng = Number(
      (profile.current_lng + (targetLng - profile.current_lng) * 0.38).toFixed(6)
    );

    const point = {
      lat: nextLat,
      lng: nextLng,
      speed_kmh: 26,
      heading_deg: 135,
    };

    setProfile({ ...profile, current_lat: nextLat, current_lng: nextLng });

    if (!isOnline) {
      enqueueLocation(point);
      notify("Point GPS mis en file hors ligne.");
      return;
    }

    try {
      const socket = getRealtimeSocket();
      if (socket?.connected) {
        socket.emit("driver:ping_location", point);
      } else {
        await apiRequest("/drivers/me/location", {
          method: "POST",
          body: JSON.stringify(point),
        });
      }
      notify("Position GPS transmise en temps réel au client & gestionnaire !");
    } catch {
      enqueueLocation(point);
    }
  };

  const handleAcceptMission = async (orderId: string) => {
    try {
      await apiRequest(`/orders/${orderId}/accept`, { method: "POST" });
      notify("Mission acceptée ! Bonne route dans Lomé.");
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
      notify("Mission refusée et réattribuée automatiquement.");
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
      notify(`Étape ${nextStage} enregistrée hors ligne (sera synchronisée).`);
      return;
    }
    try {
      await apiRequest(`/orders/${orderId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStage }),
      });
      notify(
        nextStage === "EN_ROUTE"
          ? "Départ confirmé : le client suit votre position en direct !"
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
      notify("Livraison validée ! Stock déduit et gain crédité.");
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
          items: [{ product_id: restockProductId, quantity: restockQty }],
          notes: "Demande retour magasin depuis PWA Livreur",
        }),
      });
      notify("Demande de retour magasin envoyée au gestionnaire !");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur demande réappro");
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-cyan-400">
        Chargement de l&apos;Espace Livreur PWA...
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col pb-20">
      <TopBar
        spaceLabel="Espace Livreur PWA"
        socketConnected={socketConnected}
      />

      {/* Partial Offline Queue Banner (§11) */}
      {(!isOnline || pendingCount > 0) ? (
        <div className="bg-amber-500 text-slate-950 px-4 py-2 text-xs font-black flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CloudOff className="w-4 h-4" />
            <span>
              {!isOnline
                ? `Mode hors ligne actif — ${pendingCount} opération(s) en attente`
                : `${pendingCount} opération(s) hors ligne prêtes à synchroniser`}
            </span>
          </div>
          {isOnline && pendingCount > 0 ? (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void flushQueue()}
              className="px-2.5 py-1 rounded bg-slate-950 text-amber-400 font-bold"
            >
              {syncing ? "Sync..." : "Synchroniser maintenant"}
            </button>
          ) : null}
        </div>
      ) : null}

      {toast ? (
        <div className="fixed bottom-20 right-4 left-4 sm:left-auto z-50 px-4 py-3 rounded-2xl bg-slate-900 text-cyan-200 border border-cyan-500/40 shadow-2xl text-xs font-semibold">
          {toast}
        </div>
      ) : null}

      <main className="max-w-2xl w-full mx-auto px-4 py-5 space-y-5 flex-1">
        {/* Driver Status & GPS Control Card */}
        {profile ? (
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/85 border border-slate-200 dark:border-cyan-950/60 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h1 className="text-base font-black">{profile.full_name}</h1>
                <p className="text-xs text-slate-500">
                  {profile.vehicle_type} • <strong>{profile.vehicle_plate}</strong>{" "}
                  • ★ {profile.rating_avg.toFixed(1)}/5
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {(["AVAILABLE", "PAUSED", "OFFLINE"] as DriverStatus[]).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => void handleToggleStatus(st)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black transition-all ${
                        profile.status === st ||
                        (st === "AVAILABLE" && profile.status === "EN_ROUTE")
                          ? "bg-emerald-500 text-slate-950 shadow"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-500"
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

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setGpsSharing((v) => !v)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold ${
                  gpsSharing
                    ? "bg-cyan-500/15 text-cyan-500"
                    : "bg-slate-200 dark:bg-slate-800 text-slate-500"
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                {gpsSharing ? "GPS continu actif" : "GPS en pause"}
              </button>

              <button
                type="button"
                onClick={() => void handleSimulateGpsStepTowardClient()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 text-amber-500 border border-amber-500/30 font-bold hover:bg-amber-500/25"
              >
                <Navigation className="w-3.5 h-3.5" />
                Avancer GPS vers client
              </button>
            </div>
          </div>
        ) : null}

        {/* TAB 1: MISSIONS & NAVIGATION */}
        {tab === "missions" ? (
          <div className="space-y-4">
            {profile ? (
              <LomeLiveMap
                heightClass="h-[260px]"
                center={[profile.current_lat, profile.current_lng]}
                zoom={14}
                warehouses={warehouses}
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
              <div className="p-8 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                <Compass className="w-8 h-8 text-cyan-500 mx-auto animate-spin" />
                <p className="text-sm font-bold">
                  En attente d&apos;une nouvelle mission à Lomé
                </p>
                <p className="text-xs text-slate-500">
                  Gardez votre statut « En ligne » : dès qu&apos;un client commande à proximité, elle apparaît ici instantanément.
                </p>
              </div>
            ) : (
              activeMissions.map((m) => (
                <div
                  key={m.id}
                  className="p-5 rounded-2xl bg-white dark:bg-slate-900/90 border-2 border-cyan-500/40 shadow-lg space-y-4 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="px-2.5 py-0.5 rounded-full bg-cyan-500 text-slate-950 font-black">
                        {m.status}
                      </span>
                      {m.requires_restock ? (
                        <span className="ml-2 px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300 font-bold">
                          1. Passage Dépôt requis ({m.warehouse_name})
                        </span>
                      ) : null}
                      <h2 className="text-base font-black mt-2">
                        {m.order_number} — {m.client_name}
                      </h2>
                      <p className="text-slate-500">
                        📍 {m.delivery_address} ({m.zone_name || "Lomé"}) • 📞{" "}
                        {m.client_phone}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-black text-emerald-500">
                        +{formatFcfa(m.driver_commission_fcfa)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Total client : {formatFcfa(m.total_fcfa)}
                      </p>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 space-y-1">
                    <p className="font-bold text-slate-500">Boissons à livrer :</p>
                    {m.items.map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between font-semibold"
                      >
                        <span>
                          {it.quantity}× {it.product_name}
                        </span>
                        <span>{formatFcfa(it.line_total_fcfa)}</span>
                      </div>
                    ))}
                  </div>

                  {/* External GPS Turn-by-turn Navigation Link */}
                  <a
                    href={`https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${profile?.current_lat},${profile?.current_lng};${m.delivery_lat},${m.delivery_lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-cyan-500 font-bold hover:underline"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    Ouvrir l&apos;itinéraire détaillé (~{m.estimated_eta_minutes} min)
                  </a>

                  {/* Step 1: Accept / Reject when ASSIGNED */}
                  {m.status === "ASSIGNED" ? (
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleAcceptMission(m.id)}
                        className="py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm"
                      >
                        Accepter la course
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRejectMission(m.id)}
                        className="py-3 rounded-xl bg-rose-500/15 text-rose-400 border border-rose-500/30 font-bold text-sm"
                      >
                        Refuser
                      </button>
                    </div>
                  ) : null}

                  {/* Step 2: ACCEPTED or RESTOCKING -> EN_ROUTE */}
                  {(m.status === "ACCEPTED" || m.status === "RESTOCKING") ? (
                    <button
                      type="button"
                      onClick={() => void handleAdvanceStage(m.id, "EN_ROUTE")}
                      className="w-full py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-sm"
                    >
                      {m.status === "RESTOCKING"
                        ? "Stock chargé au dépôt → Démarrer vers le client"
                        : "Je pars en route vers le client"}
                    </button>
                  ) : null}

                  {/* Step 3: EN_ROUTE -> ARRIVED */}
                  {m.status === "EN_ROUTE" ? (
                    <button
                      type="button"
                      onClick={() => void handleAdvanceStage(m.id, "ARRIVED")}
                      className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm"
                    >
                      Je suis arrivé chez le client
                    </button>
                  ) : null}

                  {/* Step 4: ARRIVED (or EN_ROUTE) -> Proof of Delivery (Code OR Signature) */}
                  {(m.status === "ARRIVED" || m.status === "EN_ROUTE") ? (
                    <div className="p-4 rounded-xl bg-slate-100/80 dark:bg-slate-950/90 border border-slate-200 dark:border-slate-800 space-y-3">
                      <p className="font-black text-cyan-500">
                        Validation de remise au client (Code à 4 chiffres OU Signature)
                      </p>
                      <input
                        type="text"
                        maxLength={6}
                        placeholder="Code de confirmation à 4 chiffres du client"
                        value={proofCodes[m.id] || ""}
                        onChange={(e) =>
                          setProofCodes({
                            ...proofCodes,
                            [m.id]: e.target.value,
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-base tracking-widest text-center"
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
                        className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-black text-sm shadow-lg"
                      >
                        Confirmer la livraison ({m.payment_method})
                      </button>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        ) : null}

        {/* TAB 2: EMBEDDED VEHICLE STOCK & RESTOCK REQUEST */}
        {tab === "stock" && profile ? (
          <div className="space-y-5">
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900/85 border border-slate-200 dark:border-cyan-950/60 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black">
                  Stock actuellement embarqué ({profile.vehicle_plate})
                </h2>
                <button
                  type="button"
                  onClick={() => void loadDriverWorkspace()}
                  className="text-xs text-cyan-500 flex items-center gap-1 font-bold"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Actualiser
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {profile.stocks.map((s) => (
                  <div
                    key={s.product_id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: s.color_hex }}
                      />
                      <span className="font-semibold">{s.product_name}</span>
                    </div>
                    <span className="font-black text-sm text-cyan-500">
                      {s.available_quantity}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Return to Warehouse Request Form */}
            <form
              onSubmit={handleRequestStoreRestock}
              className="p-5 rounded-2xl bg-white dark:bg-slate-900/85 border border-slate-200 dark:border-cyan-950/60 space-y-3 text-xs"
            >
              <h3 className="text-sm font-black flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-amber-500" />
                Demander un retour au magasin pour réapprovisionnement
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={restockProductId}
                  onChange={(e) => setRestockProductId(e.target.value)}
                  className="sm:col-span-2 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
                >
                  {profile.stocks.map((s) => (
                    <option key={s.product_id} value={s.product_id}>
                      {s.product_name} (actuel : {s.available_quantity})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={restockQty}
                  onChange={(e) => setRestockQty(Number(e.target.value))}
                  className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black"
              >
                Envoyer la demande au Gestionnaire
              </button>
            </form>
          </div>
        ) : null}

        {/* TAB 3: EARNINGS & HISTORY */}
        {tab === "earnings" && earnings ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/85 border border-slate-200 dark:border-cyan-950/60">
                <p className="text-xs text-slate-500">Gains cumulés</p>
                <p className="text-xl font-black text-emerald-500 mt-1">
                  {formatFcfa(earnings.total_earnings_fcfa)}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Aujourd&apos;hui : {formatFcfa(earnings.today_earnings_fcfa)}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/85 border border-slate-200 dark:border-cyan-950/60">
                <p className="text-xs text-slate-500">Courses & Note</p>
                <p className="text-xl font-black mt-1">
                  {earnings.total_deliveries} courses
                </p>
                <p className="text-[11px] text-amber-400 font-bold mt-1 flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 fill-amber-400" />
                  {earnings.rating_avg.toFixed(1)} / 5 ({earnings.rating_count} avis)
                </p>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900/85 border border-slate-200 dark:border-cyan-950/60 space-y-2.5 text-xs">
              <h3 className="text-sm font-black">Historique des livraisons</h3>
              {earnings.recent_deliveries.map((d) => (
                <div
                  key={d.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between"
                >
                  <div>
                    <p className="font-bold">{d.order_number}</p>
                    <p className="text-slate-500">{d.delivery_address}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-black text-emerald-500">
                      +{formatFcfa(d.commission_fcfa)}
                    </p>
                    <p className="text-[10px] text-slate-400">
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
      <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 dark:border-cyan-950 bg-white/95 dark:bg-[#061524]/95 backdrop-blur-lg">
        <div className="max-w-md mx-auto grid grid-cols-3 h-16">
          <button
            type="button"
            onClick={() => setTab("missions")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "missions" ? "text-cyan-500" : "text-slate-400"
            }`}
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>Missions ({activeMissions.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("stock")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "stock" ? "text-cyan-500" : "text-slate-400"
            }`}
          >
            <Boxes className="w-5 h-5" />
            <span>Stock Véhicule</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("earnings")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "earnings" ? "text-cyan-500" : "text-slate-400"
            }`}
          >
            <Wallet className="w-5 h-5" />
            <span>Gains & Avis</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
