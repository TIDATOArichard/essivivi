"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  CheckCircle2,
  Droplets,
  MapPin,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Truck,
  UserCheck,
  Zap,
} from "lucide-react";
import type { ActiveShowcaseModel } from "@/components/three/BeverageHero3DScene";
import { routeForRole, useAuth } from "@/hooks/useAuth";
import { useTheme } from "@/hooks/useTheme";
import { apiRequest } from "@/lib/api";
import type { DemoAccount, UserRole } from "@/lib/types";

const BeverageHero3DScene = dynamic(
  () => import("@/components/three/BeverageHero3DScene"),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-[430px] sm:h-[500px] rounded-3xl bg-slate-900/70 border border-cyan-500/20 animate-pulse flex items-center justify-center text-xs font-bold text-cyan-300">
        Chargement de la scène 3D .GLB ESSIVIVI...
      </div>
    ),
  }
);

const LOME_NEIGHBORHOODS: Array<{ name: string; lat: number; lng: number }> = [
  { name: "Tokoin", lat: 6.1585, lng: 1.2195 },
  { name: "Bè", lat: 6.1375, lng: 1.246 },
  { name: "Nyékonakpoè", lat: 6.1365, lng: 1.2035 },
  { name: "Adidogomé", lat: 6.1855, lng: 1.161 },
  { name: "Agoè-Nyivé", lat: 6.223, lng: 1.213 },
  { name: "Hedzranawoé", lat: 6.178, lng: 1.239 },
  { name: "Kodjoviakopé", lat: 6.1245, lng: 1.205 },
  { name: "Baguida", lat: 6.1615, lng: 1.318 },
];

export default function Home3DLandingPage() {
  const { user, loginWithCredentials, registerAccount } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const router = useRouter();

  const [focusModel, setFocusModel] = useState<ActiveShowcaseModel>("ALL");
  const [authMode, setAuthMode] = useState<"LOGIN" | "REGISTER">("LOGIN");
  const [selectedRole, setSelectedRole] = useState<UserRole>("CLIENT");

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
  const [neighborhoodIdx, setNeighborhoodIdx] = useState(0);
  const [vehicleType, setVehicleType] = useState("TRICYCLE");
  const [vehiclePlate, setVehiclePlate] = useState("TG-7042-EV");

  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<DemoAccount[]>("/auth/demo-accounts")
      .then(setDemoAccounts)
      .catch(() => {
        // Fallback offline showcase cards if backend container is still warming up
        setDemoAccounts([
          {
            label: "Ama Kpegba — Gestionnaire",
            role: "MANAGER",
            email: "admin@essivivi.tg",
            phone: "+22890000100",
            password_hint: "Essivivi2026!",
            neighborhood: "Tokoin Séminaire",
            highlight: "Dashboard global, stocks, flotte live & Ville 3D",
          },
          {
            label: "Koffi Mensah — Livreur Tricycle",
            role: "DRIVER",
            email: "koffi.mensah@essivivi.tg",
            phone: "+22890110001",
            password_hint: "Essivivi2026!",
            neighborhood: "Tokoin",
            highlight: "GPS continu, stock embarqué & preuve de livraison",
          },
          {
            label: "Maquis Le Palmier — Client Favori",
            role: "CLIENT",
            email: "maquis.palmier@client.tg",
            phone: "+22891220001",
            password_hint: "Essivivi2026!",
            neighborhood: "Tokoin Habitat",
            highlight: "Catalogue frais, T-Money/Flooz & suivi carte live",
          },
        ]);
      });
  }, []);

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

  const handleQuickDemoLogin = async (acc: DemoAccount) => {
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
      setErrorMsg(
        err instanceof Error ? err.message : "Échec connexion compte démo."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    const chosenZone = LOME_NEIGHBORHOODS[neighborhoodIdx] || LOME_NEIGHBORHOODS[0];
    try {
      const created = await registerAccount({
        full_name: fullName,
        email: regEmail,
        phone: regPhone,
        password: regPassword,
        role: selectedRole,
        business_name: selectedRole === "CLIENT" ? businessName || null : null,
        client_type: selectedRole === "CLIENT" ? clientType : "PARTICULIER",
        default_address: `Quartier ${chosenZone.name}, Lomé, Togo`,
        vehicle_type: selectedRole === "DRIVER" ? vehicleType : "TRICYCLE",
        vehicle_plate: selectedRole === "DRIVER" ? vehiclePlate : null,
        lat: chosenZone.lat,
        lng: chosenZone.lng,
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

  return (
    <div className="min-h-screen relative overflow-x-hidden">
      {/* Ambient beverage freshness background glows */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-32 -left-24 w-96 h-96 rounded-full bg-cyan-400/20 blur-3xl" />
        <div className="absolute top-1/3 -right-24 w-[28rem] h-[28rem] rounded-full bg-amber-400/15 blur-3xl" />
        <div className="absolute bottom-0 left-1/3 w-96 h-96 rounded-full bg-sky-500/15 blur-3xl" />
      </div>

      {/* Top Navigation */}
      <header className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-400 via-sky-500 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/30">
            <Droplets className="w-6 h-6 text-white" />
          </div>
          <div>
            <span className="font-black text-xl tracking-tight bg-gradient-to-r from-cyan-500 via-sky-400 to-amber-400 bg-clip-text text-transparent">
              ESSIVIVI
            </span>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              La livraison de boissons à Lomé • Togo
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {user ? (
            <button
              type="button"
              onClick={() => router.push(routeForRole(user.role))}
              className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-lg shadow-cyan-500/20"
            >
              <span>Mon espace ({user.role})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Mode clair / sombre"
            className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 hover:border-cyan-400 transition-colors"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-slate-700" />
            )}
          </button>
        </div>
      </header>

      {/* Main Hero + 3D GLB Stage + Auth Portal */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-2 pb-14 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left 7 cols: Brand Identity + Interactive 3D .GLB Showcase */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55 }}
          className="lg:col-span-7 space-y-6"
        >
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-cyan-500/10 border border-cyan-400/30 text-cyan-600 dark:text-cyan-300 text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Fraîcheur garantie • Bè • Tokoin • Adidogomé • Agoè • Baguida</span>
          </div>

          <div className="space-y-3">
            <h1 className="text-4xl sm:text-6xl font-black tracking-tight leading-[1.05]">
              <span className="bg-gradient-to-r from-cyan-400 via-sky-400 to-amber-400 bg-clip-text text-transparent">
                ESSIVIVI
              </span>
              <span className="block text-2xl sm:text-3xl font-extrabold text-slate-800 dark:text-slate-100 mt-2">
                La livraison de boissons à Lomé
              </span>
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              Casiers glacés, bouteilles et canettes livrés en un éclair aux maquis,
              bars, restaurants et particuliers de Lomé. Trois espaces connectés en
              temps réel avec attribution intelligente PostGIS et suivi GPS en direct.
            </p>
          </div>

          {/* 3D Model Selector Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["ALL", "Scène 3D Complète"],
                ["BOTTLE", "Bouteille Verre (.glb)"],
                ["CAN", "Canette Glacée (.glb)"],
                ["CRATE", "Casier 12 Bouteilles (.glb)"],
              ] as Array<[ActiveShowcaseModel, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFocusModel(key)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                  focusModel === key
                    ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white border-transparent shadow-md shadow-cyan-500/25"
                    : "bg-white/80 dark:bg-slate-900/75 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-cyan-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Real Binary .GLB React Three Fiber Interactive Stage */}
          <BeverageHero3DScene focusModel={focusModel} />

          {/* Value Proposition Highlights */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="p-4 rounded-2xl bg-white/80 dark:bg-slate-900/75 border border-slate-200 dark:border-cyan-950/60 space-y-1">
              <Zap className="w-5 h-5 text-amber-400" />
              <h3 className="text-xs font-black">Temps Réel Instantané</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Synchronisation Socket.IO & Redis entre Client, Livreur et Gestionnaire.
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white/80 dark:bg-slate-900/75 border border-slate-200 dark:border-cyan-950/60 space-y-1">
              <Truck className="w-5 h-5 text-cyan-400" />
              <h3 className="text-xs font-black">Attribution PostGIS & Stock</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Calcul du livreur proche, contrôle du stock embarqué et détour dépôt.
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white/80 dark:bg-slate-900/75 border border-slate-200 dark:border-cyan-950/60 space-y-1">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              <h3 className="text-xs font-black">T-Money, Flooz & Preuve</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Paiement Mobile Money ou espèces, code à 4 chiffres ou signature tactile.
              </p>
            </div>
          </div>
        </motion.div>

        {/* Right 5 cols: Multi-Role Login / Registration Card + 1-Click Demo */}
        <motion.div
          initial={{ opacity: 0, x: 22 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.55, delay: 0.1 }}
          className="lg:col-span-5 p-6 rounded-3xl bg-white/95 dark:bg-[#071829]/95 border border-slate-200 dark:border-cyan-900/60 shadow-2xl space-y-5 backdrop-blur-xl"
        >
          {/* Mode Switcher: Connexion / Inscription */}
          <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setAuthMode("LOGIN");
                setErrorMsg(null);
              }}
              className={`py-2.5 rounded-xl text-xs font-black transition-all ${
                authMode === "LOGIN"
                  ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow"
                  : "text-slate-500"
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
                  ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow"
                  : "text-slate-500"
              }`}
            >
              Inscription
            </button>
          </div>

          {/* Role Selector (Client, Livreur, Gestionnaire) */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Choisissez votre espace :
            </label>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {(
                [
                  ["CLIENT", "Client", "🍹"],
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
                      ? "bg-cyan-500/15 border-cyan-400 text-cyan-600 dark:text-cyan-300 shadow-sm"
                      : "bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-500"
                  }`}
                >
                  <span className="text-base">{emoji}</span>
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {errorMsg ? (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-500 dark:text-rose-300 text-xs font-semibold">
              {errorMsg}
            </div>
          ) : null}

          {authMode === "LOGIN" ? (
            <form onSubmit={handleLoginSubmit} className="space-y-3.5 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-600 dark:text-slate-300">
                  E-mail ou Téléphone (+228)
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="ex: admin@essivivi.tg ou +22890000100"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-cyan-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-600 dark:text-slate-300">
                  Mot de passe
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-cyan-400 outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 via-sky-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-black text-sm shadow-lg shadow-cyan-500/25 flex items-center justify-center gap-2"
              >
                <UserCheck className="w-4 h-4" />
                <span>
                  {submitting ? "Connexion sécurisée..." : "Accéder à mon espace"}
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
                  className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
                />
                <input
                  type="tel"
                  required
                  placeholder="Téléphone (+228...)"
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
                />
              </div>

              <input
                type="email"
                required
                placeholder="Adresse e-mail"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
              />

              <input
                type="password"
                required
                minLength={8}
                placeholder="Mot de passe (8+ caractères, lettres & chiffres)"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
              />

              <div className="space-y-1">
                <label className="font-bold text-slate-500 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-cyan-500" />
                  Quartier principal à Lomé :
                </label>
                <select
                  value={neighborhoodIdx}
                  onChange={(e) => setNeighborhoodIdx(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
                >
                  {LOME_NEIGHBORHOODS.map((n, idx) => (
                    <option key={n.name} value={idx}>
                      {n.name} (Lomé)
                    </option>
                  ))}
                </select>
              </div>

              {selectedRole === "CLIENT" ? (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Nom établissement (optionnel)"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
                  />
                  <select
                    value={clientType}
                    onChange={(e) => setClientType(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
                  >
                    <option value="MAQUIS">Maquis</option>
                    <option value="BAR">Bar</option>
                    <option value="RESTAURANT">Restaurant</option>
                    <option value="BOUTIQUE">Boutique</option>
                    <option value="PARTICULIER">Particulier</option>
                  </select>
                </div>
              ) : null}

              {selectedRole === "DRIVER" ? (
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={vehicleType}
                    onChange={(e) => setVehicleType(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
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
                    className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800"
                  />
                </div>
              ) : null}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-sm shadow-lg"
              >
                {submitting
                  ? "Création du compte..."
                  : `Créer mon compte ${selectedRole}`}
              </button>
            </form>
          )}

          {/* 1-Click Demo Accounts for Lomé */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              Connexion instantanée — Comptes de démonstration Lomé :
            </p>
            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleQuickDemoLogin(acc)}
                  className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/75 hover:border-cyan-400 border border-slate-200 dark:border-slate-800 text-left flex items-center justify-between gap-2 transition-colors text-xs"
                >
                  <div>
                    <p className="font-bold">{acc.label}</p>
                    <p className="text-[10px] text-slate-500">
                      {acc.neighborhood} • {acc.highlight}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-500 font-black text-[10px] shrink-0">
                    1-Clic →
                  </span>
                </button>
              ))}
            </div>
          </div>
        </motion.div>
      </section>
    </div>
  );
}
