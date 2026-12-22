"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  Boxes,
  CheckCircle2,
  Clock,
  Crown,
  Map as MapIcon,
  Package,
  RefreshCw,
  Settings2,
  ShieldAlert,
  TrendingUp,
  Truck,
  Users,
} from "lucide-react";
import TopBar from "@/components/ui/TopBar";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, formatFcfa } from "@/lib/api";
import { getRealtimeSocket } from "@/lib/socket";
import type {
  ClientsAnalyticsReport,
  DashboardOverview,
  DriverFleetItem,
  Order,
  Warehouse,
  Zone,
} from "@/lib/types";

const LomeLiveMap = dynamic(() => import("@/components/maps/LomeLiveMap"), {
  ssr: false,
  loading: () => (
    <div className="h-[460px] rounded-2xl bg-stone-200/70 dark:bg-zinc-900 animate-pulse flex items-center justify-center text-xs font-bold text-[#067A46]">
      Chargement de la carte OpenStreetMap du Grand Lomé...
    </div>
  ),
});

const LomeCity3DView = dynamic(
  () => import("@/components/three/LomeCity3DView"),
  {
    ssr: false,
    loading: () => (
      <div className="h-[500px] rounded-2xl bg-[#09120e] animate-pulse flex items-center justify-center text-xs font-bold text-emerald-400">
        Initialisation 3D du Grand Lomé &amp; Environs...
      </div>
    ),
  }
);

type ManagerTab =
  | "overview"
  | "surveillance"
  | "orders"
  | "stocks"
  | "drivers"
  | "clients";

interface WarehouseStockRow {
  id: string;
  warehouse_id: string;
  warehouse_name: string;
  product_id: string;
  product_sku: string;
  product_name: string;
  image_url?: string;
  category: string;
  quantity: number;
  reserved_quantity: number;
  available_quantity: number;
  low_stock_threshold: number;
  is_low_stock: boolean;
}

interface StocksOverviewData {
  warehouse_stocks: WarehouseStockRow[];
  driver_stocks: Array<{
    driver_id: string;
    driver_name: string;
    vehicle_type: string;
    vehicle_plate: string;
    status: string;
    total_units_loaded: number;
    max_capacity_crates: number;
    items: Array<{
      product_id: string;
      product_sku: string;
      product_name: string;
      image_url?: string;
      color_hex: string;
      quantity: number;
      reserved_quantity: number;
      available_quantity: number;
    }>;
  }>;
  low_stock_count: number;
}

interface RestockReqItem {
  id: string;
  driver_id: string;
  driver_name: string;
  vehicle_plate: string;
  warehouse_id: string;
  warehouse_name: string;
  status: string;
  requested_items: Array<{
    product_id: string;
    product_name: string;
    quantity: number;
  }>;
  notes: string | null;
  created_at: string;
}

interface AlertRow {
  id: string;
  alert_type: string;
  severity: string;
  title: string;
  message: string;
  is_resolved: boolean;
  created_at: string;
}

interface AuditLogRow {
  id: string;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

interface AssignmentConfigState {
  weight_distance: number;
  weight_stock: number;
  weight_load: number;
  weight_rating: number;
  max_detour_km: number;
  reference_distance_km: number;
  offer_timeout_seconds: number;
  max_active_orders_per_driver: number;
}

export default function ManagerSpacePage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<ManagerTab>("overview");
  const [mapMode, setMapMode] = useState<"2D" | "3D">("2D");
  const [socketConnected, setSocketConnected] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<DashboardOverview | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderFilter, setOrderFilter] = useState<string>("ALL");
  const [drivers, setDrivers] = useState<DriverFleetItem[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [stocksData, setStocksData] = useState<StocksOverviewData | null>(null);
  const [restockReqs, setRestockReqs] = useState<RestockReqItem[]>([]);
  const [movements, setMovements] = useState<Array<Record<string, unknown>>>([]);
  const [clientReport, setClientReport] =
    useState<ClientsAnalyticsReport | null>(null);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [algoConfig, setAlgoConfig] = useState<AssignmentConfigState | null>(
    null
  );
  const [algoFormula, setAlgoFormula] = useState<string>("");
  const [manualAssignTargets, setManualAssignTargets] = useState<
    Record<string, string>
  >({});

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4200);
  }, []);

  const loadAllManagerData = useCallback(async () => {
    try {
      const [
        dashRes,
        ordersRes,
        driversRes,
        zonesRes,
        whRes,
        stocksRes,
        restockRes,
        movRes,
        cliRes,
        alertsRes,
        logsRes,
        cfgRes,
      ] = await Promise.all([
        apiRequest<DashboardOverview>("/analytics/dashboard"),
        apiRequest<Order[]>("/orders?limit=100"),
        apiRequest<DriverFleetItem[]>("/drivers"),
        apiRequest<Zone[]>("/zones"),
        apiRequest<Warehouse[]>("/warehouses"),
        apiRequest<StocksOverviewData>("/stocks/overview"),
        apiRequest<RestockReqItem[]>("/stocks/restock-requests"),
        apiRequest<Array<Record<string, unknown>>>("/stocks/movements?limit=40"),
        apiRequest<ClientsAnalyticsReport>("/analytics/clients"),
        apiRequest<AlertRow[]>("/surveillance/alerts"),
        apiRequest<AuditLogRow[]>("/surveillance/audit-logs?limit=40"),
        apiRequest<{
          config: AssignmentConfigState;
          formula_markdown: string;
        }>("/assignment/config"),
      ]);

      setDashboard(dashRes);
      setOrders(ordersRes);
      setDrivers(driversRes);
      setZones(zonesRes);
      setWarehouses(whRes);
      setStocksData(stocksRes);
      setRestockReqs(restockRes);
      setMovements(movRes);
      setClientReport(cliRes);
      setAlerts(alertsRes);
      setAuditLogs(logsRes);
      setAlgoConfig(cfgRes.config);
      setAlgoFormula(cfgRes.formula_markdown);
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : "Erreur de chargement des données gestionnaire"
      );
    }
  }, [notify]);

  useEffect(() => {
    if (!loading && (!user || user.role !== "MANAGER")) {
      router.replace("/");
      return;
    }
    if (user?.role === "MANAGER") {
      void loadAllManagerData();
    }
  }, [user, loading, router, loadAllManagerData]);

  // Real-time Socket.IO subscriptions across all spaces
  useEffect(() => {
    if (!user || user.role !== "MANAGER") return;
    const socket = getRealtimeSocket();
    if (!socket) return;

    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    setSocketConnected(socket.connected);

    const onDriverLocation = (payload: {
      driver_id: string;
      lat: number;
      lng: number;
      speed_kmh: number;
      heading_deg: number;
      status: DriverFleetItem["status"];
    }) => {
      setDrivers((prev) =>
        prev.map((d) =>
          d.id === payload.driver_id
            ? {
                ...d,
                current_lat: payload.lat,
                current_lng: payload.lng,
                speed_kmh: payload.speed_kmh,
                heading_deg: payload.heading_deg,
                status: payload.status || d.status,
              }
            : d
        )
      );
    };

    const onRefreshNeeded = (label?: string) => {
      if (label) notify(label);
      void loadAllManagerData();
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("driver:location", onDriverLocation);
    socket.on("driver:status_changed", () => onRefreshNeeded());
    socket.on("order:created", (e: { order?: { order_number?: string } }) =>
      onRefreshNeeded(
        `Nouvelle commande reçue : ${e.order?.order_number || ""}`
      )
    );
    socket.on("order:assigned", () => onRefreshNeeded());
    socket.on("order:status_changed", () => onRefreshNeeded());
    socket.on("stock:updated", () => onRefreshNeeded());
    socket.on("restock:updated", () =>
      onRefreshNeeded("Demande de réapprovisionnement mise à jour")
    );
    socket.on("payment:updated", () => onRefreshNeeded());
    socket.on("alert:created", (e: { alert?: { title?: string } }) =>
      onRefreshNeeded(`Alerte : ${e.alert?.title || "Nouvelle alerte"}`)
    );
    socket.on("alert:resolved", () => onRefreshNeeded());
    socket.on("analytics:updated", () => onRefreshNeeded());

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("driver:location", onDriverLocation);
      socket.off("driver:status_changed");
      socket.off("order:created");
      socket.off("order:assigned");
      socket.off("order:status_changed");
      socket.off("stock:updated");
      socket.off("restock:updated");
      socket.off("payment:updated");
      socket.off("alert:created");
      socket.off("alert:resolved");
      socket.off("analytics:updated");
    };
  }, [user, loadAllManagerData, notify]);

  const filteredOrders = useMemo(() => {
    if (orderFilter === "ALL") return orders;
    return orders.filter((o) => o.status === orderFilter);
  }, [orders, orderFilter]);

  const activeMapOrders = useMemo(
    () =>
      orders
        .filter((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED")
        .map((o) => ({
          id: o.id,
          order_number: o.order_number,
          status: o.status,
          client_name: o.client_name,
          address: o.delivery_address,
          lat: o.delivery_lat,
          lng: o.delivery_lng,
          total_fcfa: o.total_fcfa,
          eta_minutes: o.estimated_eta_minutes,
          assigned_driver_id: o.driver?.id || null,
        })),
    [orders]
  );

  const mapDrivers = useMemo(
    () =>
      drivers.map((d) => ({
        id: d.id,
        full_name: d.full_name,
        vehicle_type: d.vehicle_type,
        vehicle_plate: d.vehicle_plate,
        status: d.status,
        lat: d.current_lat,
        lng: d.current_lng,
        active_orders_count: d.active_orders_count,
        rating_avg: d.rating_avg,
      })),
    [drivers]
  );

  const handleReplenishWarehouse = async (row: WarehouseStockRow) => {
    try {
      await apiRequest("/stocks/warehouse/replenish", {
        method: "POST",
        body: JSON.stringify({
          warehouse_id: row.warehouse_id,
          product_id: row.product_id,
          quantity_added: 30,
          reason: "Réapprovisionnement rapide Gestionnaire (+30)",
        }),
      });
      notify(`+30 unités ajoutées au dépôt pour ${row.product_name}`);
      await loadAllManagerData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur réapprovisionnement");
    }
  };

  const handleLoadVehicleQuick = async (
    driverId: string,
    productId: string,
    productName: string
  ) => {
    const mainWh = warehouses.find((w) => w.is_main) || warehouses[0];
    if (!mainWh) return;
    try {
      await apiRequest(`/stocks/drivers/${driverId}/load`, {
        method: "POST",
        body: JSON.stringify({
          warehouse_id: mainWh.id,
          items: [{ product_id: productId, quantity: 5 }],
          reason: "Chargement véhicule depuis tableau de bord",
        }),
      });
      notify(`+5 ${productName} chargés dans le véhicule`);
      await loadAllManagerData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur chargement véhicule");
    }
  };

  const handleResolveRestock = async (
    reqId: string,
    decision: "COMPLETED" | "REJECTED"
  ) => {
    try {
      await apiRequest(`/stocks/restock-requests/${reqId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: decision }),
      });
      notify(
        decision === "COMPLETED"
          ? "Véhicule réapprovisionné avec succès !"
          : "Demande refusée."
      );
      await loadAllManagerData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur traitement demande");
    }
  };

  const handleAutoAssignOrder = async (orderId: string) => {
    try {
      await apiRequest(`/assignment/orders/${orderId}/auto-assign`, {
        method: "POST",
      });
      notify("Algorithme d'attribution exécuté avec succès.");
      await loadAllManagerData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur auto-attribution");
    }
  };

  const handleManualAssignOrder = async (orderId: string) => {
    const targetDriverId = manualAssignTargets[orderId];
    if (!targetDriverId) {
      notify("Sélectionnez d'abord un livreur cible.");
      return;
    }
    try {
      await apiRequest(`/assignment/orders/${orderId}/manual-assign`, {
        method: "POST",
        body: JSON.stringify({
          driver_id: targetDriverId,
          note: "Attribution forcée depuis l'espace Gestionnaire",
        }),
      });
      notify("Commande attribuée manuellement en temps réel !");
      await loadAllManagerData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur attribution manuelle");
    }
  };

  const handleResolveAlert = async (alertId: string) => {
    try {
      await apiRequest(`/surveillance/alerts/${alertId}/resolve`, {
        method: "PATCH",
      });
      notify("Alerte marquée comme résolue.");
      await loadAllManagerData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur résolution alerte");
    }
  };

  const handleSaveAlgoConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!algoConfig) return;
    try {
      await apiRequest("/assignment/config", {
        method: "PUT",
        body: JSON.stringify(algoConfig),
      });
      notify("Pondérations de l'algorithme d'attribution mises à jour !");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur sauvegarde score");
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm font-bold text-[#067A46]">
        Chargement de l&apos;Espace Gestionnaire ESSIVIVI...
      </div>
    );
  }

  const navItems: Array<{
    id: ManagerTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: "overview",
      label: "Dashboard Global",
      icon: <BarChart3 className="w-4 h-4" />,
    },
    {
      id: "surveillance",
      label: "Surveillance & Ville 3D",
      icon: <MapIcon className="w-4 h-4" />,
      badge: alerts.length || undefined,
    },
    {
      id: "orders",
      label: "Commandes & Attribution",
      icon: <Package className="w-4 h-4" />,
      badge: dashboard?.active_orders_count || undefined,
    },
    {
      id: "stocks",
      label: "Stocks Dépôts & Véhicules",
      icon: <Boxes className="w-4 h-4" />,
      badge:
        restockReqs.filter((r) => r.status === "PENDING").length || undefined,
    },
    {
      id: "drivers",
      label: "Flotte Grand Lomé",
      icon: <Truck className="w-4 h-4" />,
    },
    {
      id: "clients",
      label: "Analyse Clients",
      icon: <Users className="w-4 h-4" />,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <TopBar
        spaceLabel="Direction & Gestion"
        socketConnected={socketConnected}
        extraRight={
          <button
            type="button"
            onClick={() => void loadAllManagerData()}
            className="p-2 rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-900 hover:border-[#067A46] transition-colors"
            title="Actualiser les données"
          >
            <RefreshCw className="w-4 h-4 text-[#067A46] dark:text-emerald-400" />
          </button>
        }
      />

      {toast ? (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl bg-slate-900 text-white border border-emerald-500/40 shadow-2xl text-xs font-bold">
          {toast}
        </div>
      ) : null}

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6 flex-1">
        {/* Sub-navigation tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {navItems.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
                  active
                    ? "bg-[#067A46] text-white border-[#067A46] shadow-md shadow-emerald-700/15"
                    : "bg-white dark:bg-[#1A1D21] text-slate-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-[#067A46]"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.badge ? (
                  <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-amber-400 text-slate-950 font-black">
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* TAB 1: GLOBAL DASHBOARD */}
        {activeTab === "overview" && dashboard ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-stone-500 dark:text-zinc-400">
                    Chiffre d&apos;affaires cumulé
                  </span>
                  <TrendingUp className="w-4 h-4 text-[#067A46]" />
                </div>
                <p className="text-2xl font-black mt-2 text-[#067A46] dark:text-emerald-400">
                  {formatFcfa(dashboard.revenue_total_fcfa)}
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  Aujourd&apos;hui :{" "}
                  <strong className="text-slate-900 dark:text-white">
                    {formatFcfa(dashboard.revenue_today_fcfa)}
                  </strong>
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-stone-500 dark:text-zinc-400">
                    Commandes en cours
                  </span>
                  <Clock className="w-4 h-4 text-amber-500" />
                </div>
                <p className="text-2xl font-black mt-2 text-slate-900 dark:text-white">
                  {dashboard.active_orders_count}
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  File d&apos;attente :{" "}
                  <strong>{dashboard.queued_orders_count}</strong>
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-stone-500 dark:text-zinc-400">
                    Livraisons confirmées
                  </span>
                  <CheckCircle2 className="w-4 h-4 text-[#067A46]" />
                </div>
                <p className="text-2xl font-black mt-2 text-slate-900 dark:text-white">
                  {dashboard.delivered_total_count}
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  Livraisons du jour :{" "}
                  <strong>{dashboard.delivered_today_count}</strong>
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-stone-500 dark:text-zinc-400">
                    Flotte &amp; Alertes actives
                  </span>
                  <ShieldAlert className="w-4 h-4 text-amber-500" />
                </div>
                <p className="text-2xl font-black mt-2 text-slate-900 dark:text-white">
                  {dashboard.online_drivers_count} /{" "}
                  {dashboard.total_drivers_count}{" "}
                  <span className="text-sm font-semibold text-stone-400">
                    en ligne
                  </span>
                </p>
                <p className="text-xs text-amber-600 dark:text-amber-400 font-bold mt-1">
                  {dashboard.unresolved_alerts_count} alerte(s) ouverte(s)
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Revenue by Grand Lomé Zone */}
              <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
                <h2 className="text-sm font-black flex items-center gap-2">
                  <MapIcon className="w-4 h-4 text-[#067A46]" />
                  Chiffre d&apos;affaires par zone du Grand Lomé
                </h2>
                <div className="space-y-2">
                  {dashboard.revenue_by_zone.map((zr) => (
                    <div
                      key={zr.zone_name}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/60 dark:border-zinc-800 text-xs"
                    >
                      <div>
                        <p className="font-bold">{zr.zone_name}</p>
                        <p className="text-stone-500">
                          {zr.orders_count} livraison(s)
                        </p>
                      </div>
                      <span className="font-black text-[#067A46] dark:text-emerald-400">
                        {formatFcfa(zr.revenue_fcfa)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Top Beverage Products with Real Photos */}
              <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
                <h2 className="text-sm font-black flex items-center gap-2">
                  <Award className="w-4 h-4 text-amber-500" />
                  Boissons les plus commandées
                </h2>
                <div className="space-y-2">
                  {dashboard.top_products.map((tp) => (
                    <div
                      key={tp.product_name}
                      className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/60 dark:border-zinc-800 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={
                            tp.image_url ||
                            "/images/products/flag-speciale.jpg"
                          }
                          alt={tp.product_name}
                          className="w-10 h-10 rounded-lg object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-bold truncate">
                            {tp.product_name}
                          </p>
                          <p className="text-stone-500">
                            {tp.units_sold} casiers / packs vendus
                          </p>
                        </div>
                      </div>
                      <span className="font-black whitespace-nowrap">
                        {formatFcfa(tp.revenue_fcfa)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Active Alerts Quick Panel */}
              <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
                <h2 className="text-sm font-black flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500" />
                  Alertes opérationnelles en direct
                </h2>
                {alerts.length === 0 ? (
                  <p className="text-xs text-stone-500 py-6 text-center">
                    Aucune alerte en attente. Exploitation nominale sur Lomé.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                    {alerts.map((al) => (
                      <div
                        key={al.id}
                        className="p-3 rounded-xl border border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/20 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-amber-800 dark:text-amber-300">
                            {al.title}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleResolveAlert(al.id)}
                            className="px-2.5 py-0.5 rounded-lg bg-[#067A46] text-white font-bold"
                          >
                            Résoudre
                          </button>
                        </div>
                        <p className="text-slate-600 dark:text-zinc-300 text-[11px]">
                          {al.message}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 2: LIVE SURVEILLANCE (2D OSRM GRAND LOME + 3D CITY + AUDIT LOG) */}
        {activeTab === "surveillance" ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black">
                  Supervision Géospatiale Temps Réel — Grand Lomé &amp; Environs
                </h2>
                <p className="text-xs text-stone-500 dark:text-zinc-400">
                  Positions GPS en direct, itinéraires routiers OSRM, 12 zones
                  DAGL et 3 dépôts ESSIVIVI.
                </p>
              </div>
              <div className="inline-flex rounded-xl p-1 bg-stone-200/80 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setMapMode("2D")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    mapMode === "2D"
                      ? "bg-[#067A46] text-white shadow-sm"
                      : "text-slate-600 dark:text-zinc-300"
                  }`}
                >
                  Carte Routière 2D (OSM)
                </button>
                <button
                  type="button"
                  onClick={() => setMapMode("3D")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    mapMode === "3D"
                      ? "bg-[#067A46] text-white shadow-sm"
                      : "text-slate-600 dark:text-zinc-300"
                  }`}
                >
                  Grand Lomé 3D (WebGL)
                </button>
              </div>
            </div>

            {mapMode === "2D" ? (
              <LomeLiveMap
                heightClass="h-[480px]"
                zoom={12}
                zones={zones}
                warehouses={warehouses}
                drivers={mapDrivers}
                orders={activeMapOrders}
              />
            ) : (
              <LomeCity3DView
                zones={zones}
                warehouses={warehouses}
                drivers={mapDrivers}
                orders={activeMapOrders}
              />
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Alerts List */}
              <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
                <h3 className="text-sm font-black flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-500" />
                  Alertes actives ({alerts.length})
                </h3>
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {alerts.length === 0 ? (
                    <p className="text-xs text-stone-500">
                      Aucune anomalie détectée.
                    </p>
                  ) : (
                    alerts.map((a) => (
                      <div
                        key={a.id}
                        className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 flex items-start justify-between gap-3 text-xs"
                      >
                        <div>
                          <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 mr-2">
                            {a.alert_type}
                          </span>
                          <span className="font-bold">{a.title}</span>
                          <p className="text-stone-500 mt-1">{a.message}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleResolveAlert(a.id)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600/15 text-[#067A46] dark:text-emerald-300 font-bold shrink-0"
                        >
                          Acquitter
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Immutable Audit Log */}
              <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
                <h3 className="text-sm font-black flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#067A46]" />
                  Journal d&apos;activité &amp; Audit de sécurité
                </h3>
                <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                  {auditLogs.map((lg) => (
                    <div
                      key={lg.id}
                      className="p-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/60 dark:border-zinc-800 flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-mono font-bold text-[#067A46] dark:text-emerald-400">
                          {lg.action}
                        </span>
                        <span className="text-stone-400 ml-2">
                          ({lg.actor_role || "SYSTEM"} • {lg.entity_type})
                        </span>
                      </div>
                      <span className="text-[11px] text-stone-500 whitespace-nowrap">
                        {new Date(lg.created_at).toLocaleTimeString("fr-FR")}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 3: ORDERS MANAGEMENT & CONFIGURABLE ASSIGNMENT ALGORITHM */}
        {activeTab === "orders" ? (
          <div className="space-y-6">
            {algoConfig ? (
              <form
                onSubmit={handleSaveAlgoConfig}
                className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-[#067A46]/30 shadow-commercial space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-black flex items-center gap-2">
                      <Settings2 className="w-4 h-4 text-[#067A46]" />
                      Paramétrage du Score de l&apos;Algorithme d&apos;Attribution
                      PostGIS
                    </h2>
                    <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5">
                      {algoFormula}
                    </p>
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#067A46] hover:bg-[#056339] text-white text-xs font-black transition-colors"
                  >
                    Enregistrer les pondérations
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-stone-500 font-semibold">
                      Poids Distance
                    </span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      value={algoConfig.weight_distance}
                      onChange={(e) =>
                        setAlgoConfig({
                          ...algoConfig,
                          weight_distance: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-stone-500 font-semibold">
                      Poids Stock
                    </span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      value={algoConfig.weight_stock}
                      onChange={(e) =>
                        setAlgoConfig({
                          ...algoConfig,
                          weight_stock: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-stone-500 font-semibold">
                      Poids Charge
                    </span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      value={algoConfig.weight_load}
                      onChange={(e) =>
                        setAlgoConfig({
                          ...algoConfig,
                          weight_load: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-stone-500 font-semibold">
                      Poids Note ★
                    </span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      value={algoConfig.weight_rating}
                      onChange={(e) =>
                        setAlgoConfig({
                          ...algoConfig,
                          weight_rating: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-stone-500 font-semibold">
                      Détour max (km)
                    </span>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="30"
                      value={algoConfig.max_detour_km}
                      onChange={(e) =>
                        setAlgoConfig({
                          ...algoConfig,
                          max_detour_km: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-stone-500 font-semibold">
                      Timeout offre (s)
                    </span>
                    <input
                      type="number"
                      min="10"
                      max="300"
                      value={algoConfig.offer_timeout_seconds}
                      onChange={(e) =>
                        setAlgoConfig({
                          ...algoConfig,
                          offer_timeout_seconds: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                    />
                  </label>
                </div>
              </form>
            ) : null}

            {/* Filter pills */}
            <div className="flex flex-wrap gap-2">
              {[
                "ALL",
                "QUEUED",
                "ASSIGNED",
                "RESTOCKING",
                "EN_ROUTE",
                "ARRIVED",
                "DELIVERED",
              ].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setOrderFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                    orderFilter === st
                      ? "bg-[#067A46] text-white border-[#067A46]"
                      : "bg-white dark:bg-[#1A1D21] border-stone-200 dark:border-zinc-800"
                  }`}
                >
                  {st === "ALL" ? `Toutes (${orders.length})` : st}
                </button>
              ))}
            </div>

            {/* Orders list */}
            <div className="space-y-3">
              {filteredOrders.map((o) => (
                <div
                  key={o.id}
                  className="p-4 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-sm text-[#067A46] dark:text-emerald-400">
                        {o.order_number}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full font-bold bg-emerald-600/10 text-[#067A46] dark:text-emerald-300 border border-emerald-600/20">
                        {o.status}
                      </span>
                      {o.requires_restock ? (
                        <span className="px-2 py-0.5 rounded-full font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                          Passage Dépôt Requis
                        </span>
                      ) : null}
                      <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-zinc-800 font-semibold">
                        {o.payment_method} • {o.payment_status}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-zinc-300">
                      Client : <strong>{o.client_name}</strong> ({o.client_phone}
                      ) • 📍 {o.delivery_address} ({o.zone_name || "Grand Lomé"})
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {o.items.map((i) => (
                        <div
                          key={i.id}
                          className="inline-flex items-center gap-1.5 pr-2 rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200/70 dark:border-zinc-800 overflow-hidden"
                        >
                          <img
                            src={
                              i.image_url ||
                              "/images/products/flag-speciale.jpg"
                            }
                            alt={i.product_name}
                            className="w-7 h-7 object-cover"
                          />
                          <span className="font-semibold">
                            {i.quantity}× {i.product_name}
                          </span>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-stone-500">
                      Livreur :{" "}
                      <strong>
                        {o.driver
                          ? `${o.driver.full_name} (${o.driver.vehicle_plate})`
                          : "Non attribué"}
                      </strong>{" "}
                      {o.assignment_score
                        ? `• Score algo : ${o.assignment_score}/100`
                        : ""}{" "}
                      • Code remise : <strong>{o.confirmation_code}</strong>
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                    <div className="text-right mr-2">
                      <p className="text-base font-black text-[#067A46] dark:text-emerald-400">
                        {formatFcfa(o.total_fcfa)}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        ETA ~{o.estimated_eta_minutes} min (
                        {o.distance_km.toFixed(1)} km)
                      </p>
                    </div>

                    {o.status !== "DELIVERED" && o.status !== "CANCELLED" ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleAutoAssignOrder(o.id)}
                          className="px-3 py-2 rounded-xl bg-emerald-600/10 text-[#067A46] dark:text-emerald-300 border border-emerald-600/25 font-bold hover:bg-emerald-600/20"
                        >
                          Auto-attribuer
                        </button>
                        <select
                          value={manualAssignTargets[o.id] || ""}
                          onChange={(e) =>
                            setManualAssignTargets({
                              ...manualAssignTargets,
                              [o.id]: e.target.value,
                            })
                          }
                          className="px-2.5 py-2 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                        >
                          <option value="">Assigner livreur...</option>
                          {drivers.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.full_name} ({d.status})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleManualAssignOrder(o.id)}
                          className="px-3 py-2 rounded-xl bg-amber-500 text-slate-950 font-black hover:bg-amber-600"
                        >
                          Assigner
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* TAB 4: WAREHOUSE & VEHICLE STOCKS WITH REAL PRODUCT PHOTOS */}
        {activeTab === "stocks" && stocksData ? (
          <div className="space-y-6">
            {/* Pending Driver Restock Requests */}
            <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
              <h2 className="text-sm font-black">
                Demandes de réapprovisionnement des livreurs (
                {restockReqs.length})
              </h2>
              {restockReqs.length === 0 ? (
                <p className="text-xs text-stone-500">
                  Aucune demande de réapprovisionnement en attente.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {restockReqs.map((rq) => (
                    <div
                      key={rq.id}
                      className="p-3.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold">
                          {rq.driver_name} ({rq.vehicle_plate}) →{" "}
                          {rq.warehouse_name}
                        </span>
                        <span className="px-2 py-0.5 rounded-full font-bold bg-amber-500/20 text-amber-700 dark:text-amber-300">
                          {rq.status}
                        </span>
                      </div>
                      <p className="text-stone-500">
                        Articles :{" "}
                        {rq.requested_items
                          .map((i) => `${i.quantity}× ${i.product_name}`)
                          .join(", ")}
                      </p>
                      {rq.status === "PENDING" ? (
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              void handleResolveRestock(rq.id, "COMPLETED")
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#067A46] text-white font-black"
                          >
                            Valider &amp; Charger véhicule
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleResolveRestock(rq.id, "REJECTED")
                            }
                            className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-600 font-bold"
                          >
                            Refuser
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Warehouse Inventory */}
            <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
              <h2 className="text-sm font-black">
                Stocks Dépôts ESSIVIVI (Tokoin • Agoè-Assiyéyé • Baguida)
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {stocksData.warehouse_stocks.map((ws) => (
                  <div
                    key={ws.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-2.5 ${
                      ws.is_low_stock
                        ? "border-rose-500/50 bg-rose-50/50 dark:bg-rose-950/20"
                        : "border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-900"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={
                          ws.image_url || "/images/products/flag-speciale.jpg"
                        }
                        alt={ws.product_name}
                        className="w-11 h-11 rounded-lg object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-bold truncate">{ws.product_name}</p>
                        <p className="text-[10px] text-stone-500 truncate">
                          {ws.warehouse_name}
                        </p>
                        <p className="mt-0.5">
                          Dispo :{" "}
                          <strong
                            className={
                              ws.is_low_stock
                                ? "text-rose-600 font-black"
                                : "text-[#067A46] dark:text-emerald-400 font-black"
                            }
                          >
                            {ws.available_quantity}
                          </strong>{" "}
                          <span className="text-stone-400">
                            (seuil {ws.low_stock_threshold})
                          </span>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleReplenishWarehouse(ws)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#067A46]/10 text-[#067A46] dark:text-emerald-300 border border-[#067A46]/25 font-bold hover:bg-[#067A46]/20 shrink-0"
                    >
                      +30
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Embedded Vehicle Stocks per Driver */}
            <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-4">
              <h2 className="text-sm font-black">
                Stock embarqué en temps réel dans les véhicules des livreurs
              </h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {stocksData.driver_stocks.map((ds) => (
                  <div
                    key={ds.driver_id}
                    className="p-4 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-black text-sm">{ds.driver_name}</p>
                        <p className="text-stone-500">
                          {ds.vehicle_type} • {ds.vehicle_plate} • {ds.status}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-emerald-600/10 text-[#067A46] dark:text-emerald-300 font-bold">
                        {ds.total_units_loaded} / {ds.max_capacity_crates}{" "}
                        casiers
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
                      {ds.items.map((it) => (
                        <div
                          key={it.product_id}
                          className="p-2 rounded-lg bg-white dark:bg-[#1A1D21] border border-stone-200/70 dark:border-zinc-800 flex items-center justify-between gap-1.5"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <img
                              src={
                                it.image_url ||
                                "/images/products/flag-speciale.jpg"
                              }
                              alt={it.product_name}
                              className="w-7 h-7 rounded object-cover shrink-0"
                            />
                            <span className="truncate font-semibold">
                              {it.product_name.split("(")[0]}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <strong>{it.available_quantity}</strong>
                            <button
                              type="button"
                              onClick={() =>
                                void handleLoadVehicleQuick(
                                  ds.driver_id,
                                  it.product_id,
                                  it.product_name
                                )
                              }
                              className="px-1.5 py-0.5 rounded bg-emerald-600/15 text-[#067A46] dark:text-emerald-300 font-bold text-[10px]"
                              title="Charger +5 depuis le dépôt central"
                            >
                              +5
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Stock Movements Ledger */}
            <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
              <h2 className="text-sm font-black">
                Historique des mouvements de stock
              </h2>
              <div className="space-y-1.5 max-h-64 overflow-y-auto text-xs">
                {movements.map((m) => (
                  <div
                    key={String(m.id)}
                    className="p-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/60 dark:border-zinc-800 flex items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-bold">{String(m.product_name)}</span>{" "}
                      <span className="text-stone-400">
                        ({String(m.movement_type)}) — {String(m.reason)}
                      </span>
                    </div>
                    <span
                      className={`font-black ${
                        Number(m.quantity_delta) >= 0
                          ? "text-[#067A46] dark:text-emerald-400"
                          : "text-rose-600"
                      }`}
                    >
                      {Number(m.quantity_delta) > 0
                        ? `+${String(m.quantity_delta)}`
                        : String(m.quantity_delta)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 5: DRIVERS FLEET */}
        {activeTab === "drivers" ? (
          <div className="space-y-6">
            <LomeLiveMap
              heightClass="h-[380px]"
              zoom={12}
              zones={zones}
              warehouses={warehouses}
              drivers={mapDrivers}
              orders={activeMapOrders}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {drivers.map((d) => (
                <div
                  key={d.id}
                  className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3 text-xs"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-sm font-black">{d.full_name}</h3>
                      <p className="text-stone-500">
                        {d.phone} • {d.vehicle_type} ({d.vehicle_plate})
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full font-bold bg-emerald-600/10 text-[#067A46] dark:text-emerald-300">
                      {d.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 text-center">
                    <div>
                      <p className="text-stone-400 text-[10px]">Livraisons</p>
                      <p className="font-black text-sm">{d.total_deliveries}</p>
                    </div>
                    <div>
                      <p className="text-stone-400 text-[10px]">Note client</p>
                      <p className="font-black text-sm text-amber-500">
                        ★ {d.rating_avg.toFixed(1)}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-400 text-[10px]">En cours</p>
                      <p className="font-black text-sm">
                        {d.active_orders_count}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-stone-500">
                    <span>
                      GPS : {d.current_lat.toFixed(4)}°N,{" "}
                      {d.current_lng.toFixed(4)}°E
                    </span>
                    <span className="font-bold text-[#067A46] dark:text-emerald-400">
                      Gains : {formatFcfa(d.total_earnings_fcfa)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* TAB 6: CLIENT ANALYTICS */}
        {activeTab === "clients" && clientReport ? (
          <div className="space-y-6">
            {clientReport.favorite_client ? (
              <div className="p-6 rounded-3xl bg-gradient-to-r from-[#067A46] to-[#045230] text-white flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-commercial-lg">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400 text-slate-950 text-xs font-black">
                    <Crown className="w-3.5 h-3.5" />
                    CLIENT FAVORI #1 DU GRAND LOMÉ
                  </div>
                  <h2 className="text-xl font-black">
                    {clientReport.favorite_client.business_name ||
                      clientReport.favorite_client.full_name}
                  </h2>
                  <p className="text-xs text-emerald-100">
                    Responsable : {clientReport.favorite_client.full_name} •{" "}
                    {clientReport.favorite_client.phone} • Zone{" "}
                    <strong>{clientReport.favorite_client.zone_name}</strong>
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {clientReport.favorite_client.favorite_products.map(
                      (fp) => (
                        <span
                          key={fp.product_id}
                          className="inline-flex items-center gap-1.5 pr-2.5 rounded-lg bg-white/15 text-xs font-bold overflow-hidden"
                        >
                          {fp.image_url ? (
                            <img
                              src={fp.image_url}
                              alt={fp.product_name}
                              className="w-7 h-7 object-cover"
                            />
                          ) : null}
                          <span>
                            {fp.product_name} ({fp.total_units})
                          </span>
                        </span>
                      )
                    )}
                  </div>
                </div>
                <div className="flex gap-3 shrink-0">
                  <div className="p-3.5 rounded-2xl bg-black/25 text-center">
                    <p className="text-[11px] text-emerald-100">Régularité</p>
                    <p className="text-lg font-black text-amber-300">
                      {clientReport.favorite_client.regularity_score}%
                    </p>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-black/25 text-center">
                    <p className="text-[11px] text-emerald-100">Commandes</p>
                    <p className="text-lg font-black text-white">
                      {clientReport.favorite_client.total_orders}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-black/25 text-center">
                    <p className="text-[11px] text-emerald-100">Volume</p>
                    <p className="text-lg font-black text-amber-300">
                      {formatFcfa(
                        clientReport.favorite_client.total_spent_fcfa
                      )}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
                <h3 className="text-sm font-black">
                  Clients les plus réguliers (Indice de fidélité)
                </h3>
                <div className="space-y-2 text-xs">
                  {clientReport.most_regular_clients.map((c, idx) => (
                    <div
                      key={c.user_id}
                      className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/60 dark:border-zinc-800 flex items-center justify-between"
                    >
                      <div>
                        <span className="font-black text-[#067A46] mr-2">
                          #{idx + 1}
                        </span>
                        <span className="font-bold">
                          {c.business_name || c.full_name}
                        </span>
                        <span className="text-stone-400 ml-2">
                          ({c.zone_name || "Grand Lomé"})
                        </span>
                      </div>
                      <span className="font-black text-amber-600">
                        {c.regularity_score}% régulier
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
                <h3 className="text-sm font-black">
                  Clients les plus fréquents (Nombre de commandes)
                </h3>
                <div className="space-y-2 text-xs">
                  {clientReport.most_frequent_clients.map((c, idx) => (
                    <div
                      key={c.user_id}
                      className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/60 dark:border-zinc-800 flex items-center justify-between"
                    >
                      <div>
                        <span className="font-black text-[#067A46] mr-2">
                          #{idx + 1}
                        </span>
                        <span className="font-bold">
                          {c.business_name || c.full_name}
                        </span>
                      </div>
                      <span className="font-black">
                        {c.total_orders} cmd • {formatFcfa(c.total_spent_fcfa)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3">
              <h3 className="text-sm font-black">
                Historique détaillé &amp; boissons préférées par client
              </h3>
              <div className="space-y-3">
                {clientReport.clients_who_ordered.map((c) => (
                  <div
                    key={c.user_id}
                    className="p-4 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-black text-sm">
                          {c.business_name || c.full_name}
                        </span>{" "}
                        <span className="px-2 py-0.5 rounded bg-emerald-600/10 text-[#067A46] dark:text-emerald-300 font-bold ml-1">
                          {c.client_type}
                        </span>
                        <p className="text-stone-500">
                          {c.default_address} • {c.phone}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-black text-[#067A46] dark:text-emerald-400">
                          {formatFcfa(c.total_spent_fcfa)}
                        </p>
                        <p className="text-stone-400">
                          {c.total_orders} commande(s) • {c.loyalty_points} pts
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-stone-600 dark:text-zinc-300">
                        Boissons préférées :
                      </strong>
                      {c.favorite_products.map((p) => (
                        <span
                          key={p.product_id}
                          className="inline-flex items-center gap-1.5 pr-2.5 rounded-lg bg-white dark:bg-[#1A1D21] border border-stone-200/80 dark:border-zinc-800 overflow-hidden font-semibold"
                        >
                          {p.image_url ? (
                            <img
                              src={p.image_url}
                              alt={p.product_name}
                              className="w-6 h-6 object-cover"
                            />
                          ) : null}
                          <span>
                            {p.product_name} ({p.total_units})
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
