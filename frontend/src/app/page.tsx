"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Crosshair,
  Film,
  MapPin,
  Moon,
  Play,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Truck,
  UserCheck,
  Volume2,
  VolumeX,
} from "lucide-react";
import { routeForRole, useAuth } from "@/hooks/useAuth";
import { useTheme } from "@/hooks/useTheme";
import { apiRequest, formatFcfa } from "@/lib/api";
import {
  GRAND_LOME_LANDMARKS,
  reverseGeocodeLome,
  searchGrandLomePlaces,
  type TogoPlace,
} from "@/lib/togoGeo";
import type { DemoAccount, Product, UserRole } from "@/lib/types";

interface RealBeverageVideo {
  id: string;
  title: string;
  brand: string;
  subtitle: string;
  src: string;
  poster: string;
}

const REAL_BEVERAGE_VIDEOS: RealBeverageVideo[] = [
  {
    id: "casiers-bblome",
    title: "Bouteilles & Casiers BB Lomé",
    brand: "Brasserie BB Lomé",
    subtitle:
      "Embouteillage réel et mise en casiers des bouteilles en verre consignées à Lomé",
    src: "/videos/casiers-usine-bblome.mp4",
    poster: "/images/hero-lome-delivery.jpg",
  },
  {
    id: "pils-bblome",
    title: "PILS — La Bière Togolaise",
    brand: "BB Lomé • Depuis 1964",
    subtitle:
      "Vraies bouteilles verre Pils BB Lomé plongées dans la glace et servies fraîches",
    src: "/videos/pils-bblome.mp4",
    poster: "/images/products/pils-togo.jpg",
  },
  {
    id: "flag-togo",
    title: "Flag Spéciale Glacée à 4°C",
    brand: "BB Lomé • Togo",
    subtitle:
      "Bouteilles verre 65cl et canettes Flag Spéciale fraîchement sorties de la glace",
    src: "/videos/flag-togo.mp4",
    poster: "/images/products/flag-speciale.jpg",
  },
  {
    id: "beaufort-lager",
    title: "Beaufort Lager — Fraîcheur",
    brand: "BB Lomé",
    subtitle:
      "Bouteilles émeraude Beaufort Lager givrées, livrées en casiers et packs à Lomé",
    src: "/videos/beaufort-lager.mp4",
    poster: "/images/products/beaufort-lager.jpg",
  },
  {
    id: "youki-bblome",
    title: "Gamme Youki — BB Lomé",
    brand: "Youki • BB Lomé",
    subtitle:
      "Vraies bouteilles verre Youki Cocktail de Fruits, Agrumes et Orange au Togo",
    src: "/videos/youki-bblome.mp4",
    poster: "/images/products/youki-cocktail.jpg",
  },
  {
    id: "djama-pilsner",
    title: "Djama Pilsner — SNB Togo",
    brand: "SNB Togo",
    subtitle:
      "La Pilsner togolaise pur malt brassée par la Société Nouvelle de Boissons",
    src: "/videos/djama-pilsner.mp4",
    poster: "/images/products/djama-pilsner.jpg",
  },
];

// Authentic Togolese catalog with real web photographs
const STATIC_TOGO_CATALOG: Array<{
  sku: string;
  name: string;
  brand: string;
  category: Product["category"];
  packaging: string;
  unit_price_fcfa: number;
  image_url: string;
  color_hex: string;
}> = [
  {
    sku: "ESS-BIERE-FLAG-C12",
    name: "Flag Spéciale 65cl (Casier x12)",
    brand: "BB Lomé",
    category: "BEER",
    packaging: "Casier de 12 bouteilles verre consignées 65cl",
    unit_price_fcfa: 7800,
    image_url: "/images/products/flag-speciale.jpg",
    color_hex: "#DC2626",
  },
  {
    sku: "ESS-BIERE-BEAUFORT-P6",
    name: "Beaufort Lager 50cl (Pack x6)",
    brand: "BB Lomé",
    category: "BEER",
    packaging: "Pack de 6 bouteilles verre émeraude 50cl",
    unit_price_fcfa: 4200,
    image_url: "/images/products/beaufort-lager.jpg",
    color_hex: "#059669",
  },
  {
    sku: "ESS-BIERE-PILS-C12",
    name: "Pils BB Lomé 65cl (Casier x12)",
    brand: "BB Lomé",
    category: "BEER",
    packaging: "Casier de 12 bouteilles verre 65cl",
    unit_price_fcfa: 6600,
    image_url: "/images/products/pils-togo.jpg",
    color_hex: "#D97706",
  },
  {
    sku: "ESS-BIERE-CASTEL-C12",
    name: "Castel Beer 65cl (Casier x12)",
    brand: "BB Lomé",
    category: "BEER",
    packaging: "Casier de 12 bouteilles verre 65cl",
    unit_price_fcfa: 7200,
    image_url: "/images/products/castel-beer.jpg",
    color_hex: "#B91C1C",
  },
  {
    sku: "ESS-BIERE-AWOOYO-P6",
    name: "Awooyo Spéciale 65cl (Pack x6)",
    brand: "BB Lomé",
    category: "BEER",
    packaging: "Pack de 6 bouteilles verre 65cl",
    unit_price_fcfa: 4500,
    image_url: "/images/products/awooyo-speciale.jpg",
    color_hex: "#78350F",
  },
  {
    sku: "ESS-BIERE-DJAMA-CAN6",
    name: "Djama Pilsner 33cl (Pack x6)",
    brand: "SNB Togo",
    category: "BEER",
    packaging: "Pack de 6 canettes & bouteilles 33cl",
    unit_price_fcfa: 3600,
    image_url: "/images/products/djama-pilsner.jpg",
    color_hex: "#CA8A04",
  },
  {
    sku: "ESS-SODA-YOUKI-COCKTAIL",
    name: "Youki Cocktail de Fruits 50cl (Pack x12)",
    brand: "Youki • BB Lomé",
    category: "SODA",
    packaging: "Casier de 12 bouteilles verre 50cl",
    unit_price_fcfa: 4800,
    image_url: "/images/products/youki-cocktail.jpg",
    color_hex: "#EA580C",
  },
  {
    sku: "ESS-SODA-YOUKI-POMELO",
    name: "Youki Pomelo 33cl (Pack x12)",
    brand: "Youki • BB Lomé",
    category: "SODA",
    packaging: "Pack de 12 bouteilles fraîcheur",
    unit_price_fcfa: 4500,
    image_url: "/images/products/youki-pomelo.jpg",
    color_hex: "#F59E0B",
  },
  {
    sku: "ESS-SODA-COCA-P12",
    name: "Coca-Cola Original Verre 50cl (Casier x12)",
    brand: "Coca-Cola",
    category: "SODA",
    packaging: "Casier de 12 bouteilles verre contour 50cl",
    unit_price_fcfa: 5400,
    image_url: "/images/products/coca-cola.jpg",
    color_hex: "#DC2626",
  },
  {
    sku: "ESS-SODA-FANTA-CAN12",
    name: "Fanta Orange 33cl (Pack x12)",
    brand: "Coca-Cola",
    category: "SODA",
    packaging: "Pack de 12 canettes 33cl",
    unit_price_fcfa: 4800,
    image_url: "/images/products/fanta-orange.jpg",
    color_hex: "#F97316",
  },
  {
    sku: "ESS-JUS-VITALO-C24",
    name: "Vitalo Grenadine 30cl (Casier x24)",
    brand: "Vital'o",
    category: "JUICE",
    packaging: "Casier de 24 bouteilles verre 30cl",
    unit_price_fcfa: 6800,
    image_url: "/images/products/vitalo-grenadine.jpg",
    color_hex: "#E11D48",
  },
  {
    sku: "ESS-EAU-VOLTIC-P6",
    name: "Eau Minérale Voltic 1,5L (Fardeau x6)",
    brand: "Voltic Togo",
    category: "WATER",
    packaging: "Fardeau de 6 bouteilles 1,5L",
    unit_price_fcfa: 2400,
    image_url: "/images/products/eau-voltic.jpg",
    color_hex: "#0284C7",
  },
  {
    sku: "ESS-EAU-POSSOTOME-P6",
    name: "Eau Minérale Thermale Possotomé 1,5L (x6)",
    brand: "Possotomé",
    category: "WATER",
    packaging: "Pack de 6 bouteilles naturelles 1,5L",
    unit_price_fcfa: 2700,
    image_url: "/images/products/eau-possotome.jpg",
    color_hex: "#0D9488",
  },
  {
    sku: "ESS-ENERGY-XXL-CAN12",
    name: "XXL Energy 33cl (Pack x12)",
    brand: "BB Lomé",
    category: "ENERGY",
    packaging: "Pack de 12 canettes énergisantes 33cl",
    unit_price_fcfa: 6000,
    image_url: "/images/products/xxl-energy.jpg",
    color_hex: "#1D4ED8",
  },
];

export default function HomeCommercialLandingPage() {
  const { user, loginWithCredentials, registerAccount } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const router = useRouter();
  const authSectionRef = useRef<HTMLDivElement>(null);

  // Real beverage video states (Hero video + Section 3 video gallery — zero 3D!)
  const [heroVideoIdx, setHeroVideoIdx] = useState<number>(1);
  const [heroMuted, setHeroMuted] = useState<boolean>(true);
  const [galleryVideoIdx, setGalleryVideoIdx] = useState<number>(0);
  const [galleryMuted, setGalleryMuted] = useState<boolean>(true);

  const [authMode, setAuthMode] = useState<"LOGIN" | "REGISTER">("LOGIN");
  const [selectedRole, setSelectedRole] = useState<UserRole>("CLIENT");
  const [storeCategory, setStoreCategory] = useState<string>("ALL");
  const [liveProducts, setLiveProducts] = useState<Product[]>([]);

  // Grand Lomé & Environs precise address search state
  const [selectedPlace, setSelectedPlace] = useState<TogoPlace>(
    GRAND_LOME_LANDMARKS[5]
  );
  const [addressQuery, setAddressQuery] = useState<string>(
    "Tokoin-Séminaire & Tokoin-Habitat, Lomé"
  );
  const [placeSuggestions, setPlaceSuggestions] = useState<TogoPlace[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);

  // Login form state
  const [identifier, setIdentifier] = useState("maquis.palmier@client.tg");
  const [password, setPassword] = useState("Essivivi2026!");

  // Registration form state
  const [fullName, setFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPhone, setRegPhone] = useState("+22890");
  const [regPassword, setRegPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [clientType, setClientType] = useState("MAQUIS");
  const [regLandmarkId, setRegLandmarkId] = useState<string>(
    GRAND_LOME_LANDMARKS[5].id
  );
  const [vehicleType, setVehicleType] = useState("TRICYCLE");
  const [vehiclePlate, setVehiclePlate] = useState("TG-7042-EV");

  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<Product[]>("/products")
      .then((items) => {
        if (items.length > 0) setLiveProducts(items);
      })
      .catch(() => {});

    apiRequest<DemoAccount[]>("/auth/demo-accounts")
      .then(setDemoAccounts)
      .catch(() => {
        setDemoAccounts([
          {
            label: "Maquis Le Palmier — Espace Client",
            role: "CLIENT",
            email: "maquis.palmier@client.tg",
            phone: "+22891220001",
            password_hint: "Essivivi2026!",
            neighborhood: "Tokoin Habitat",
            highlight: "Commande boissons, T-Money/Flooz & suivi GPS live",
          },
          {
            label: "Koffi Mensah — Espace Livreur",
            role: "DRIVER",
            email: "koffi.mensah@essivivi.tg",
            phone: "+22890110001",
            password_hint: "Essivivi2026!",
            neighborhood: "Tokoin / Grand Lomé",
            highlight: "Missions GPS, itinéraire routier & stock véhicule",
          },
          {
            label: "Ama Kpegba — Espace Gestionnaire",
            role: "MANAGER",
            email: "admin@essivivi.tg",
            phone: "+22890000100",
            password_hint: "Essivivi2026!",
            neighborhood: "Dépôt Central Tokoin",
            highlight: "Supervision Grand Lomé, stocks dépôts & carte live",
          },
        ]);
      });
  }, []);

  // Debounced Togo / Grand Lomé Nominatim + DAGL address search
  useEffect(() => {
    if (!showSuggestions) return;
    const timer = setTimeout(() => {
      void searchGrandLomePlaces(addressQuery).then(setPlaceSuggestions);
    }, 220);
    return () => clearTimeout(timer);
  }, [addressQuery, showSuggestions]);

  const handleSelectLomePlace = (place: TogoPlace) => {
    setSelectedPlace(place);
    setAddressQuery(`${place.label} (${place.commune})`);
    setRegLandmarkId(
      GRAND_LOME_LANDMARKS.find((l) => l.id === place.id)?.id ||
        GRAND_LOME_LANDMARKS[0].id
    );
    setShowSuggestions(false);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        "essivivi_selected_place",
        JSON.stringify(place)
      );
    }
  };

  const handleDetectRealGps = () => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const formatted = await reverseGeocodeLome(lat, lng);
        const gpsPlace: TogoPlace = {
          id: "gps-live",
          label: formatted,
          sublabel: `${lat.toFixed(5)}°N, ${lng.toFixed(5)}°E • Togo`,
          commune: "Position GPS",
          lat,
          lng,
        };
        handleSelectLomePlace(gpsPlace);
        setLocatingGps(false);
      },
      () => {
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const displayedCatalog = useMemo(() => {
    const source =
      liveProducts.length > 0
        ? liveProducts.map((p) => ({
            sku: p.sku,
            name: p.name,
            brand: p.brand,
            category: p.category,
            packaging: p.packaging,
            unit_price_fcfa: p.unit_price_fcfa,
            image_url: p.image_url || "/images/products/flag-speciale.jpg",
            color_hex: p.color_hex,
            in_stock: p.in_stock,
          }))
        : STATIC_TOGO_CATALOG.map((p) => ({ ...p, in_stock: true }));

    if (storeCategory === "ALL") return source;
    return source.filter((item) => item.category === storeCategory);
  }, [liveProducts, storeCategory]);

  const scrollToAuthForOrder = () => {
    if (user) {
      router.push(routeForRole(user.role));
      return;
    }
    setSelectedRole("CLIENT");
    authSectionRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const loggedUser = await loginWithCredentials(identifier, password);
      router.push(routeForRole(loggedUser.role));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Échec de connexion."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAccountLogin = async (acc: DemoAccount) => {
    setErrorMsg(null);
    setSelectedRole(acc.role);
    setIdentifier(acc.email);
    setPassword(acc.password_hint);
    setSubmitting(true);
    try {
      const loggedUser = await loginWithCredentials(
        acc.email,
        acc.password_hint
      );
      router.push(routeForRole(loggedUser.role));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Échec de connexion.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    const chosenPlace =
      selectedPlace.id === "gps-live"
        ? selectedPlace
        : GRAND_LOME_LANDMARKS.find((l) => l.id === regLandmarkId) ||
          selectedPlace;
    try {
      const created = await registerAccount({
        full_name: fullName,
        email: regEmail,
        phone: regPhone,
        password: regPassword,
        role: selectedRole,
        business_name: selectedRole === "CLIENT" ? businessName || null : null,
        client_type: selectedRole === "CLIENT" ? clientType : "PARTICULIER",
        default_address: `${chosenPlace.label}, ${chosenPlace.commune}, Grand Lomé, Togo`,
        vehicle_type: selectedRole === "DRIVER" ? vehicleType : "TRICYCLE",
        vehicle_plate: selectedRole === "DRIVER" ? vehiclePlate : null,
        lat: chosenPlace.lat,
        lng: chosenPlace.lng,
      });
      router.push(routeForRole(created.role));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erreur lors de l'inscription."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const activeHeroVideo =
    REAL_BEVERAGE_VIDEOS[heroVideoIdx] || REAL_BEVERAGE_VIDEOS[0];
  const activeGalleryVideo =
    REAL_BEVERAGE_VIDEOS[galleryVideoIdx] || REAL_BEVERAGE_VIDEOS[1];

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Announcement Strip */}
      <div className="bg-[#067A46] text-white text-xs py-2 px-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <p className="font-bold flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>
              Livraison express de boissons glacées dans les 13 communes du
              Grand Lomé &amp; environs (Golfe 1–7 &amp; Agoè-Nyivé 1–6)
            </span>
          </p>
          <span className="hidden md:inline font-semibold text-emerald-100">
            Dépôts Tokoin • Agoè-Assiyéyé RN1 • Baguida RN2
          </span>
        </div>
      </div>

      {/* Commercial Marketplace Sticky Header */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#171A1E]/95 backdrop-blur-xl border-b border-stone-200/90 dark:border-zinc-800 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#067A46] flex items-center justify-center shadow-md shadow-emerald-700/20 relative overflow-hidden">
              <span className="font-black text-white text-lg tracking-tighter">
                EV
              </span>
              <span className="absolute bottom-0 inset-x-0 h-1 bg-amber-400" />
            </div>
            <div>
              <span className="font-black text-xl tracking-tight text-slate-900 dark:text-white">
                ESSI
                <span className="text-[#067A46] dark:text-emerald-400">
                  VIVI
                </span>
              </span>
              <p className="text-[11px] font-medium text-stone-500 dark:text-zinc-400">
                La livraison de boissons à Lomé
              </p>
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-6 text-xs font-bold text-slate-700 dark:text-zinc-300">
            <a
              href="#catalogue"
              className="hover:text-[#067A46] dark:hover:text-emerald-400 transition-colors"
            >
              Nos Boissons
            </a>
            <a
              href="#videos-boissons"
              className="hover:text-[#067A46] dark:hover:text-emerald-400 transition-colors"
            >
              Vidéos Officielles
            </a>
            <a
              href="#zones-lome"
              className="hover:text-[#067A46] dark:hover:text-emerald-400 transition-colors"
            >
              Grand Lomé &amp; Environs
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-stone-100 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 text-xs font-bold text-slate-700 dark:text-zinc-200 max-w-[230px]">
              <MapPin className="w-3.5 h-3.5 text-[#067A46] shrink-0" />
              <span className="truncate">{selectedPlace.label}</span>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Mode clair / sombre"
              className="p-2.5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-900 hover:border-[#067A46] transition-colors"
            >
              {theme === "dark" ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => router.push(routeForRole(user.role))}
                className="px-4 py-2.5 rounded-xl bg-[#067A46] hover:bg-[#056339] text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-colors"
              >
                <span>Mon espace</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  authSectionRef.current?.scrollIntoView({ behavior: "smooth" })
                }
                className="px-4 py-2.5 rounded-xl bg-[#067A46] hover:bg-[#056339] text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-colors"
              >
                <span>Connexion / Inscription</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* SECTION 1: COMMERCIAL HERO + REAL BEVERAGE VIDEO + GRAND LOME ADDRESS SEARCH */}
      <section className="relative overflow-hidden border-b border-stone-200/80 dark:border-zinc-800/80 bg-gradient-to-br from-[#FFFDF7] via-[#F5FBF7] to-[#FEF7EC] dark:from-[#131716] dark:via-[#111513] dark:to-[#171511]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-6 space-y-6"
          >
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-bold">
              <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Livraison en 20 à 35 min • Lomé &amp; Grand Lomé (Togo)</span>
            </div>

            <div className="space-y-3">
              <h1 className="text-4xl sm:text-6xl font-black tracking-tight text-slate-900 dark:text-white leading-[1.06]">
                ESSI
                <span className="text-[#067A46] dark:text-emerald-400">
                  VIVI
                </span>
                <span className="block text-2xl sm:text-3xl font-extrabold text-slate-800 dark:text-zinc-200 mt-2">
                  La livraison de boissons à Lomé
                </span>
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-300 max-w-xl leading-relaxed">
                Vos vrais casiers et packs authentiques —{" "}
                <strong className="text-slate-900 dark:text-white">
                  Flag Spéciale, Beaufort Lager, Pils BB Lomé, Castel, Awooyo,
                  Djama, Youki, Vitalo, Voltic et Possotomé
                </strong>{" "}
                — livrés bien glacés aux maquis, bars, restaurants, hôtels et
                domiciles dans tout Lomé et ses environs.
              </p>
            </div>

            {/* Real Togo / Grand Lomé Delivery Address Search Bar */}
            <div className="relative max-w-xl">
              <div className="p-2 rounded-2xl bg-white dark:bg-[#1C2024] border-2 border-stone-200 dark:border-zinc-700 focus-within:border-[#067A46] shadow-commercial-lg flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="flex items-center gap-2.5 flex-1 px-3 py-1.5">
                  <MapPin className="w-5 h-5 text-[#067A46] shrink-0" />
                  <input
                    type="text"
                    value={addressQuery}
                    onFocus={() => {
                      setShowSuggestions(true);
                      if (placeSuggestions.length === 0) {
                        setPlaceSuggestions(GRAND_LOME_LANDMARKS.slice(0, 8));
                      }
                    }}
                    onChange={(e) => {
                      setAddressQuery(e.target.value);
                      setShowSuggestions(true);
                    }}
                    placeholder="Entrez votre quartier, rue ou carrefour (Tokoin, Agoè, Baguida, Sagbado...)"
                    className="w-full bg-transparent text-xs sm:text-sm font-semibold text-slate-900 dark:text-white outline-none placeholder:text-stone-400"
                  />
                </div>

                <div className="flex items-center gap-2 px-1 sm:px-0">
                  <button
                    type="button"
                    onClick={handleDetectRealGps}
                    disabled={locatingGps}
                    className="px-3 py-2.5 rounded-xl bg-stone-100 dark:bg-zinc-800 hover:bg-stone-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
                    title="Utiliser ma position GPS exacte au Togo"
                  >
                    <Crosshair className="w-3.5 h-3.5 text-[#067A46]" />
                    <span>{locatingGps ? "GPS..." : "Me localiser"}</span>
                  </button>

                  <a
                    href="#catalogue"
                    className="px-4 py-2.5 rounded-xl bg-[#067A46] hover:bg-[#056339] text-white text-xs font-black flex items-center justify-center gap-1.5 shrink-0 shadow-sm transition-colors"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Commander</span>
                  </a>
                </div>
              </div>

              {/* Autocomplete Dropdown of Verified Togo / Grand Lomé Places */}
              {showSuggestions && placeSuggestions.length > 0 ? (
                <div className="absolute left-0 right-0 mt-2 z-30 rounded-2xl bg-white dark:bg-[#1C2024] border border-stone-200 dark:border-zinc-700 shadow-2xl max-h-72 overflow-y-auto divide-y divide-stone-100 dark:divide-zinc-800">
                  <div className="px-3.5 py-2 flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-zinc-400 bg-stone-50 dark:bg-zinc-900/70">
                    <span>Localités Grand Lomé &amp; OpenStreetMap Togo</span>
                    <button
                      type="button"
                      onClick={() => setShowSuggestions(false)}
                      className="text-[#067A46] hover:underline"
                    >
                      Fermer
                    </button>
                  </div>
                  {placeSuggestions.map((place) => (
                    <button
                      key={place.id}
                      type="button"
                      onClick={() => handleSelectLomePlace(place)}
                      className="w-full px-4 py-2.5 text-left hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30 flex items-start justify-between gap-3 transition-colors"
                    >
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          {place.label}
                        </p>
                        <p className="text-[11px] text-stone-500 dark:text-zinc-400 line-clamp-1">
                          {place.sublabel}
                        </p>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600/10 text-[#067A46] dark:text-emerald-300 shrink-0">
                        {place.commune}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Quick Neighborhood Chips across Lomé & Environs */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-stone-500 dark:text-zinc-400 font-semibold mr-1">
                Zones populaires :
              </span>
              {GRAND_LOME_LANDMARKS.filter((l) =>
                [
                  "tokoin-seminaire",
                  "be-kpota",
                  "assigame",
                  "adidogome-douane",
                  "agoe-assiyeye",
                  "hedzranawoe",
                  "baguida",
                  "sagbado",
                  "zanguera",
                ].includes(l.id)
              ).map((place) => (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => handleSelectLomePlace(place)}
                  className={`px-2.5 py-1 rounded-full font-semibold border transition-colors ${
                    selectedPlace.id === place.id
                      ? "bg-[#067A46] text-white border-[#067A46]"
                      : "bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-[#067A46]"
                  }`}
                >
                  {place.label.split("—")[0].split("&")[0].trim()}
                </button>
              ))}
            </div>
          </motion.div>

          {/* Right 6 cols: REAL AUTOPLAYING BEVERAGE VIDEO + REAL PHOTO THUMBNAILS (Zero 3D!) */}
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.08 }}
            className="lg:col-span-6"
          >
            <div className="rounded-3xl overflow-hidden bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial-lg">
              <div className="relative aspect-video bg-black overflow-hidden">
                <video
                  key={activeHeroVideo.id}
                  src={activeHeroVideo.src}
                  poster={activeHeroVideo.poster}
                  autoPlay
                  muted={heroMuted}
                  loop
                  playsInline
                  className="w-full h-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25" />

                <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                  <span className="px-3 py-1 rounded-full bg-amber-500 text-slate-950 font-black text-[11px] shadow">
                    {activeHeroVideo.brand}
                  </span>
                  <button
                    type="button"
                    onClick={() => setHeroMuted((m) => !m)}
                    className="px-3 py-1.5 rounded-full bg-black/65 hover:bg-black/85 text-white text-[11px] font-bold flex items-center gap-1.5 backdrop-blur-md border border-white/20 transition-colors"
                  >
                    {heroMuted ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5 text-amber-300" />
                        <span>Activer le son</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Son actif</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="pointer-events-none absolute bottom-3.5 left-4 right-4 text-white">
                  <p className="text-base sm:text-lg font-black leading-tight">
                    {activeHeroVideo.title}
                  </p>
                  <p className="text-xs text-stone-200 line-clamp-1 mt-0.5">
                    {activeHeroVideo.subtitle}
                  </p>
                </div>
              </div>

              {/* Quick Real Video Selector Strip with Real Bottle/Crate Photos */}
              <div className="p-3 bg-stone-50 dark:bg-zinc-900/90 border-t border-stone-200 dark:border-zinc-800 grid grid-cols-3 sm:grid-cols-6 gap-2">
                {REAL_BEVERAGE_VIDEOS.map((vid, idx) => (
                  <button
                    key={vid.id}
                    type="button"
                    onClick={() => setHeroVideoIdx(idx)}
                    className={`group rounded-xl overflow-hidden border text-left transition-all ${
                      heroVideoIdx === idx
                        ? "border-[#067A46] ring-2 ring-[#067A46]/30 bg-white dark:bg-zinc-800"
                        : "border-stone-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900 hover:border-[#067A46]"
                    }`}
                  >
                    <div className="relative h-12 bg-white dark:bg-zinc-950 overflow-hidden">
                      <img
                        src={vid.poster}
                        alt={vid.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                      <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                        <Play className="w-3.5 h-3.5 text-white fill-white" />
                      </div>
                    </div>
                    <p className="px-1.5 py-1 text-[10px] font-bold truncate text-slate-800 dark:text-zinc-200">
                      {vid.title.split("—")[0].trim()}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* SECTION 2: REAL PHOTOGRAPHIC BEVERAGE CATALOG STOREFRONT */}
      <section
        id="catalogue"
        className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-12 space-y-6"
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <span className="text-xs font-black uppercase tracking-wider text-[#067A46] dark:text-emerald-400">
              Catalogue Authentique Togo
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1">
              Nos boissons fraîches livrées à{" "}
              {selectedPlace.label.split("—")[0].trim()}
            </h2>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            {[
              ["ALL", "Toutes (14)"],
              ["BEER", "Bières BB Lomé & SNB"],
              ["SODA", "Sodas & Youki"],
              ["WATER", "Eaux Minérales"],
              ["JUICE", "Jus"],
              ["ENERGY", "Énergie"],
            ].map(([code, label]) => (
              <button
                key={code}
                type="button"
                onClick={() => setStoreCategory(code)}
                className={`px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap border transition-all ${
                  storeCategory === code
                    ? "bg-[#067A46] text-white border-[#067A46] shadow-sm"
                    : "bg-white dark:bg-[#1A1D21] text-slate-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-[#067A46]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
          {displayedCatalog.map((item) => (
            <div
              key={item.sku}
              className="group rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200/90 dark:border-zinc-800 overflow-hidden shadow-commercial hover:shadow-commercial-lg transition-all flex flex-col"
            >
              <div className="relative aspect-[96/76] bg-white dark:bg-zinc-900 overflow-hidden border-b border-stone-100 dark:border-zinc-800">
                <img
                  src={item.image_url}
                  alt={item.name}
                  loading="lazy"
                  className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                />
                <span
                  className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full text-[10px] font-black text-white shadow"
                  style={{ backgroundColor: item.color_hex }}
                >
                  {item.brand}
                </span>
                <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/95 dark:bg-zinc-900/90 text-[#067A46] dark:text-emerald-400 shadow-sm">
                  Glacé 4°C
                </span>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                    {item.name}
                  </h3>
                  <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-1">
                    {item.packaging}
                  </p>
                </div>

                <div className="pt-3 border-t border-stone-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-base font-black text-slate-900 dark:text-white">
                      {formatFcfa(item.unit_price_fcfa)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={scrollToAuthForOrder}
                    className="px-3.5 py-2 rounded-xl bg-[#067A46] hover:bg-[#056339] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>Commander</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION 3: REAL TOGOLESE BEVERAGE VIDEOS SHOWCASE (ZERO 3D!) + MULTI-SPACE AUTH PORTAL */}
      <section
        id="videos-boissons"
        ref={authSectionRef}
        className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
      >
        {/* Left 7 cols: Real Official BB Lomé & SNB Togo Videos + Grand Lomé Coverage */}
        <div className="lg:col-span-7 space-y-5">
          <div className="space-y-1.5">
            <span className="text-xs font-black uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5" />
              Vidéos Réelles — Brasserie BB Lomé &amp; SNB Togo
            </span>
            <h2 className="text-2xl font-black text-slate-900 dark:text-white">
              Découvrez nos vraies boissons et casiers du Togo en vidéo
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400">
              Pils BB Lomé, Flag Spéciale glacée à 4°C, Beaufort Lager, Youki,
              Djama Pilsner et mise en casiers réelle à l&apos;usine de Lomé.
            </p>
          </div>

          {/* Video Brand Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {REAL_BEVERAGE_VIDEOS.map((vid, idx) => (
              <button
                key={vid.id}
                type="button"
                onClick={() => setGalleryVideoIdx(idx)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border flex items-center gap-1.5 ${
                  galleryVideoIdx === idx
                    ? "bg-[#067A46] text-white border-[#067A46] shadow-sm"
                    : "bg-white dark:bg-[#1A1D21] border-stone-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-[#067A46]"
                }`}
              >
                <Play className="w-3 h-3 fill-current" />
                <span>{vid.title.split("—")[0].trim()}</span>
              </button>
            ))}
          </div>

          {/* Real HTML5 MP4 Video Showcase Card */}
          <div className="rounded-3xl overflow-hidden bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial-lg">
            <div className="relative aspect-video bg-black">
              <video
                key={activeGalleryVideo.id}
                src={activeGalleryVideo.src}
                poster={activeGalleryVideo.poster}
                autoPlay
                muted={galleryMuted}
                loop
                playsInline
                controls
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[11px] font-black">
                    {activeGalleryVideo.brand}
                  </span>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    {activeGalleryVideo.title}
                  </h3>
                </div>
                <p className="text-xs text-stone-500 dark:text-zinc-400 mt-1">
                  {activeGalleryVideo.subtitle}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setGalleryMuted((m) => !m)}
                  className="px-3 py-2 rounded-xl bg-stone-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 text-xs font-bold flex items-center gap-1.5"
                >
                  {galleryMuted ? (
                    <>
                      <VolumeX className="w-3.5 h-3.5 text-amber-600" />
                      <span>Son</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5 text-[#067A46]" />
                      <span>Son actif</span>
                    </>
                  )}
                </button>
                <a
                  href="#catalogue"
                  className="px-3.5 py-2 rounded-xl bg-[#067A46] hover:bg-[#056339] text-white text-xs font-bold"
                >
                  Voir au catalogue
                </a>
              </div>
            </div>
          </div>

          {/* Grand Lomé & Environs Coverage Highlights */}
          <div
            id="zones-lome"
            className="p-5 rounded-2xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#067A46]" />
                Couverture complète : Lomé, Golfe 1–7, Agoè-Nyivé 1–6 &amp;
                Environs
              </h3>
              <span className="text-[11px] font-bold text-[#067A46] dark:text-emerald-400">
                Frais dès 500 FCFA
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
              Tokoin • Bè &amp; Akodésséwa • Centre-Ville Assivito &amp;
              Amoutivé • Nyékonakpoè • Kodjoviakopé (Aflao) • Hedzranawoé,
              Aéroport &amp; Kégué • Djidjolé, Totsi &amp; Agbalépédogan •
              Adidogomé, Sagbado &amp; Ségbé • Agoè-Assiyéyé &amp; Cacavéli •
              Légbassito &amp; Vakpossito • Zanguéra • Baguida, Avépozo &amp;
              Kpogan • Togblékopé &amp; Adétikopé.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-900/80 border border-stone-200/70 dark:border-zinc-800">
                <p className="text-xs font-black text-slate-900 dark:text-white">
                  Attribution PostGIS
                </p>
                <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5">
                  Sélection automatique du livreur le plus proche disposant du
                  stock embarqué.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-900/80 border border-stone-200/70 dark:border-zinc-800">
                <p className="text-xs font-black text-slate-900 dark:text-white">
                  T-Money, Flooz &amp; Cash
                </p>
                <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5">
                  Paiement Mobile Money Togo ou espèces à la remise des casiers.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-900/80 border border-stone-200/70 dark:border-zinc-800">
                <p className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#067A46]" />
                  Preuve Sécurisée
                </p>
                <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5">
                  Validation par code client à 4 chiffres ou signature tactile.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right 5 cols: Multi-Role Login / Registration Card */}
        <div className="lg:col-span-5 p-6 rounded-3xl bg-white dark:bg-[#1A1D21] border border-stone-200 dark:border-zinc-800 shadow-commercial-lg space-y-5">
          <div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white">
              Accéder à votre espace ESSIVIVI
            </h2>
            <p className="text-xs text-stone-500 dark:text-zinc-400">
              Trois espaces synchronisés en temps réel : Client, Livreur et
              Gestionnaire.
            </p>
          </div>

          {/* Mode Switcher: Connexion / Inscription */}
          <div className="grid grid-cols-2 p-1 rounded-2xl bg-stone-100 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => {
                setAuthMode("LOGIN");
                setErrorMsg(null);
              }}
              className={`py-2.5 rounded-xl text-xs font-black transition-all ${
                authMode === "LOGIN"
                  ? "bg-[#067A46] text-white shadow-sm"
                  : "text-stone-500 dark:text-zinc-400"
              }`}
            >
              Connexion
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode("REGISTER");
                setErrorMsg(null);
              }}
              className={`py-2.5 rounded-xl text-xs font-black transition-all ${
                authMode === "REGISTER"
                  ? "bg-[#067A46] text-white shadow-sm"
                  : "text-stone-500 dark:text-zinc-400"
              }`}
            >
              Créer un compte
            </button>
          </div>

          {/* Role Selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-stone-600 dark:text-zinc-400">
              Votre profil :
            </label>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {(
                [
                  ["CLIENT", "Client", "🍺"],
                  ["DRIVER", "Livreur", "🛵"],
                  ["MANAGER", "Gestionnaire", "📊"],
                ] as Array<[UserRole, string, string]>
              ).map(([roleCode, label, emoji]) => (
                <button
                  key={roleCode}
                  type="button"
                  onClick={() => {
                    setSelectedRole(roleCode);
                    if (authMode === "LOGIN") {
                      const matching = demoAccounts.find(
                        (d) => d.role === roleCode
                      );
                      if (matching) {
                        setIdentifier(matching.email);
                        setPassword(matching.password_hint);
                      }
                    }
                  }}
                  className={`py-2.5 px-2 rounded-xl font-black border flex flex-col items-center gap-1 transition-all ${
                    selectedRole === roleCode
                      ? "bg-emerald-600/10 border-[#067A46] text-[#067A46] dark:text-emerald-300 shadow-sm"
                      : "bg-stone-50 dark:bg-zinc-900 border-stone-200 dark:border-zinc-800 text-stone-500"
                  }`}
                >
                  <span className="text-base">{emoji}</span>
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {errorMsg ? (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
              {errorMsg}
            </div>
          ) : null}

          {authMode === "LOGIN" ? (
            <form onSubmit={handleLoginSubmit} className="space-y-3.5 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-zinc-300">
                  E-mail ou Téléphone (+228)
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="ex: maquis.palmier@client.tg ou +22891220001"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700 focus:border-[#067A46] outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-zinc-300">
                  Mot de passe
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700 focus:border-[#067A46] outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-[#067A46] hover:bg-[#056339] text-white font-black text-sm shadow-md shadow-emerald-700/20 flex items-center justify-center gap-2 transition-colors"
              >
                <UserCheck className="w-4 h-4" />
                <span>
                  {submitting ? "Connexion en cours..." : "Se connecter"}
                </span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  placeholder="Nom complet"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                />
                <input
                  type="tel"
                  required
                  placeholder="Téléphone (+228...)"
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                />
              </div>

              <input
                type="email"
                required
                placeholder="Adresse e-mail"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
              />

              <input
                type="password"
                required
                minLength={8}
                placeholder="Mot de passe (8+ caractères, lettres & chiffres)"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
              />

              <div className="space-y-1">
                <label className="font-bold text-slate-600 dark:text-zinc-300 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#067A46]" />
                  Localité précise (Grand Lomé &amp; Environs) :
                </label>
                <select
                  value={regLandmarkId}
                  onChange={(e) => setRegLandmarkId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                >
                  {GRAND_LOME_LANDMARKS.map((lm) => (
                    <option key={lm.id} value={lm.id}>
                      {lm.label} ({lm.commune})
                    </option>
                  ))}
                </select>
              </div>

              {selectedRole === "CLIENT" ? (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Établissement (optionnel)"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                  />
                  <select
                    value={clientType}
                    onChange={(e) => setClientType(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                  >
                    <option value="MAQUIS">Maquis</option>
                    <option value="BAR">Bar</option>
                    <option value="RESTAURANT">Restaurant</option>
                    <option value="BOUTIQUE">Boutique / Cave</option>
                    <option value="PARTICULIER">Domicile / Particulier</option>
                  </select>
                </div>
              ) : null}

              {selectedRole === "DRIVER" ? (
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={vehicleType}
                    onChange={(e) => setVehicleType(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                  >
                    <option value="TRICYCLE">Tricycle</option>
                    <option value="VAN">Fourgonnette</option>
                    <option value="MOTO">Moto Cargo</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Immatriculation (TG-...)"
                    value={vehiclePlate}
                    onChange={(e) => setVehiclePlate(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700"
                  />
                </div>
              ) : null}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-sm shadow-md transition-colors"
              >
                {submitting ? "Inscription..." : "Créer mon compte ESSIVIVI"}
              </button>
            </form>
          )}

          {/* Quick-access Lomé accounts */}
          <div className="pt-3 border-t border-stone-200 dark:border-zinc-800 space-y-2">
            <p className="text-[11px] font-bold text-stone-500 dark:text-zinc-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#067A46]" />
              Accès rapide — Comptes actifs à Lomé :
            </p>
            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleQuickAccountLogin(acc)}
                  className="w-full p-2.5 rounded-xl bg-stone-50 dark:bg-zinc-900 hover:border-[#067A46] border border-stone-200 dark:border-zinc-800 text-left flex items-center justify-between gap-2 transition-colors text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">
                      {acc.label}
                    </p>
                    <p className="text-[10px] text-stone-500 dark:text-zinc-400">
                      {acc.neighborhood} • {acc.highlight}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-600/10 text-[#067A46] dark:text-emerald-300 font-black text-[10px] shrink-0">
                    Ouvrir →
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Commercial Footer */}
      <footer className="mt-auto border-t border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#171A1E] py-6 px-4 text-xs text-stone-500 dark:text-zinc-400">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <p className="font-bold text-slate-800 dark:text-zinc-200">
            ESSIVIVI SARL — La livraison de boissons à Lomé &amp; Grand Lomé
            (Togo)
          </p>
          <p>
            Service Client Lomé : +228 22 21 45 00 • Paiement T-Money, Flooz
            &amp; Espèces
          </p>
        </div>
      </footer>
    </div>
  );
}
