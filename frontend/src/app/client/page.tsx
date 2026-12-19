"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  Clock,
  Crosshair,
  History,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Star,
} from "lucide-react";
import TopBar from "@/components/ui/TopBar";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, formatFcfa } from "@/lib/api";
import { getRealtimeSocket } from "@/lib/socket";
import type { Order, PaymentMethod, Product, Zone } from "@/lib/types";

const LomeLiveMap = dynamic(() => import("@/components/maps/LomeLiveMap"), {
  ssr: false,
  loading: () => (
    <div className="h-[260px] rounded-2xl bg-slate-900/50 animate-pulse flex items-center justify-center text-xs text-cyan-400">
      Chargement de la carte de Lomé...
    </div>
  ),
});

type ClientTab = "catalog" | "tracking" | "history";

interface RecommendationItem {
  id: string;
  sku: string;
  name: string;
  brand: string;
  category: string;
  unit_price_fcfa: number;
  color_hex: string;
  reason: string;
}

export default function ClientSpacePage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [tab, setTab] = useState<ClientTab>("catalog");
  const [socketConnected, setSocketConnected] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>(
    []
  );
  const [orders, setOrders] = useState<Order[]>([]);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("ALL");
  const [cart, setCart] = useState<Record<string, number>>({});

  const [deliveryAddress, setDeliveryAddress] = useState<string>(
    "Tokoin Habitat, Lomé"
  );
  const [deliveryCoords, setDeliveryCoords] = useState<{
    lat: number;
    lng: number;
  }>({ lat: 6.1565, lng: 1.219 });
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("TMONEY");
  const [paymentPhone, setPaymentPhone] = useState<string>("");
  const [deliveryNotes, setDeliveryNotes] = useState<string>("");
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Interactive Mobile Money USSD confirmation modal state
  const [pendingUssdPayment, setPendingUssdPayment] = useState<{
    paymentId: string;
    orderNumber: string;
    method: PaymentMethod;
    amountFcfa: number;
  } | null>(null);

  // Rating inputs per delivered order
  const [reviewStars, setReviewStars] = useState<Record<string, number>>({});
  const [reviewComments, setReviewComments] = useState<Record<string, string>>(
    {}
  );

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  }, []);

  const loadClientData = useCallback(async () => {
    try {
      const [prodRes, zoneRes, recRes, ordRes] = await Promise.all([
        apiRequest<Product[]>("/products"),
        apiRequest<Zone[]>("/zones"),
        apiRequest<RecommendationItem[]>("/clients/me/recommendations"),
        apiRequest<Order[]>("/orders?limit=40"),
      ]);
      setProducts(prodRes);
      setZones(zoneRes);
      setRecommendations(recRes);
      setOrders(ordRes);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur chargement catalogue");
    }
  }, [notify]);

  useEffect(() => {
    if (!loading && (!user || user.role !== "CLIENT")) {
      router.replace("/");
      return;
    }
    if (user?.role === "CLIENT") {
      if (user.client_profile) {
        setDeliveryAddress(user.client_profile.default_address);
        setDeliveryCoords({
          lat: user.client_profile.default_lat,
          lng: user.client_profile.default_lng,
        });
      }
      setPaymentPhone(user.phone);
      void loadClientData();
    }
  }, [user, loading, router, loadClientData]);

  const activeOrder = useMemo(
    () =>
      orders.find(
        (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
      ) || null,
    [orders]
  );

  // Real-time Socket.IO subscription to order updates & live driver GPS
  useEffect(() => {
    if (!user || user.role !== "CLIENT") return;
    const socket = getRealtimeSocket();
    if (!socket) return;

    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    setSocketConnected(socket.connected);

    if (activeOrder) {
      socket.emit("order:join", { order_id: activeOrder.id });
    }

    const onDriverLocation = (payload: {
      driver_id: string;
      lat: number;
      lng: number;
      eta_minutes?: number | null;
      order_id?: string | null;
    }) => {
      setOrders((prev) =>
        prev.map((o) => {
          if (o.driver && o.driver.id === payload.driver_id) {
            return {
              ...o,
              estimated_eta_minutes:
                payload.eta_minutes ?? o.estimated_eta_minutes,
              driver: {
                ...o.driver,
                current_lat: payload.lat,
                current_lng: payload.lng,
              },
            };
          }
          return o;
        })
      );
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("driver:location", onDriverLocation);
    socket.on("order:assigned", () => {
      notify("Un livreur ESSIVIVI vient de prendre en charge votre commande !");
      void loadClientData();
    });
    socket.on("order:status_changed", (e: { order?: { status?: string } }) => {
      if (e.order?.status) {
        notify(`Mise à jour commande : ${e.order.status}`);
      }
      void loadClientData();
    });
    socket.on("payment:updated", () => void loadClientData());
    socket.on("stock:updated", () => void loadClientData());

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("driver:location", onDriverLocation);
      socket.off("order:assigned");
      socket.off("order:status_changed");
      socket.off("payment:updated");
      socket.off("stock:updated");
    };
  }, [user, activeOrder, loadClientData, notify]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (category !== "ALL" && p.category !== category) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          p.name.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, category, search]);

  const cartLines = useMemo(() => {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([pid, qty]) => {
        const product = products.find((p) => p.id === pid);
        return product ? { product, qty } : null;
      })
      .filter(Boolean) as Array<{ product: Product; qty: number }>;
  }, [cart, products]);

  const cartSubtotal = useMemo(
    () =>
      cartLines.reduce(
        (acc, line) => acc + line.product.unit_price_fcfa * line.qty,
        0
      ),
    [cartLines]
  );

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) => {
      const next = (prev[productId] || 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  };

  const handleUseMyBrowserGps = () => {
    if (!("geolocation" in navigator)) {
      notify("Géolocalisation non supportée sur ce navigateur.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDeliveryCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        notify("Position GPS récupérée avec succès !");
      },
      () => notify("Impossible de lire le GPS : cliquez directement sur la carte de Lomé.")
    );
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cartLines.length === 0) {
      notify("Votre panier est vide.");
      return;
    }
    setSubmittingOrder(true);
    try {
      const created = await apiRequest<Order>("/orders", {
        method: "POST",
        body: JSON.stringify({
          items: cartLines.map((l) => ({
            product_id: l.product.id,
            quantity: l.qty,
          })),
          delivery_address: deliveryAddress,
          delivery_lat: deliveryCoords.lat,
          delivery_lng: deliveryCoords.lng,
          payment_method: paymentMethod,
          payment_phone: paymentPhone,
          delivery_notes: deliveryNotes || null,
        }),
      });
      setCart({});
      await loadClientData();

      if (
        (paymentMethod === "TMONEY" || paymentMethod === "FLOOZ") &&
        created.latest_payment &&
        created.latest_payment.status !== "SUCCESS"
      ) {
        setPendingUssdPayment({
          paymentId: created.latest_payment.id,
          orderNumber: created.order_number,
          method: paymentMethod,
          amountFcfa: created.total_fcfa,
        });
      } else {
        notify(`Commande ${created.order_number} envoyée ! Suivez votre livreur.`);
        setTab("tracking");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur commande");
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleConfirmUssdModal = async (approved: boolean) => {
    if (!pendingUssdPayment) return;
    try {
      await apiRequest(
        `/payments/${pendingUssdPayment.paymentId}/confirm-simulation`,
        {
          method: "POST",
          body: JSON.stringify({ approved }),
        }
      );
      setPendingUssdPayment(null);
      notify(
        approved
          ? "Paiement Mobile Money confirmé ! Votre livreur arrive."
          : "Paiement Mobile Money annulé (règlement possible à la livraison)."
      );
      await loadClientData();
      setTab("tracking");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur confirmation USSD");
    }
  };

  const handleSubmitReview = async (orderId: string) => {
    const rating = reviewStars[orderId] || 5;
    const comment = reviewComments[orderId] || "";
    try {
      await apiRequest(`/orders/${orderId}/review`, {
        method: "POST",
        body: JSON.stringify({ rating, comment }),
      });
      notify("Merci pour votre note au livreur !");
      await loadClientData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur envoi note");
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-cyan-400">
        Chargement de l&apos;Espace Client ESSIVIVI...
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col pb-20">
      <TopBar spaceLabel="Espace Client" socketConnected={socketConnected} />

      {toast ? (
        <div className="fixed bottom-20 right-4 left-4 sm:left-auto z-50 px-4 py-3 rounded-2xl bg-slate-900 text-cyan-200 border border-cyan-500/40 shadow-2xl text-xs font-semibold">
          {toast}
        </div>
      ) : null}

      {/* Interactive T-Money / Flooz USSD Prompt Modal */}
      {pendingUssdPayment ? (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-sm w-full p-6 rounded-3xl bg-slate-900 border-2 border-amber-400/60 text-white space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-amber-400 font-black text-sm">
              <Smartphone className="w-5 h-5" />
              <span>
                Confirmation Mobile Money ({pendingUssdPayment.method})
              </span>
            </div>
            <div className="p-4 rounded-2xl bg-slate-950 font-mono text-xs space-y-1.5 border border-slate-800">
              <p className="text-cyan-300 font-bold">
                [USSD {pendingUssdPayment.method} TOGO]
              </p>
              <p>Marchand : ESSIVIVI SARL LOMÉ</p>
              <p>Réf : {pendingUssdPayment.orderNumber}</p>
              <p className="text-base font-black text-emerald-400">
                Montant : {formatFcfa(pendingUssdPayment.amountFcfa)}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void handleConfirmUssdModal(true)}
                className="py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs"
              >
                Confirmer code PIN
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmUssdModal(false)}
                className="py-2.5 rounded-xl bg-rose-500/20 text-rose-300 font-bold text-xs"
              >
                Refuser
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <main className="max-w-6xl w-full mx-auto px-4 py-5 space-y-6 flex-1">
        {/* TAB 1: BEVERAGE CATALOG & CHECKOUT */}
        {tab === "catalog" ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-5">
              {/* Personalized Recommendations */}
              {recommendations.length > 0 ? (
                <div className="p-4 rounded-2xl bg-gradient-to-r from-cyan-500/10 via-sky-500/10 to-amber-500/10 border border-cyan-500/25 space-y-2.5">
                  <p className="text-xs font-black flex items-center gap-1.5 text-cyan-600 dark:text-cyan-300">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    Recommandé pour vous à Lomé
                  </p>
                  <div className="flex gap-2.5 overflow-x-auto pb-1">
                    {recommendations.slice(0, 4).map((rec) => (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => updateCartQty(rec.id, 1)}
                        className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-left shrink-0 w-48 hover:border-cyan-400 transition-colors"
                      >
                        <p className="text-xs font-bold truncate">{rec.name}</p>
                        <p className="text-[10px] text-slate-400 truncate">
                          {rec.reason}
                        </p>
                        <p className="text-xs font-black text-cyan-500 mt-1">
                          {formatFcfa(rec.unit_price_fcfa)} + Ajouter
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Search & Category Filter */}
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type="text"
                    placeholder="Rechercher Flag, Youki, Beaufort, Voltic, Coca..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                  />
                </div>
                <div className="flex gap-1.5 overflow-x-auto">
                  {[
                    ["ALL", "Tout"],
                    ["BEER", "Bières"],
                    ["SODA", "Sodas"],
                    ["WATER", "Eaux"],
                    ["JUICE", "Jus"],
                    ["ENERGY", "Énergie"],
                  ].map(([code, label]) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setCategory(code)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap ${
                        category === code
                          ? "bg-cyan-500 text-slate-950"
                          : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Beverage Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {filteredProducts.map((p) => {
                  const qty = cart[p.id] || 0;
                  return (
                    <div
                      key={p.id}
                      className="p-4 rounded-2xl bg-white dark:bg-slate-900/85 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-black text-white"
                            style={{ backgroundColor: p.color_hex }}
                          >
                            {p.brand}
                          </span>
                          <span
                            className={`text-[10px] font-bold ${
                              p.in_stock ? "text-emerald-500" : "text-rose-500"
                            }`}
                          >
                            {p.in_stock
                              ? `En stock (${p.warehouse_available + p.fleet_available})`
                              : "Rupture"}
                          </span>
                        </div>
                        <h3 className="text-sm font-black">{p.name}</h3>
                        <p className="text-[11px] text-slate-500">
                          {p.packaging}
                        </p>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                        <span className="text-base font-black text-cyan-600 dark:text-cyan-300">
                          {formatFcfa(p.unit_price_fcfa)}
                        </span>

                        {qty === 0 ? (
                          <button
                            type="button"
                            disabled={!p.in_stock}
                            onClick={() => updateCartQty(p.id, 1)}
                            className="px-3.5 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 text-xs font-black"
                          >
                            + Panier
                          </button>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateCartQty(p.id, -1)}
                              className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-800"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="font-black text-sm w-5 text-center">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(p.id, 1)}
                              className="p-1.5 rounded-lg bg-cyan-500 text-slate-950"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Cart, Map Location Picker & Payment Checkout */}
            <form
              onSubmit={handlePlaceOrder}
              className="p-5 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-cyan-950/70 space-y-4 h-fit sticky top-20 text-xs"
            >
              <h2 className="text-sm font-black flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-cyan-500" />
                Mon Panier & Livraison à Lomé
              </h2>

              {cartLines.length === 0 ? (
                <p className="text-slate-500 py-4 text-center">
                  Ajoutez des boissons fraîches à votre panier.
                </p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {cartLines.map(({ product, qty }) => (
                    <div
                      key={product.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-950/60"
                    >
                      <span className="font-semibold truncate">
                        {qty}× {product.name}
                      </span>
                      <span className="font-bold shrink-0">
                        {formatFcfa(product.unit_price_fcfa * qty)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Quick Lomé Neighborhood Selector + Interactive Map Pin */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-500">
                    Position sur la carte de Lomé :
                  </span>
                  <button
                    type="button"
                    onClick={handleUseMyBrowserGps}
                    className="flex items-center gap-1 text-cyan-500 font-bold hover:underline"
                  >
                    <Crosshair className="w-3.5 h-3.5" /> Ma position GPS
                  </button>
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {zones.map((z) => (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => {
                        setDeliveryCoords({
                          lat: z.center_lat,
                          lng: z.center_lng,
                        });
                        setDeliveryAddress(`Quartier ${z.name}, Lomé`);
                      }}
                      className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-cyan-500/20 whitespace-nowrap font-semibold text-[11px]"
                    >
                      {z.name}
                    </button>
                  ))}
                </div>

                <LomeLiveMap
                  heightClass="h-[190px]"
                  center={[deliveryCoords.lat, deliveryCoords.lng]}
                  zoom={13}
                  zones={zones}
                  pickedLocation={deliveryCoords}
                  onPickLocation={(lat, lng) => setDeliveryCoords({ lat, lng })}
                />

                <input
                  type="text"
                  required
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Adresse précise / repère à Lomé"
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
                />
              </div>

              {/* Payment Selection: Cash, T-Money, Flooz */}
              <div className="space-y-2">
                <span className="font-bold text-slate-500">
                  Mode de paiement :
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["TMONEY", "T-Money"],
                      ["FLOOZ", "Flooz"],
                      ["CASH", "Espèces"],
                    ] as Array<[PaymentMethod, string]>
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMethod(m)}
                      className={`py-2 rounded-xl font-black border ${
                        paymentMethod === m
                          ? "bg-amber-500 text-slate-950 border-amber-400"
                          : "bg-slate-100 dark:bg-slate-950 border-slate-300 dark:border-slate-800"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {(paymentMethod === "TMONEY" || paymentMethod === "FLOOZ") ? (
                  <input
                    type="tel"
                    value={paymentPhone}
                    onChange={(e) => setPaymentPhone(e.target.value)}
                    placeholder="Numéro Mobile Money (+228...)"
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
                  />
                ) : null}

                <input
                  type="text"
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                  placeholder="Instruction au livreur (optionnel)"
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
                />
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Sous-total boissons</span>
                  <span className="font-bold">{formatFcfa(cartSubtotal)}</span>
                </div>
                <div className="flex justify-between text-sm font-black text-emerald-500">
                  <span>Total estimé (+ livraison)</span>
                  <span>
                    {formatFcfa(cartSubtotal + (cartSubtotal > 0 ? 500 : 0))}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={cartLines.length === 0 || submittingOrder}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-40 text-white font-black text-sm shadow-lg shadow-cyan-500/25"
              >
                {submittingOrder
                  ? "Attribution du livreur en cours..."
                  : "Commander maintenant"}
              </button>
            </form>
          </div>
        ) : null}

        {/* TAB 2: REAL-TIME DELIVERY TRACKING */}
        {tab === "tracking" ? (
          <div className="max-w-3xl mx-auto space-y-5">
            {!activeOrder ? (
              <div className="p-10 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <MapPin className="w-8 h-8 text-cyan-500 mx-auto" />
                <p className="text-sm font-bold">
                  Aucune livraison en cours actuellement
                </p>
                <button
                  type="button"
                  onClick={() => setTab("catalog")}
                  className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-black"
                >
                  Parcourir le catalogue de boissons
                </button>
              </div>
            ) : (
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900/90 border border-cyan-500/40 space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="px-2.5 py-1 rounded-full bg-cyan-500 text-slate-950 font-black">
                      {activeOrder.status}
                    </span>
                    <h2 className="text-lg font-black mt-2">
                      Suivi en direct — {activeOrder.order_number}
                    </h2>
                    <p className="text-slate-500">
                      Destination : {activeOrder.delivery_address}
                    </p>
                  </div>

                  {/* 4-Digit Delivery Confirmation Code Box */}
                  <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/50 text-center">
                    <p className="text-[10px] font-bold uppercase text-amber-500">
                      Code à donner au livreur
                    </p>
                    <p className="text-2xl font-mono font-black tracking-widest text-amber-400">
                      {activeOrder.confirmation_code}
                    </p>
                  </div>
                </div>

                {/* ETA & Driver Card */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 flex flex-wrap items-center justify-between gap-3">
                  {activeOrder.driver ? (
                    <div>
                      <p className="font-black text-sm">
                        🛵 {activeOrder.driver.full_name} (★{" "}
                        {activeOrder.driver.rating_avg.toFixed(1)})
                      </p>
                      <p className="text-slate-500">
                        {activeOrder.driver.vehicle_type} •{" "}
                        {activeOrder.driver.vehicle_plate} • 📞{" "}
                        {activeOrder.driver.phone}
                      </p>
                    </div>
                  ) : (
                    <p className="font-semibold text-amber-400">
                      Recherche du meilleur livreur disponible à proximité...
                    </p>
                  )}

                  <div className="flex items-center gap-1.5 text-cyan-500 font-black text-sm">
                    <Clock className="w-4 h-4" />
                    <span>Arrivée estimée : ~{activeOrder.estimated_eta_minutes} min</span>
                  </div>
                </div>

                <LomeLiveMap
                  heightClass="h-[340px]"
                  center={[activeOrder.delivery_lat, activeOrder.delivery_lng]}
                  zoom={14}
                  zones={zones}
                  drivers={
                    activeOrder.driver
                      ? [
                          {
                            id: activeOrder.driver.id,
                            full_name: activeOrder.driver.full_name,
                            vehicle_type: activeOrder.driver.vehicle_type,
                            vehicle_plate: activeOrder.driver.vehicle_plate,
                            status: activeOrder.driver.status,
                            lat: activeOrder.driver.current_lat,
                            lng: activeOrder.driver.current_lng,
                          },
                        ]
                      : []
                  }
                  orders={[
                    {
                      id: activeOrder.id,
                      order_number: activeOrder.order_number,
                      status: activeOrder.status,
                      address: activeOrder.delivery_address,
                      lat: activeOrder.delivery_lat,
                      lng: activeOrder.delivery_lng,
                      total_fcfa: activeOrder.total_fcfa,
                      eta_minutes: activeOrder.estimated_eta_minutes,
                      assigned_driver_id: activeOrder.driver?.id || null,
                    },
                  ]}
                />
              </div>
            )}
          </div>
        ) : null}

        {/* TAB 3: ORDER HISTORY & DRIVER RATING */}
        {tab === "history" ? (
          <div className="max-w-3xl mx-auto space-y-4">
            <h2 className="text-base font-black">
              Historique de mes commandes ({orders.length})
            </h2>
            {orders.map((o) => (
              <div
                key={o.id}
                className="p-4 rounded-2xl bg-white dark:bg-slate-900/85 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-black text-sm">{o.order_number}</span>
                    <span className="ml-2 px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400 font-bold">
                      {o.status}
                    </span>
                  </div>
                  <span className="font-black text-emerald-500">
                    {formatFcfa(o.total_fcfa)}
                  </span>
                </div>

                <p className="text-slate-500">
                  {o.items
                    .map((i) => `${i.quantity}× ${i.product_name}`)
                    .join(", ")}
                </p>

                {o.status === "DELIVERED" && !o.review ? (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 space-y-2">
                    <p className="font-bold">
                      Noter la livraison de {o.driver?.full_name || "votre livreur"} :
                    </p>
                    <div className="flex items-center gap-2">
                      {[1, 2, 3, 4, 5].map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() =>
                            setReviewStars({ ...reviewStars, [o.id]: st })
                          }
                          className="p-1"
                        >
                          <Star
                            className={`w-5 h-5 ${
                              (reviewStars[o.id] || 5) >= st
                                ? "text-amber-400 fill-amber-400"
                                : "text-slate-500"
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Votre avis sur la fraîcheur et la rapidité..."
                        value={reviewComments[o.id] || ""}
                        onChange={(e) =>
                          setReviewComments({
                            ...reviewComments,
                            [o.id]: e.target.value,
                          })
                        }
                        className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSubmitReview(o.id)}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-black"
                      >
                        Envoyer
                      </button>
                    </div>
                  </div>
                ) : null}

                {o.review ? (
                  <p className="text-amber-400 font-bold">
                    Votre note : {"★".repeat(o.review.rating)}{" "}
                    {o.review.comment ? `— « ${o.review.comment} »` : ""}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </main>

      {/* Mobile Bottom PWA Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 dark:border-cyan-950 bg-white/95 dark:bg-[#061524]/95 backdrop-blur-lg">
        <div className="max-w-md mx-auto grid grid-cols-3 h-16">
          <button
            type="button"
            onClick={() => setTab("catalog")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "catalog" ? "text-cyan-500" : "text-slate-400"
            }`}
          >
            <ShoppingBag className="w-5 h-5" />
            <span>Catalogue</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("tracking")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "tracking" ? "text-cyan-500" : "text-slate-400"
            }`}
          >
            <MapPin className="w-5 h-5" />
            <span>Suivi Live {activeOrder ? "(1)" : ""}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "history" ? "text-cyan-500" : "text-slate-400"
            }`}
          >
            <History className="w-5 h-5" />
            <span>Historique</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
