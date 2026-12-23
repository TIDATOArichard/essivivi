"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MapPin,
  Moon,
  Phone,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Truck,
  User,
  UserPlus,
} from "lucide-react";
import { routeForRole, useAuth } from "@/hooks/useAuth";
import { useTheme } from "@/hooks/useTheme";
import { apiRequest } from "@/lib/api";
import { GRAND_LOME_LANDMARKS } from "@/lib/togoGeo";
import type { DemoAccount, UserRole } from "@/lib/types";

interface RoleShowcaseMeta {
  role: UserRole;
  label: string;
  spaceTitle: string;
  tagline: string;
  destinationLabel: string;
  videoSrc: string;
  posterSrc: string;
  accentHex: string;
  bullets: string[];
}

const ROLE_SHOWCASE: Record<UserRole, RoleShowcaseMeta> = {
  CLIENT: {
    role: "CLIENT",
    label: "Client",
    spaceTitle: "Espace Client — Commande & Suivi Live",
    tagline:
      "Commandez vos casiers et packs glacés (Flag Spéciale, Pils BB Lomé, Beaufort, Djama, Youki, Voltic, Possotomé) livrés en 20–35 min dans tout le Grand Lomé.",
    destinationLabel: "Accès direct à la boutique Client",
    videoSrc: "/videos/pils-bblome.mp4",
    posterSrc: "/images/products/pils-togo.jpg",
    accentHex: "#14B8A6",
    bullets: [
      "Catalogue réel des boissons du Togo à 4°C",
      "Paiement T-Money, Flooz ou Espèces à la livraison",
      "Suivi GPS du livreur rue par rue en temps réel",
    ],
  },
  DRIVER: {
    role: "DRIVER",
    label: "Livreur",
    spaceTitle: "Espace Livreur — Missions GPS & Stock Véhicule",
    tagline:
      "Recevez vos missions proches dans Lomé et ses environs, suivez l'itinéraire routier exact, gérez votre stock embarqué et validez vos remises.",
    destinationLabel: "Accès direct au terminal Livreur",
    videoSrc: "/videos/casiers-usine-bblome.mp4",
    posterSrc: "/images/hero-lome-delivery.jpg",
    accentHex: "#F5A522",
    bullets: [
      "Partage GPS continu & navigation routière Grand Lomé",
      "Suivi en direct du stock de casiers dans le véhicule",
      "Validation par code client à 4 chiffres ou signature tactile",
    ],
  },
  MANAGER: {
    role: "MANAGER",
    label: "Gestionnaire",
    spaceTitle: "Administration — Pilotage Global Grand Lomé",
    tagline:
      "Supervisez l'ensemble des commandes, les stocks des 3 dépôts (Tokoin, Agoè, Baguida), la flotte sur carte routière & satellite et les performances clients.",
    destinationLabel: "Accès direct à l'Administration",
    videoSrc: "/videos/flag-togo.mp4",
    posterSrc: "/images/products/flag-speciale.jpg",
    accentHex: "#F59E0B",
    bullets: [
      "Tableau de bord temps réel, chiffre d'affaires & alertes",
      "Attribution automatique PostGIS ou assignation manuelle",
      "Carte live OpenStreetMap & Vue Satellite du Grand Lomé",
    ],
  },
};

export default function DedicatedAnimatedAuthPortal() {
  const { user, loading, loginWithCredentials, registerAccount } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const router = useRouter();

  const [authMode, setAuthMode] = useState<"LOGIN" | "REGISTER">("LOGIN");
  const [selectedRole, setSelectedRole] = useState<UserRole>("CLIENT");
  const [showPassword, setShowPassword] = useState(false);
  const [showDemoDrawer, setShowDemoDrawer] = useState(false);

  // Login form state (clean and empty by default)
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  // Registration form state
  const [fullName, setFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPhone, setRegPhone] = useState("+228");
  const [regPassword, setRegPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [clientType, setClientType] = useState("PARTICULIER");
  const [regLandmarkId, setRegLandmarkId] = useState<string>(
    GRAND_LOME_LANDMARKS[5].id
  );
  const [vehicleType, setVehicleType] = useState("TRICYCLE");
  const [vehiclePlate, setVehiclePlate] = useState("");

  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Immediate redirect if already authenticated: no home page, straight to role workspace!
  useEffect(() => {
    if (!loading && user) {
      router.replace(routeForRole(user.role));
    }
  }, [loading, user, router]);

  useEffect(() => {
    apiRequest<DemoAccount[]>("/auth/demo-accounts")
      .then(setDemoAccounts)
      .catch(() => {
        setDemoAccounts([
          {
            label: "Maquis Le Palmier — Client",
            role: "CLIENT",
            email: "maquis.palmier@client.tg",
            phone: "+22891220001",
            password_hint: "Essivivi2026!",
            neighborhood: "Tokoin Habitat",
            highlight: "Accès direct Espace Client",
          },
          {
            label: "Koffi Mensah — Livreur",
            role: "DRIVER",
            email: "koffi.mensah@essivivi.tg",
            phone: "+22890110001",
            password_hint: "Essivivi2026!",
            neighborhood: "Tokoin",
            highlight: "Accès direct Espace Livreur",
          },
          {
            label: "Ama Kpegba — Gestionnaire",
            role: "MANAGER",
            email: "admin@essivivi.tg",
            phone: "+22890000100",
            password_hint: "Essivivi2026!",
            neighborhood: "Administration Grand Lomé",
            highlight: "Accès direct Administration",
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
      router.replace(routeForRole(loggedUser.role));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Identifiants incorrects."
      );
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    const chosenPlace =
      GRAND_LOME_LANDMARKS.find((l) => l.id === regLandmarkId) ||
      GRAND_LOME_LANDMARKS[5];

    try {
      const created = await registerAccount({
        full_name: fullName.trim(),
        email: regEmail.trim(),
        phone: regPhone.trim(),
        password: regPassword,
        role: selectedRole,
        business_name:
          selectedRole === "CLIENT" && businessName.trim()
            ? businessName.trim()
            : null,
        client_type: selectedRole === "CLIENT" ? clientType : "PARTICULIER",
        default_address: `${chosenPlace.label}, ${chosenPlace.commune}, Grand Lomé, Togo`,
        vehicle_type: selectedRole === "DRIVER" ? vehicleType : "TRICYCLE",
        vehicle_plate:
          selectedRole === "DRIVER" && vehiclePlate.trim()
            ? vehiclePlate.trim()
            : null,
        lat: chosenPlace.lat,
        lng: chosenPlace.lng,
      });
      router.replace(routeForRole(created.role));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Impossible de créer le compte. Vérifiez les champs saisis."
      );
      setSubmitting(false);
    }
  };

  const handleQuickDemoAccess = async (acc: DemoAccount) => {
    setErrorMsg(null);
    setSelectedRole(acc.role);
    setSubmitting(true);
    try {
      const loggedUser = await loginWithCredentials(
        acc.email,
        acc.password_hint
      );
      router.replace(routeForRole(loggedUser.role));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Échec de connexion.");
      setSubmitting(false);
    }
  };

  if (loading || user) {
    return (
      <div className="min-h-screen bg-[#0D233B] flex flex-col items-center justify-center gap-4 p-4">
        <motion.img
          src="/images/logo-essivivi-badge.png"
          alt="ESSIVIVI"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.4 }}
          className="w-44 h-auto rounded-2xl shadow-2xl"
        />
        <div className="flex items-center gap-2 text-xs font-bold text-teal-300">
          <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
          <span>Redirection vers votre espace ESSIVIVI...</span>
        </div>
      </div>
    );
  }

  const activeShowcase = ROLE_SHOWCASE[selectedRole];
  const passwordHasMinLen = regPassword.length >= 8;
  const passwordHasMix =
    /[A-Za-z]/.test(regPassword) && /\d/.test(regPassword);

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F4F6F9] dark:bg-[#0B1522] relative overflow-hidden">
      {/* LEFT PANEL: OFFICIAL ESSIVIVI LOGO + ANIMATED ROLE & REAL VIDEO SHOWCASE */}
      <div className="lg:col-span-6 relative bg-[#0D233B] text-white flex flex-col justify-between p-6 sm:p-10 lg:p-12 overflow-hidden">
        {/* Animated ambient glows matching the uploaded logo's Aqua-Teal & Golden-Amber */}
        <motion.div
          animate={{
            x: [0, 28, -12, 0],
            y: [0, -22, 16, 0],
            scale: [1, 1.08, 0.96, 1],
          }}
          transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }}
          className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-[#14B8A6]/20 blur-3xl"
        />
        <motion.div
          animate={{
            x: [0, -24, 18, 0],
            y: [0, 26, -16, 0],
            scale: [1, 0.94, 1.1, 1],
          }}
          transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
          className="pointer-events-none absolute -bottom-28 -right-20 w-[26rem] h-[26rem] rounded-full bg-[#F5A522]/20 blur-3xl"
        />

        {/* Animated decorative bubbles & grid echoing the ESSIVIVI chilled beverage identity */}
        <div className="pointer-events-none absolute inset-0 opacity-[0.07] bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:24px_24px]" />
        {[
          { left: "12%", size: 10, duration: 9, delay: 0 },
          { left: "28%", size: 6, duration: 11, delay: 2 },
          { left: "52%", size: 12, duration: 13, delay: 1 },
          { left: "74%", size: 8, duration: 10, delay: 3 },
          { left: "88%", size: 14, duration: 12, delay: 1.5 },
        ].map((b, idx) => (
          <motion.span
            key={idx}
            animate={{ y: [0, -140], opacity: [0, 0.45, 0] }}
            transition={{
              duration: b.duration,
              delay: b.delay,
              repeat: Infinity,
              ease: "easeOut",
            }}
            style={{ left: b.left, width: b.size, height: b.size }}
            className="pointer-events-none absolute bottom-6 rounded-full bg-gradient-to-tr from-[#14B8A6]/60 to-[#F5A522]/60 blur-[0.5px]"
          />
        ))}

        {/* Top Official Logo Block */}
        <div className="relative z-10 flex flex-col items-center lg:items-start text-center lg:text-left space-y-4">
          <motion.div
            initial={{ opacity: 0, y: -14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: "easeOut" }}
            className="inline-flex flex-col items-center lg:items-start"
          >
            <motion.img
              src="/images/logo-essivivi-badge.png"
              alt="Logo officiel ESSIVIVI — La livraison de boissons à Lomé"
              whileHover={{ scale: 1.02 }}
              transition={{ type: "spring", stiffness: 260, damping: 20 }}
              className="w-52 sm:w-64 lg:w-72 h-auto object-contain select-none drop-shadow-[0_12px_28px_rgba(0,0,0,0.35)]"
            />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.1 }}
            className="space-y-1.5 max-w-md"
          >
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold text-amber-300">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>La livraison de boissons à Lomé &amp; Grand Lomé (Togo)</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed hidden sm:block">
              Connectez-vous ou créez votre compte pour accéder directement à
              votre espace dédié en temps réel.
            </p>
          </motion.div>
        </div>

        {/* Dynamic Role Preview Card with Real Togolese Beverage Video Loop (Desktop & Tablet) */}
        <div className="relative z-10 my-6 hidden sm:block">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeShowcase.role}
              initial={{ opacity: 0, y: 18, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -14, scale: 0.98 }}
              transition={{ duration: 0.32, ease: "easeOut" }}
              className="rounded-3xl overflow-hidden bg-white/[0.06] border border-white/15 backdrop-blur-md shadow-2xl"
            >
              <div className="relative h-44 lg:h-48 bg-black overflow-hidden">
                <video
                  key={activeShowcase.videoSrc}
                  src={activeShowcase.videoSrc}
                  poster={activeShowcase.posterSrc}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="w-full h-full object-cover opacity-90"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0D233B] via-[#0D233B]/30 to-transparent" />
                <div className="absolute top-3 left-3">
                  <span
                    className="px-3 py-1 rounded-full text-[11px] font-black text-slate-950 shadow"
                    style={{ backgroundColor: activeShowcase.accentHex }}
                  >
                    {activeShowcase.destinationLabel}
                  </span>
                </div>
                <div className="absolute bottom-3 left-4 right-4">
                  <h2 className="text-base lg:text-lg font-black text-white">
                    {activeShowcase.spaceTitle}
                  </h2>
                </div>
              </div>

              <div className="p-5 space-y-3">
                <p className="text-xs text-slate-200 leading-relaxed">
                  {activeShowcase.tagline}
                </p>
                <div className="space-y-1.5">
                  {activeShowcase.bullets.map((b) => (
                    <div
                      key={b}
                      className="flex items-center gap-2 text-xs font-semibold text-teal-200"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" />
                      <span>{b}</span>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Bottom Coverage Footer */}
        <div className="relative z-10 hidden lg:flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-white/10">
          <span>13 Communes du Grand Lomé • Golfe &amp; Agoè-Nyivé</span>
          <span>T-Money • Flooz • Espèces</span>
        </div>
      </div>

      {/* RIGHT PANEL: DYNAMIC ANIMATED LOGIN & ROLE-BASED REGISTRATION FORM */}
      <div className="lg:col-span-6 flex flex-col justify-center items-center p-4 sm:p-8 lg:p-12 relative">
        {/* Top-Right Theme Toggle */}
        <div className="w-full max-w-md flex items-center justify-between mb-4">
          <span className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#067A46] dark:text-[#14B8A6]" />
            Portail sécurisé ESSIVIVI Togo
          </span>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Basculer le thème clair ou sombre"
            className="p-2.5 rounded-xl bg-white dark:bg-[#162231] border border-slate-200 dark:border-slate-800 hover:border-[#14B8A6] transition-colors shadow-sm"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-slate-700" />
            )}
          </button>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: "easeOut" }}
          className="w-full max-w-md rounded-3xl bg-white dark:bg-[#131F2E] border border-slate-200/90 dark:border-slate-800 shadow-[0_20px_60px_-15px_rgba(13,35,59,0.18)] p-6 sm:p-8 space-y-5"
        >
          {/* Animated Header Title */}
          <div className="space-y-1">
            <AnimatePresence mode="wait">
              <motion.h1
                key={authMode}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                transition={{ duration: 0.2 }}
                className="text-2xl font-black tracking-tight text-slate-900 dark:text-white"
              >
                {authMode === "LOGIN"
                  ? "Connexion à votre espace"
                  : `Créer un compte ${activeShowcase.label}`}
              </motion.h1>
            </AnimatePresence>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {authMode === "LOGIN"
                ? "Entrez vos identifiants pour accéder directement à votre page dédiée."
                : `Inscrivez-vous pour accéder immédiatement à l'espace ${activeShowcase.label}.`}
            </p>
          </div>

          {/* Sliding Animated Mode Switcher: Connexion <-> Créer un compte */}
          <div className="relative grid grid-cols-2 p-1.5 rounded-2xl bg-slate-100 dark:bg-[#0B1522] border border-slate-200/80 dark:border-slate-800">
            {(
              [
                ["LOGIN", "Se connecter"],
                ["REGISTER", "Créer un compte"],
              ] as const
            ).map(([mode, label]) => {
              const active = authMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setAuthMode(mode);
                    setErrorMsg(null);
                  }}
                  className={`relative z-10 py-2.5 rounded-xl text-xs font-black transition-colors ${
                    active
                      ? "text-white dark:text-slate-950"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  {active ? (
                    <motion.div
                      layoutId="activeAuthModePill"
                      transition={{
                        type: "spring",
                        stiffness: 380,
                        damping: 30,
                      }}
                      className="absolute inset-0 rounded-xl bg-[#0D233B] dark:bg-[#14B8A6] shadow-md -z-10"
                    />
                  ) : null}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Animated Role Selector Cards: Client | Livreur | Gestionnaire */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {authMode === "LOGIN"
                ? "Choisissez votre espace :"
                : "Type de compte à créer :"}
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  {
                    role: "CLIENT" as UserRole,
                    title: "Client",
                    sub: "Commander",
                    icon: <ShoppingBag className="w-4 h-4" />,
                  },
                  {
                    role: "DRIVER" as UserRole,
                    title: "Livreur",
                    sub: "Livrer",
                    icon: <Truck className="w-4 h-4" />,
                  },
                  {
                    role: "MANAGER" as UserRole,
                    title: "Gestionnaire",
                    sub: "Administration",
                    icon: <Building2 className="w-4 h-4" />,
                  },
                ]
              ).map((item) => {
                const isSelected = selectedRole === item.role;
                return (
                  <motion.button
                    key={item.role}
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      setSelectedRole(item.role);
                      setErrorMsg(null);
                    }}
                    className={`relative p-3 rounded-2xl border text-center flex flex-col items-center gap-1 transition-all ${
                      isSelected
                        ? "border-[#14B8A6] bg-[#14B8A6]/10 text-[#0D233B] dark:text-white shadow-sm"
                        : "border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1824] text-slate-500 dark:text-slate-400 hover:border-slate-300"
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                        isSelected
                          ? "bg-[#0D233B] text-[#F5A522] dark:bg-[#14B8A6] dark:text-slate-950"
                          : "bg-slate-200/70 dark:bg-slate-800 text-slate-500"
                      }`}
                    >
                      {item.icon}
                    </div>
                    <span className="text-xs font-black leading-tight">
                      {item.title}
                    </span>
                    <span className="text-[10px] font-medium opacity-75">
                      {item.sub}
                    </span>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Animated Error Alert */}
          <AnimatePresence>
            {errorMsg ? (
              <motion.div
                initial={{ opacity: 0, height: 0, y: -6 }}
                animate={{ opacity: 1, height: "auto", y: 0 }}
                exit={{ opacity: 0, height: 0, y: -6 }}
                className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold"
              >
                {errorMsg}
              </motion.div>
            ) : null}
          </AnimatePresence>

          {/* Animated Form Body: LOGIN vs REGISTER */}
          <AnimatePresence mode="wait">
            {authMode === "LOGIN" ? (
              <motion.form
                key="login-form"
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 16 }}
                transition={{ duration: 0.24, ease: "easeOut" }}
                onSubmit={handleLoginSubmit}
                className="space-y-4 text-xs"
              >
                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 dark:text-slate-200">
                    Adresse e-mail ou Téléphone (+228)
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={
                        selectedRole === "MANAGER"
                          ? "ex: admin@essivivi.tg ou +22890000100"
                          : selectedRole === "DRIVER"
                          ? "ex: koffi.mensah@essivivi.tg ou 90110001"
                          : "ex: client@domaine.tg ou +22891220001"
                      }
                      className="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-50 dark:bg-[#0B1522] border border-slate-300 dark:border-slate-700 focus:border-[#14B8A6] focus:ring-2 focus:ring-[#14B8A6]/20 outline-none font-medium transition-all"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 dark:text-slate-200">
                    Mot de passe
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Votre mot de passe"
                      className="w-full pl-10 pr-10 py-3 rounded-xl bg-slate-50 dark:bg-[#0B1522] border border-slate-300 dark:border-slate-700 focus:border-[#14B8A6] focus:ring-2 focus:ring-[#14B8A6]/20 outline-none font-medium transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-2.5 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      tabIndex={-1}
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <motion.button
                  type="submit"
                  disabled={submitting}
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  className="w-full py-3.5 rounded-xl bg-[#0D233B] hover:bg-[#133152] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-slate-950 font-black text-sm shadow-lg shadow-[#0D233B]/20 flex items-center justify-center gap-2 transition-colors"
                >
                  <span>
                    {submitting
                      ? "Vérification en cours..."
                      : selectedRole === "MANAGER"
                      ? "Accéder à l'Administration"
                      : `Accéder à l'espace ${activeShowcase.label}`}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </motion.button>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("REGISTER");
                      setErrorMsg(null);
                    }}
                    className="text-xs font-bold text-[#067A46] dark:text-[#14B8A6] hover:underline"
                  >
                    Pas encore enregistré ? Créer un compte{" "}
                    {activeShowcase.label} →
                  </button>
                </div>
              </motion.form>
            ) : (
              <motion.form
                key={`register-form-${selectedRole}`}
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.24, ease: "easeOut" }}
                onSubmit={handleRegisterSubmit}
                className="space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="relative">
                    <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      placeholder="Nom & Prénom"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1522] border border-slate-300 dark:border-slate-700 focus:border-[#14B8A6] outline-none"
                    />
                  </div>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="tel"
                      required
                      placeholder="Tél (+22890...)"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1522] border border-slate-300 dark:border-slate-700 focus:border-[#14B8A6] outline-none"
                    />
                  </div>
                </div>

                <div className="relative">
                  <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="email"
                    required
                    placeholder="Adresse e-mail professionnelle ou personnelle"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1522] border border-slate-300 dark:border-slate-700 focus:border-[#14B8A6] outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <div className="relative">
                    <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      placeholder="Mot de passe (8+ caractères, lettres & chiffres)"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1522] border border-slate-300 dark:border-slate-700 focus:border-[#14B8A6] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                      tabIndex={-1}
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {regPassword.length > 0 ? (
                    <div className="flex items-center gap-2 text-[10px] font-semibold px-1">
                      <span
                        className={
                          passwordHasMinLen
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-amber-600"
                        }
                      >
                        {passwordHasMinLen ? "✓ 8+ caractères" : "• 8+ caractères"}
                      </span>
                      <span
                        className={
                          passwordHasMix
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-amber-600"
                        }
                      >
                        {passwordHasMix
                          ? "✓ Lettres & chiffres"
                          : "• Lettres & chiffres requis"}
                      </span>
                    </div>
                  ) : null}
                </div>

                {/* Role-specific registration fields */}
                {selectedRole !== "MANAGER" ? (
                  <div className="space-y-1">
                    <label className="font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#14B8A6]" />
                      {selectedRole === "CLIENT"
                        ? "Votre quartier de livraison (Grand Lomé & environs) :"
                        : "Votre zone de départ dans le Grand Lomé :"}
                    </label>
                    <select
                      value={regLandmarkId}
                      onChange={(e) => setRegLandmarkId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1522] border border-slate-300 dark:border-slate-700 focus:border-[#14B8A6] outline-none"
                    >
                      {GRAND_LOME_LANDMARKS.map((lm) => (
                        <option key={lm.id} value={lm.id}>
                          {lm.label} ({lm.commune})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                {selectedRole === "CLIENT" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={clientType}
                      onChange={(e) => setClientType(e.target.value)}
                      className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1522] border border-slate-300 dark:border-slate-700 outline-none"
                    >
                      <option value="PARTICULIER">Particulier / Domicile</option>
                      <option value="MAQUIS">Maquis</option>
                      <option value="BAR">Bar / Terrasse</option>
                      <option value="RESTAURANT">Restaurant / Hôtel</option>
                      <option value="BOUTIQUE">Boutique / Dépôt</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Nom établissement (optionnel)"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1522] border border-slate-300 dark:border-slate-700 outline-none"
                    />
                  </div>
                ) : null}

                {selectedRole === "DRIVER" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={vehicleType}
                      onChange={(e) => setVehicleType(e.target.value)}
                      className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1522] border border-slate-300 dark:border-slate-700 outline-none"
                    >
                      <option value="TRICYCLE">Tricycle Casiers</option>
                      <option value="VAN">Fourgonnette</option>
                      <option value="MOTO">Moto Cargo</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Plaque (ex: TG-7042-EV)"
                      value={vehiclePlate}
                      onChange={(e) => setVehiclePlate(e.target.value)}
                      className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1522] border border-slate-300 dark:border-slate-700 outline-none"
                    />
                  </div>
                ) : null}

                <motion.button
                  type="submit"
                  disabled={submitting}
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  className="w-full py-3.5 rounded-xl bg-[#F5A522] hover:bg-[#E09112] text-slate-950 font-black text-sm shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition-colors"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>
                    {submitting
                      ? "Création & ouverture de votre espace..."
                      : selectedRole === "MANAGER"
                      ? "Créer le compte & ouvrir l'Administration"
                      : `Créer mon compte & ouvrir l'espace ${activeShowcase.label}`}
                  </span>
                </motion.button>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("LOGIN");
                      setErrorMsg(null);
                    }}
                    className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:underline"
                  >
                    Déjà inscrit ? Se connecter
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {/* Discreet Collapsible Quick-Test Accounts Drawer */}
          <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowDemoDrawer((v) => !v)}
              className="w-full flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
            >
              <span>Comptes préconfigurés Grand Lomé (accès test rapide)</span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${
                  showDemoDrawer ? "rotate-180" : ""
                }`}
              />
            </button>

            <AnimatePresence>
              {showDemoDrawer ? (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="pt-2.5 space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {demoAccounts.map((acc) => (
                      <button
                        key={acc.email}
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleQuickDemoAccess(acc)}
                        className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1522] hover:border-[#14B8A6] border border-slate-200 dark:border-slate-800 text-left flex items-center justify-between gap-2 transition-colors text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 dark:text-white truncate">
                            {acc.label}
                          </p>
                          <p className="text-[10px] text-slate-500 truncate">
                            {acc.email} • {acc.neighborhood}
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded-lg bg-[#14B8A6]/15 text-[#0D233B] dark:text-[#14B8A6] font-black text-[10px] shrink-0">
                          Entrer →
                        </span>
                      </button>
                    ))}
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
