"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  Crosshair,
  Film,
  History,
  MapPin,
  Minus,
  Navigation,
  Phone,
  Play,
  Plus,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
} from "lucide-react";
import TopBar from "@/components/ui/TopBar";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, formatFcfa } from "@/lib/api";
import { getRealtimeSocket } from "@/lib/socket";
import {
  fetchRealLomeRoadRoute,
  GRAND_LOME_LANDMARKS,
  reverseGeocodeLome,
  searchGrandLomePlaces,
  type OsrmRoadRoute,
  type TogoPlace,
} from "@/lib/togoGeo";
import type { Order, PaymentMethod, Product, Zone } from "@/lib/types";

const LomeLiveMap = dynamic(() => import("@/components/maps/LomeLiveMap"), {
  ssr: false,
  loading: () => (
    <div className="h-[240px] rounded-2xl bg-stone-200/70 dark:bg-zinc-900 animate-pulse flex items-center justify-center text-xs font-bold text-[#067A46]">
      Chargement de la carte du Grand Lomé...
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
  packaging?: string;
  unit_price_fcfa: number;
  image_url?: string;
  color_hex: string;
  reason: string;
}

const ORDER_STATUS_FR: Record<string, string> = {
  PENDING: "En validation",
  ASSIGNED: "Livreur attribué",
  ACCEPTED: "Commande acceptée",
  RESTOCKING: "Chargement au dépôt",
  EN_ROUTE: "En route vers vous",
  ARRIVED: "Livreur arrivé sur place",
  DELIVERED: "Livré",
  QUEUED: "Recherche livreur proche",
  CANCELLED: "Annulée",
};

const REAL_TOGO_BEVERAGE_VIDEOS = [
  {
    id: "pils",
    title: "Pils BB Lomé — Authentique",
    brand: "Brasserie BB Lomé",
    videoSrc: "/videos/pils-bblome.mp4",
    posterSrc: "/images/products/pils-togo.jpg",
  },
  {
    id: "flag",
    title: "Flag Spéciale — Fraîcheur",
    brand: "Gamme BB Lomé",
    videoSrc: "/videos/flag-togo.mp4",
    posterSrc: "/images/products/flag-speciale.jpg",
  },
  {
    id: "casiers",
    title: "Casiers & Embouteillage Lomé",
    brand: "Usine BB Lomé",
    videoSrc: "/videos/casiers-usine-bblome.mp4",
    posterSrc: "/images/hero-lome-delivery.jpg",
  },
  {
    id: "beaufort",
    title: "Beaufort Lager — Pur Malt",
    brand: "Gamme BB Lomé",
    videoSrc: "/videos/beaufort-lager.mp4",
    posterSrc: "/images/products/beaufort-lager.jpg",
  },
  {
    id: "youki",
    title: "Gamme Youki — BB Lomé",
    brand: "Sodas du Togo",
    videoSrc: "/videos/youki-bblome.mp4",
    posterSrc: "/images/products/youki-cocktail.jpg",
  },
  {
    id: "djama",
    title: "Djama Pilsner 228",
    brand: "SNB Togo",
    videoSrc: "/videos/djama-pilsner.mp4",
    posterSrc: "/images/products/djama-pilsner.jpg",
  },
];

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
  const [showVideoReel, setShowVideoReel] = useState(false);
  const [activeVideoIdx, setActiveVideoIdx] = useState(0);
  const [videoMuted, setVideoMuted] = useState(true);

  // Precise Togo / Grand Lomé Delivery Location State
  const [deliveryAddress, setDeliveryAddress] = useState<string>(
    "Tokoin-Habitat, Rue de l'OCAM, Grand Lomé, Togo"
  );
  const [deliveryCoords, setDeliveryCoords] = useState<{
    lat: number;
    lng: number;
  }>({ lat: 6.1585, lng: 1.2195 });
  const [placeQuery, setPlaceQuery] = useState<string>("");
  const [placeSuggestions, setPlaceSuggestions] = useState<TogoPlace[]>([]);
  const [showPlaceDropdown, setShowPlaceDropdown] = useState(false);
  const [resolvingAddress, setResolvingAddress] = useState(false);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("TMONEY");
  const [paymentPhone, setPaymentPhone] = useState<string>("");
  const [deliveryNotes, setDeliveryNotes] = useState<string>("");
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Mobile Money Togo payment confirmation dialog
  const [pendingMobilePayment, setPendingMobilePayment] = useState<{
    paymentId: string;
    orderNumber: string;
    method: PaymentMethod;
    amountFcfa: number;
  } | null>(null);

  // Real street-level OSRM route for active order tracking
  const [liveRoadRoute, setLiveRoadRoute] = useState<OsrmRoadRoute | null>(
    null
  );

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
      notify(
        err instanceof Error ? err.message : "Erreur chargement catalogue"
      );
    }
  }, [notify]);

  useEffect(() => {
    if (!loading && (!user || user.role !== "CLIENT")) {
      router.replace("/");
      return;
    }
    if (user?.role === "CLIENT") {
      const savedPlaceRaw =
        typeof window !== "undefined"
          ? window.localStorage.getItem("essivivi_selected_place")
          : null;
      if (savedPlaceRaw) {
        try {
          const parsed = JSON.parse(savedPlaceRaw) as TogoPlace;
          if (parsed.lat && parsed.lng) {
            setDeliveryAddress(
              `${parsed.label}, ${parsed.commune}, Grand Lomé, Togo`
            );
            setDeliveryCoords({ lat: parsed.lat, lng: parsed.lng });
          }
        } catch {
          // ignore malformed saved place
        }
      } else if (user.client_profile) {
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

  // Debounced Togo / Grand Lomé street & locality autocomplete
  useEffect(() => {
    if (!showPlaceDropdown) return;
    const timer = setTimeout(() => {
      void searchGrandLomePlaces(placeQuery).then(setPlaceSuggestions);
    }, 220);
    return () => clearTimeout(timer);
  }, [placeQuery, showPlaceDropdown]);

  const activeOrder = useMemo(
    () =>
      orders.find(
        (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
      ) || null,
    [orders]
  );

  // Compute real OSRM street route whenever activeOrder or driver GPS updates
  useEffect(() => {
    if (!activeOrder?.driver) {
      setLiveRoadRoute(null);
      return;
    }
    let cancelled = false;
    void fetchRealLomeRoadRoute(
      activeOrder.driver.current_lat,
      activeOrder.driver.current_lng,
      activeOrder.delivery_lat,
      activeOrder.delivery_lng
    ).then((route) => {
      if (!cancelled) setLiveRoadRoute(route);
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeOrder?.id,
    activeOrder?.delivery_lat,
    activeOrder?.delivery_lng,
    activeOrder?.driver?.current_lat,
    activeOrder?.driver?.current_lng,
  ]);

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
        notify(
          `Statut commande : ${ORDER_STATUS_FR[e.order.status] || e.order.status}`
        );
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
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          (p.description || "").toLowerCase().includes(q)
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

  const handlePickMapCoordinates = async (lat: number, lng: number) => {
    setDeliveryCoords({ lat, lng });
    setResolvingAddress(true);
    const resolved = await reverseGeocodeLome(lat, lng);
    setDeliveryAddress(resolved);
    setResolvingAddress(false);
  };

  const handleSelectSuggestedPlace = (place: TogoPlace) => {
    setDeliveryCoords({ lat: place.lat, lng: place.lng });
    setDeliveryAddress(
      `${place.label}, ${place.commune}, Grand Lomé, Togo`
    );
    setPlaceQuery(place.label);
    setShowPlaceDropdown(false);
  };

  const handleUseMyBrowserGps = () => {
    if (!("geolocation" in navigator)) {
      notify("Géolocalisation non supportée sur cet appareil.");
      return;
    }
    setResolvingAddress(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setDeliveryCoords({ lat, lng });
        const resolved = await reverseGeocodeLome(lat, lng);
        setDeliveryAddress(resolved);
        setResolvingAddress(false);
        notify("Position GPS exacte localisée au Togo !");
      },
      () => {
        setResolvingAddress(false);
        notify(
          "Accès GPS refusé : recherchez votre quartier ou touchez la carte du Grand Lomé."
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cartLines.length === 0) {
      notify("Ajoutez au moins une boisson à votre panier.");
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
        setPendingMobilePayment({
          paymentId: created.latest_payment.id,
          orderNumber: created.order_number,
          method: paymentMethod,
          amountFcfa: created.total_fcfa,
        });
      } else {
        notify(
          `Commande ${created.order_number} confirmée ! Suivez votre livreur en direct.`
        );
        setTab("tracking");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur lors de la commande");
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleConfirmMobileMoney = async (approved: boolean) => {
    if (!pendingMobilePayment) return;
    try {
      await apiRequest(
        `/payments/${pendingMobilePayment.paymentId}/confirm-simulation`,
        {
          method: "POST",
          body: JSON.stringify({ approved }),
        }
      );
      setPendingMobilePayment(null);
      notify(
        approved
          ? `Paiement ${pendingMobilePayment.method} validé ! Votre livreur est en route.`
          : "Paiement reporté à la livraison."
      );
      await loadClientData();
      setTab("tracking");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur validation paiement");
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
      notify("Merci ! Votre évaluation du livreur a été enregistrée.");
      await loadClientData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erreur envoi note");
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm font-bold text-[#067A46]">
        Ouverture de votre boutique ESSIVIVI Lomé...
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col pb-20">
      <TopBar spaceLabel="Boutique Client" socketConnected={socketConnected} />

      {toast ? (
        <div className="fixed bottom-20 right-4 left-4 sm:left-auto z-50 px-4 py-3 rounded-2xl bg-slate-900 text-white border border-emerald-500/40 shadow-2xl text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      ) : null}

      {/* Commercial Mobile Money Togo (T-Money / Flooz) Confirmation Modal */}
      {pendingMobilePayment ? (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-sm w-full p-6 rounded-3xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-700 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/15 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <p className="font-black text-sm text-slate-900 dark:text-white">
                  Paiement Mobile Money Togo
                </p>
                <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                  {pendingMobilePayment.method === "TMONEY"
                    ? "Mixx by Yas / T-Money Togo"
                    : "Moov Money Flooz Togo"}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-stone-500">Marchand agréé</span>
                <span className="font-bold">ESSIVIVI SARL LOMÉ</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Commande</span>
                <span className="font-mono font-bold">
                  {pendingMobilePayment.orderNumber}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Téléphone débité</span>
                <span className="font-bold">{paymentPhone || user.phone}</span>
              </div>
              <div className="pt-2 border-t border-stone-200 dark:border-zinc-800 flex justify-between items-baseline">
                <span className="font-bold">Montant net</span>
                <span className="text-base font-black text-[#067A46] dark:text-emerald-400">
                  {formatFcfa(pendingMobilePayment.amountFcfa)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void handleConfirmMobileMoney(true)}
                className="py-2.5 rounded-xl bg-[#067A46] hover:bg-[#056339] text-white font-black text-xs shadow-sm"
              >
                Valider le paiement
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmMobileMoney(false)}
                className="py-2.5 rounded-xl bg-stone-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 font-bold text-xs"
              >
                Payer à la livraison
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6 flex-1">
        {/* TAB 1: REAL PHOTOGRAPHIC BEVERAGE CATALOG & GRAND LOME CHECKOUT */}
        {tab === "catalog" ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 space-y-5">
              {/* Personalized Recommendations with Real Bottle Photos */}
              {recommendations.length > 0 ? (
                <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-50 via-amber-50/60 to-white dark:from-[#16231D] dark:via-[#1B1D1A] dark:to-[#1A1D21] border border-emerald-600/20 space-y-3">
                  <p className="text-xs font-black flex items-center gap-1.5 text-[#067A46] dark:text-emerald-300">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    Sélection fraîcheur recommandée pour vous à Lomé
                  </p>
                  <div className="flex gap-3 overflow-x-auto pb-1">
                    {recommendations.slice(0, 4).map((rec) => (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => updateCartQty(rec.id, 1)}
                        className="p-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 text-left shrink-0 w-60 hover:border-[#067A46] transition-all flex items-center gap-3 shadow-sm"
                      >
                        <img
                          src={
                            rec.image_url ||
                            "/images/products/flag-speciale.jpg"
                          }
                          alt={rec.name}
                          className="w-14 h-14 rounded-xl object-cover shrink-0 bg-stone-100"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-black truncate text-slate-900 dark:text-white">
                            {rec.name}
                          </p>
                          <p className="text-[10px] text-stone-500 dark:text-zinc-400 truncate">
                            {rec.reason}
                          </p>
                          <p className="text-xs font-black text-[#067A46] dark:text-emerald-400 mt-1">
                            {formatFcfa(rec.unit_price_fcfa)} • + Ajouter
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Collapsible Real Togolese Beverage Videos Strip (BB Lomé & SNB Togo) */}
              <div className="rounded-2xl bg-[#0D233B] text-white border border-slate-800 overflow-hidden shadow-sm">
                <button
                  type="button"
                  onClick={() => setShowVideoReel((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-white/5 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl bg-[#F5A522]/20 text-[#F5A522] flex items-center justify-center">
                      <Film className="w-4 h-4" />
                    </span>
                    <div>
                      <p className="text-xs font-black text-white">
                        Vidéos Réelles — Boissons &amp; Casiers du Togo (BB Lomé / SNB)
                      </p>
                      <p className="text-[11px] text-slate-300">
                        Pils, Flag Spéciale, Beaufort, Youki, Djama &amp; Casiers Lomé
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-[#14B8A6] text-slate-950 text-[11px] font-black flex items-center gap-1 shrink-0">
                    <Play className="w-3 h-3 fill-current" />
                    {showVideoReel ? "Replier" : "Voir les 6 vidéos"}
                  </span>
                </button>

                {showVideoReel ? (
                  <div className="p-4 pt-1 grid grid-cols-1 md:grid-cols-12 gap-3 border-t border-white/10">
                    <div className="md:col-span-7 relative rounded-xl overflow-hidden bg-black aspect-video">
                      <video
                        key={REAL_TOGO_BEVERAGE_VIDEOS[activeVideoIdx].videoSrc}
                        src={REAL_TOGO_BEVERAGE_VIDEOS[activeVideoIdx].videoSrc}
                        poster={REAL_TOGO_BEVERAGE_VIDEOS[activeVideoIdx].posterSrc}
                        autoPlay
                        loop
                        muted={videoMuted}
                        playsInline
                        controls
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setVideoMuted((m) => !m)}
                        className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/70 text-white text-[10px] font-bold flex items-center gap-1 border border-white/20"
                      >
                        {videoMuted ? (
                          <>
                            <VolumeX className="w-3 h-3 text-amber-400" />
                            <span>Activer le son</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3 h-3 text-teal-400" />
                            <span>Son actif</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="md:col-span-5 grid grid-cols-2 md:grid-cols-1 gap-1.5 max-h-52 overflow-y-auto pr-0.5">
                      {REAL_TOGO_BEVERAGE_VIDEOS.map((vid, idx) => (
                        <button
                          key={vid.id}
                          type="button"
                          onClick={() => setActiveVideoIdx(idx)}
                          className={`p-2 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                            activeVideoIdx === idx
                              ? "border-[#14B8A6] bg-[#14B8A6]/20 text-white"
                              : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                          }`}
                        >
                          <img
                            src={vid.posterSrc}
                            alt={vid.title}
                            className="w-10 h-10 rounded-lg object-cover shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-[11px] font-black truncate">
                              {vid.title}
                            </p>
                            <p className="text-[10px] text-teal-300 truncate">
                              {vid.brand}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Search & Category Filter */}
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-3" />
                  <input
                    type="text"
                    placeholder="Rechercher Flag Spéciale, Beaufort, Pils, Djama, Youki, Voltic, Possotomé..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 focus:border-[#067A46] outline-none text-xs font-medium shadow-sm"
                  />
                </div>
                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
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
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                        category === code
                          ? "bg-[#067A46] text-white shadow-sm"
                          : "bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-[#067A46]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Real Photographic Beverage Cards Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {filteredProducts.map((p) => {
                  const qty = cart[p.id] || 0;
                  return (
                    <div
                      key={p.id}
                      className="rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200/90 dark:border-zinc-800 overflow-hidden shadow-commercial flex flex-col justify-between group"
                    >
                      <div>
                        <div className="relative aspect-[96/76] bg-white dark:bg-zinc-900 overflow-hidden border-b border-stone-100 dark:border-zinc-800">
                          <img
                            src={
                              p.image_url ||
                              "/images/products/flag-speciale.jpg"
                            }
                            alt={p.name}
                            loading="lazy"
                            className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                          />
                          <span
                            className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full text-[10px] font-black text-white shadow"
                            style={{ backgroundColor: p.color_hex }}
                          >
                            {p.brand}
                          </span>
                          <span
                            className={`absolute top-3 right-3 px-2.5 py-0.5 rounded-full text-[10px] font-bold shadow-sm ${
                              p.in_stock
                                ? "bg-white/95 dark:bg-zinc-900/90 text-[#067A46] dark:text-emerald-400"
                                : "bg-rose-600 text-white"
                            }`}
                          >
                            {p.in_stock
                              ? `Disponible (${p.warehouse_available + p.fleet_available})`
                              : "Rupture"}
                          </span>
                        </div>

                        <div className="p-4 space-y-1">
                          <h3 className="text-sm font-black text-slate-900 dark:text-white">
                            {p.name}
                          </h3>
                          <p className="text-[11px] font-medium text-stone-500 dark:text-zinc-400">
                            {p.packaging}
                          </p>
                          {p.description ? (
                            <p className="text-[11px] text-stone-500 dark:text-zinc-400 line-clamp-2 pt-0.5">
                              {p.description}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="px-4 pb-4 pt-2 border-t border-stone-100 dark:border-zinc-800 flex items-center justify-between">
                        <span className="text-base font-black text-slate-900 dark:text-white">
                          {formatFcfa(p.unit_price_fcfa)}
                        </span>

                        {qty === 0 ? (
                          <button
                            type="button"
                            disabled={!p.in_stock}
                            onClick={() => updateCartQty(p.id, 1)}
                            className="px-4 py-2 rounded-xl bg-[#067A46] hover:bg-[#056339] disabled:opacity-40 text-white text-xs font-bold shadow-sm transition-colors"
                          >
                            + Ajouter
                          </button>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateCartQty(p.id, -1)}
                              className="p-1.5 rounded-lg bg-stone-200 dark:bg-zinc-800 hover:bg-stone-300"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="font-black text-sm w-6 text-center">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(p.id, 1)}
                              className="p-1.5 rounded-lg bg-[#067A46] text-white"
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

            {/* Right 4 cols: Cart, Precision Grand Lomé Address Picker & Checkout */}
            <form
              onSubmit={handlePlaceOrder}
              className="lg:col-span-4 p-5 rounded-3xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial-lg space-y-4 h-fit sticky top-20 text-xs"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black flex items-center gap-2 text-slate-900 dark:text-white">
                  <ShoppingBag className="w-4 h-4 text-[#067A46]" />
                  Votre Panier
                </h2>
                {cartLines.length > 0 ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-600/10 text-[#067A46] dark:text-emerald-300 font-bold text-[11px]">
                    {cartLines.reduce((s, l) => s + l.qty, 0)} article(s)
                  </span>
                ) : null}
              </div>

              {cartLines.length === 0 ? (
                <div className="py-6 text-center text-stone-400 border border-dashed border-stone-200 dark:border-zinc-800 rounded-2xl">
                  Sélectionnez vos casiers, packs ou fardeaux d&apos;eau pour
                  commander.
                </div>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                  {cartLines.map(({ product, qty }) => (
                    <div
                      key={product.id}
                      className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/60 dark:border-zinc-800"
                    >
                      <img
                        src={
                          product.image_url ||
                          "/images/products/flag-speciale.jpg"
                        }
                        alt={product.name}
                        className="w-10 h-10 rounded-lg object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold truncate text-slate-900 dark:text-white">
                          {qty}× {product.name}
                        </p>
                        <p className="text-[11px] font-bold text-[#067A46] dark:text-emerald-400">
                          {formatFcfa(product.unit_price_fcfa * qty)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(product.id, -1)}
                          className="p-1 rounded bg-stone-200 dark:bg-zinc-800"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateCartQty(product.id, 1)}
                          className="p-1 rounded bg-[#067A46] text-white"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Precision Togo / Grand Lomé Location Picker */}
              <div className="space-y-2 pt-1 border-t border-stone-100 dark:border-zinc-800">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700 dark:text-zinc-300">
                    Lieu exact de livraison (Grand Lomé) :
                  </span>
                  <button
                    type="button"
                    onClick={handleUseMyBrowserGps}
                    className="flex items-center gap-1 text-[#067A46] dark:text-emerald-400 font-bold hover:underline"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>{resolvingAddress ? "Localisation..." : "Mon GPS"}</span>
                  </button>
                </div>

                {/* Live Autocomplete Search for Togo Streets & Communes */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={placeQuery}
                    onFocus={() => {
                      setShowPlaceDropdown(true);
                      if (placeSuggestions.length === 0) {
                        setPlaceSuggestions(GRAND_LOME_LANDMARKS.slice(0, 8));
                      }
                    }}
                    onChange={(e) => {
                      setPlaceQuery(e.target.value);
                      setShowPlaceDropdown(true);
                    }}
                    placeholder="Chercher quartier, rue, carrefour à Lomé & environs..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700 focus:border-[#067A46] outline-none"
                  />
                  {showPlaceDropdown && placeSuggestions.length > 0 ? (
                    <div className="absolute left-0 right-0 mt-1 z-30 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 shadow-xl max-h-52 overflow-y-auto divide-y divide-stone-100 dark:divide-zinc-800">
                      {placeSuggestions.map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => handleSelectSuggestedPlace(pl)}
                          className="w-full px-3 py-2 text-left hover:bg-emerald-50 dark:hover:bg-emerald-950/30 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="font-bold truncate">{pl.label}</p>
                            <p className="text-[10px] text-stone-500 truncate">
                              {pl.sublabel}
                            </p>
                          </div>
                          <span className="text-[10px] font-bold text-[#067A46] shrink-0">
                            {pl.commune}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* All 12 Grand Lomé & Environs Zone Chips */}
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
                        setDeliveryAddress(`${z.name}, Grand Lomé, Togo`);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-zinc-900 hover:bg-emerald-600/15 hover:text-[#067A46] whitespace-nowrap font-semibold text-[11px] border border-stone-200/70 dark:border-zinc-800"
                    >
                      {z.name}
                    </button>
                  ))}
                </div>

                <LomeLiveMap
                  heightClass="h-[205px]"
                  center={[deliveryCoords.lat, deliveryCoords.lng]}
                  zoom={13}
                  zones={zones}
                  pickedLocation={deliveryCoords}
                  onPickLocation={(lat, lng) =>
                    void handlePickMapCoordinates(lat, lng)
                  }
                />

                <div className="space-y-1">
                  <input
                    type="text"
                    required
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Adresse précise / repère (ex: Face Pharmacie, Rue...)"
                    className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700 font-medium"
                  />
                  <p className="text-[10px] text-stone-500">
                    Coordonnées GPS Togo : {deliveryCoords.lat.toFixed(5)}°N,{" "}
                    {deliveryCoords.lng.toFixed(5)}°E (touchez la carte pour
                    ajuster)
                  </p>
                </div>
              </div>

              {/* Payment Selection: T-Money, Flooz, Cash */}
              <div className="space-y-2">
                <span className="font-bold text-slate-700 dark:text-zinc-300">
                  Mode de règlement :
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
                      className={`py-2 rounded-xl font-black border transition-colors ${
                        paymentMethod === m
                          ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm"
                          : "bg-stone-50 dark:bg-zinc-900 border-stone-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {paymentMethod === "TMONEY" || paymentMethod === "FLOOZ" ? (
                  <input
                    type="tel"
                    value={paymentPhone}
                    onChange={(e) => setPaymentPhone(e.target.value)}
                    placeholder="Numéro T-Money / Flooz (+228...)"
                    className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                  />
                ) : null}

                <input
                  type="text"
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                  placeholder="Indication pour le livreur (portail, étage, repère...)"
                  className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                />
              </div>

              <div className="pt-2 border-t border-stone-200 dark:border-zinc-800 space-y-1">
                <div className="flex justify-between">
                  <span className="text-stone-500">Sous-total boissons</span>
                  <span className="font-bold">{formatFcfa(cartSubtotal)}</span>
                </div>
                <div className="flex justify-between text-sm font-black text-[#067A46] dark:text-emerald-400">
                  <span>Total estimé (+ livraison)</span>
                  <span>
                    {formatFcfa(cartSubtotal + (cartSubtotal > 0 ? 500 : 0))}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={cartLines.length === 0 || submittingOrder}
                className="w-full py-3.5 rounded-xl bg-[#067A46] hover:bg-[#056339] disabled:opacity-40 text-white font-black text-sm shadow-md shadow-emerald-700/20 transition-colors"
              >
                {submittingOrder
                  ? "Validation & recherche du livreur..."
                  : "Valider ma commande"}
              </button>
            </form>
          </div>
        ) : null}

        {/* TAB 2: REAL-TIME OSRM ROAD DELIVERY TRACKING */}
        {tab === "tracking" ? (
          <div className="max-w-4xl mx-auto space-y-5">
            {!activeOrder ? (
              <div className="p-10 rounded-3xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 text-center space-y-3 shadow-commercial">
                <MapPin className="w-9 h-9 text-[#067A46] mx-auto" />
                <p className="text-base font-black">
                  Aucune commande en cours de livraison
                </p>
                <p className="text-xs text-stone-500">
                  Choisissez vos boissons fraîches dans le catalogue pour lancer
                  une livraison suivie par GPS.
                </p>
                <button
                  type="button"
                  onClick={() => setTab("catalog")}
                  className="px-5 py-2.5 rounded-xl bg-[#067A46] text-white text-xs font-black"
                >
                  Ouvrir le catalogue
                </button>
              </div>
            ) : (
              <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial-lg space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="px-3 py-1 rounded-full bg-[#067A46] text-white font-black">
                      {ORDER_STATUS_FR[activeOrder.status] ||
                        activeOrder.status}
                    </span>
                    <h2 className="text-lg font-black mt-2 text-slate-900 dark:text-white">
                      Suivi en direct — {activeOrder.order_number}
                    </h2>
                    <p className="text-stone-500 dark:text-zinc-400">
                      📍 {activeOrder.delivery_address}
                    </p>
                  </div>

                  {/* 4-Digit Delivery Confirmation Code Box */}
                  <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-center">
                    <p className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                      Code de remise au livreur
                    </p>
                    <p className="text-2xl font-mono font-black tracking-widest text-amber-700 dark:text-amber-400">
                      {activeOrder.confirmation_code}
                    </p>
                  </div>
                </div>

                {/* ETA, Real OSRM Street Distance & Driver Card */}
                <div className="p-4 rounded-2xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                  {activeOrder.driver ? (
                    <div className="space-y-0.5">
                      <p className="font-black text-sm text-slate-900 dark:text-white">
                        🛵 {activeOrder.driver.full_name}{" "}
                        <span className="text-amber-500">
                          (★ {activeOrder.driver.rating_avg.toFixed(1)})
                        </span>
                      </p>
                      <p className="text-stone-500 flex items-center gap-2">
                        <span>
                          {activeOrder.driver.vehicle_type} •{" "}
                          <strong>{activeOrder.driver.vehicle_plate}</strong>
                        </span>
                        <a
                          href={`tel:${activeOrder.driver.phone}`}
                          className="inline-flex items-center gap-1 text-[#067A46] font-bold hover:underline"
                        >
                          <Phone className="w-3 h-3" />
                          {activeOrder.driver.phone}
                        </a>
                      </p>
                    </div>
                  ) : (
                    <p className="font-bold text-amber-600">
                      Attribution du livreur disponible le plus proche...
                    </p>
                  )}

                  <div className="text-right">
                    <div className="flex items-center gap-1.5 text-[#067A46] dark:text-emerald-400 font-black text-sm">
                      <Clock className="w-4 h-4" />
                      <span>
                        Arrivée estimée : ~
                        {liveRoadRoute
                          ? liveRoadRoute.durationMinutes
                          : activeOrder.estimated_eta_minutes}{" "}
                        min
                      </span>
                    </div>
                    {liveRoadRoute ? (
                      <p className="text-[11px] text-stone-500 flex items-center justify-end gap-1 mt-0.5">
                        <Navigation className="w-3 h-3 text-[#067A46]" />
                        Distance routière réelle : {liveRoadRoute.distanceKm} km
                      </p>
                    ) : null}
                  </div>
                </div>

                <LomeLiveMap
                  heightClass="h-[370px]"
                  center={[activeOrder.delivery_lat, activeOrder.delivery_lng]}
                  zoom={14}
                  zones={zones}
                  routeLine={liveRoadRoute?.coordinates}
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

                {/* Ordered Beverages Summary with Real Photos */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {activeOrder.items.map((it) => (
                    <div
                      key={it.id}
                      className="p-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/70 dark:border-zinc-800 flex items-center gap-3"
                    >
                      <img
                        src={
                          it.image_url || "/images/products/flag-speciale.jpg"
                        }
                        alt={it.product_name}
                        className="w-11 h-11 rounded-lg object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold truncate">
                          {it.quantity}× {it.product_name}
                        </p>
                        <p className="text-[11px] font-bold text-[#067A46]">
                          {formatFcfa(it.line_total_fcfa)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}

        {/* TAB 3: ORDER HISTORY & DRIVER RATING */}
        {tab === "history" ? (
          <div className="max-w-3xl mx-auto space-y-4">
            <h2 className="text-base font-black">
              Mes commandes à Lomé ({orders.length})
            </h2>
            {orders.map((o) => (
              <div
                key={o.id}
                className="p-4 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-black text-sm">{o.order_number}</span>
                    <span className="ml-2 px-2.5 py-0.5 rounded-full bg-emerald-600/10 text-[#067A46] dark:text-emerald-300 font-bold">
                      {ORDER_STATUS_FR[o.status] || o.status}
                    </span>
                  </div>
                  <span className="font-black text-sm text-[#067A46] dark:text-emerald-400">
                    {formatFcfa(o.total_fcfa)}
                  </span>
                </div>

                <p className="text-[11px] text-stone-500">
                  📍 {o.delivery_address}
                </p>

                <div className="flex flex-wrap gap-2">
                  {o.items.map((i) => (
                    <div
                      key={i.id}
                      className="flex items-center gap-2 pr-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200/70 dark:border-zinc-800 overflow-hidden"
                    >
                      <img
                        src={
                          i.image_url || "/images/products/flag-speciale.jpg"
                        }
                        alt={i.product_name}
                        className="w-9 h-9 object-cover"
                      />
                      <span className="font-semibold">
                        {i.quantity}× {i.product_name}
                      </span>
                    </div>
                  ))}
                </div>

                {o.status === "DELIVERED" && !o.review ? (
                  <div className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 space-y-2">
                    <p className="font-bold">
                      Noter la livraison de{" "}
                      {o.driver?.full_name || "votre livreur"} :
                    </p>
                    <div className="flex items-center gap-1.5">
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
                                : "text-stone-300 dark:text-zinc-600"
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Votre avis sur la fraîcheur des bouteilles et la ponctualité..."
                        value={reviewComments[o.id] || ""}
                        onChange={(e) =>
                          setReviewComments({
                            ...reviewComments,
                            [o.id]: e.target.value,
                          })
                        }
                        className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-stone-300 dark:border-zinc-700"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSubmitReview(o.id)}
                        className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-black"
                      >
                        Envoyer
                      </button>
                    </div>
                  </div>
                ) : null}

                {o.review ? (
                  <p className="text-amber-600 dark:text-amber-400 font-bold">
                    Votre avis : {"★".repeat(o.review.rating)}{" "}
                    {o.review.comment ? `— « ${o.review.comment} »` : ""}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </main>

      {/* Mobile Bottom PWA Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-stone-200 dark:border-zinc-800 bg-white/95 dark:bg-[#171A1E]/95 backdrop-blur-lg">
        <div className="max-w-md mx-auto grid grid-cols-3 h-16">
          <button
            type="button"
            onClick={() => setTab("catalog")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "catalog"
                ? "text-[#067A46] dark:text-emerald-400"
                : "text-stone-400"
            }`}
          >
            <ShoppingBag className="w-5 h-5" />
            <span>Catalogue</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("tracking")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "tracking"
                ? "text-[#067A46] dark:text-emerald-400"
                : "text-stone-400"
            }`}
          >
            <MapPin className="w-5 h-5" />
            <span>Suivi Live {activeOrder ? "(1)" : ""}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`flex flex-col items-center justify-center gap-1 text-xs font-bold ${
              tab === "history"
                ? "text-[#067A46] dark:text-emerald-400"
                : "text-stone-400"
            }`}
          >
            <History className="w-5 h-5" />
            <span>Commandes</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
