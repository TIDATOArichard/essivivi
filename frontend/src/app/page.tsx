"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Film,
  Lock,
  Mail,
  MapPin,
  Pause,
  Phone,
  Play,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  User,
  UserPlus,
  Volume2,
  VolumeX,
} from "lucide-react";
import { routeForRole, useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/api";
import { GRAND_LOME_LANDMARKS } from "@/lib/togoGeo";
import type { DemoAccount, UserRole } from "@/lib/types";

interface BackgroundVideoClip {
  id: string;
  label: string;
  subtitle: string;
  videoSrc: string;
  posterSrc: string;
}

const BACKGROUND_VIDEOS: BackgroundVideoClip[] = [
  {
    id: "pils",
    label: "Pils BB Lomé",
    subtitle: "Brasserie BB Lomé • Togo",
    videoSrc: "/videos/pils-bblome.mp4",
    posterSrc: "/images/products/pils-togo.jpg",
  },
  {
    id: "casiers",
    label: "Casiers & Flotte Lomé",
    subtitle: "Embouteillage & Casiers Togo",
    videoSrc: "/videos/casiers-usine-bblome.mp4",
    posterSrc: "/images/hero-lome-delivery.jpg",
  },
  {
    id: "flag",
    label: "Flag Spéciale",
    subtitle: "Fraîcheur Glacée • Grand Lomé",
    videoSrc: "/videos/flag-togo.mp4",
    posterSrc: "/images/products/flag-speciale.jpg",
  },
  {
    id: "beaufort",
    label: "Beaufort Lager",
    subtitle: "Pur Malt • Gamme BB Lomé",
    videoSrc: "/videos/beaufort-lager.mp4",
    posterSrc: "/images/products/beaufort-lager.jpg",
  },
  {
    id: "youki",
    label: "Gamme Youki",
    subtitle: "Sodas & Boissons Gazeuses Togo",
    videoSrc: "/videos/youki-bblome.mp4",
    posterSrc: "/images/products/youki-cocktail.jpg",
  },
  {
    id: "djama",
    label: "Djama Pilsner",
    subtitle: "SNB Togo • Authentique 228",
    videoSrc: "/videos/djama-pilsner.mp4",
    posterSrc: "/images/products/djama-pilsner.jpg",
  },
];

interface RolePortalConfig {
  role: UserRole;
  label: string;
  shortDest: string;
  defaultVideoIndex: number;
  heroTitle: string;
  heroSubtitle: string;
  accentHex: string;
  highlights: string[];
}

const ROLE_PORTAL_CONFIG: Record<UserRole, RolePortalConfig> = {
  CLIENT: {
    role: "CLIENT",
    label: "Client",
    shortDest: "Boutique Client",
    defaultVideoIndex: 0,
    heroTitle: "Vos casiers & boissons glacées livrés partout à Lomé.",
    heroSubtitle:
      "Connectez-vous ou créez votre compte Client pour commander Flag Spéciale, Pils, Beaufort, Djama, Youki, Voltic ou Possotomé et suivre votre livreur en direct.",
    accentHex: "#14B8A6",
    highlights: [
      "14 boissons réelles du Togo à 4°C",
      "T-Money, Flooz ou Espèces à la livraison",
      "Suivi GPS du livreur rue par rue",
    ],
  },
  DRIVER: {
    role: "DRIVER",
    label: "Livreur",
    shortDest: "Espace Livreur",
    defaultVideoIndex: 1,
    heroTitle: "Recevez vos missions proches et pilotez vos livraisons GPS.",
    heroSubtitle:
      "Connectez-vous ou créez votre compte Livreur pour partager votre position dans le Grand Lomé, suivre votre stock embarqué et valider vos remises.",
    accentHex: "#F5A522",
    highlights: [
      "Navigation routière OSRM Grand Lomé",
      "Gestion en direct des casiers embarqués",
      "Confirmation par code client ou signature",
    ],
  },
  MANAGER: {
    role: "MANAGER",
    label: "Gestionnaire",
    shortDest: "Administration",
    defaultVideoIndex: 2,
    heroTitle: "Supervisez la flotte, les 3 dépôts et tout le Grand Lomé.",
    heroSubtitle:
      "Connectez-vous ou créez un compte Gestionnaire pour accéder directement au tableau de bord d'administration, aux stocks, aux alertes et à la carte satellite.",
    accentHex: "#F59E0B",
    highlights: [
      "Pilotage temps réel & chiffre d'affaires",
      "Algorithme spatial PostGIS & réapprovisionnement",
      "Carte live routière & satellite 13 communes",
    ],
  },
};

const FLOATING_BUBBLES = [
  { left: "8%", size: 10, duration: 11, delay: 0 },
  { left: "21%", size: 7, duration: 14, delay: 2.2 },
  { left: "36%", size: 13, duration: 12, delay: 1.1 },
  { left: "51%", size: 8, duration: 15, delay: 3.4 },
  { left: "68%", size: 11, duration: 13, delay: 0.7 },
  { left: "84%", size: 9, duration: 10, delay: 2.6 },
  { left: "93%", size: 14, duration: 16, delay: 1.5 },
];

export default function FullscreenVideoAuthPortal() {
  const { user, loading, loginWithCredentials, registerAccount } = useAuth();
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [authMode, setAuthMode] = useState<"LOGIN" | "REGISTER">("LOGIN");
  const [selectedRole, setSelectedRole] = useState<UserRole>("CLIENT");
  const [activeVideoIdx, setActiveVideoIdx] = useState<number>(0);
  const [videoMuted, setVideoMuted] = useState<boolean>(true);
  const [videoPaused, setVideoPaused] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showDemoDrawer, setShowDemoDrawer] = useState<boolean>(false);

  // Login credentials
  const [identifier, setIdentifier] = useState<string>("");
  const [password, setPassword] = useState<string>("");

  // Registration fields
  const [fullName, setFullName] = useState<string>("");
  const [regEmail, setRegEmail] = useState<string>("");
  const [regPhone, setRegPhone] = useState<string>("+228");
  const [regPassword, setRegPassword] = useState<string>("");
  const [businessName, setBusinessName] = useState<string>("");
  const [clientType, setClientType] = useState<string>("PARTICULIER");
  const [regLandmarkId, setRegLandmarkId] = useState<string>(
    GRAND_LOME_LANDMARKS[5].id
  );
  const [vehicleType, setVehicleType] = useState<string>("TRICYCLE");
  const [vehiclePlate, setVehiclePlate] = useState<string>("");

  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Authenticated users go directly to their workspace (/client, /driver, /manager)
  useEffect(() => {
    if (!loading && user) {
      router.replace(routeForRole(user.role));
    }
  }, [loading, user, router]);

  // Load quick-test demo accounts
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
            highlight: "Accès direct Boutique Client",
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

  // Synchronize play/pause state with background HTML5 video
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (videoPaused) {
      vid.pause();
    } else {
      vid.play().catch(() => {
        // Browser autoplay policy fallback (stays muted and plays)
      });
    }
  }, [videoPaused, activeVideoIdx]);

  const handleSelectRole = (role: UserRole) => {
    setSelectedRole(role);
    setErrorMsg(null);
    setActiveVideoIdx(ROLE_PORTAL_CONFIG[role].defaultVideoIndex);
    setVideoPaused(false);
  };

  const handleTogglePlayPause = () => {
    setVideoPaused((prev) => !prev);
  };

  const handleVideoEnded = () => {
    setActiveVideoIdx((prev) => (prev + 1) % BACKGROUND_VIDEOS.length);
  };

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
          : "Impossible de créer le compte. Vérifiez les informations saisies."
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
      <div className="min-h-screen w-full bg-[#09192C] flex flex-col items-center justify-center gap-4 p-4">
        <motion.img
          src="/images/logo-essivivi.png"
          alt="ESSIVIVI"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.35 }}
          className="w-52 h-auto object-contain drop-shadow-[0_14px_34px_rgba(0,0,0,0.75)]"
        />
        <div className="flex items-center gap-2 text-xs font-bold text-[#14B8A6]">
          <span className="w-2 h-2 rounded-full bg-[#F5A522] animate-ping" />
          <span>Ouverture directe de votre espace ESSIVIVI...</span>
        </div>
      </div>
    );
  }

  const activeRoleMeta = ROLE_PORTAL_CONFIG[selectedRole];
  const currentVideo = BACKGROUND_VIDEOS[activeVideoIdx];
  const passwordHasMinLen = regPassword.length >= 8;
  const passwordHasMix =
    /[A-Za-z]/.test(regPassword) && /\d/.test(regPassword);

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#071322] text-white flex flex-col justify-between selection:bg-[#14B8A6] selection:text-slate-950">
      {/* ===================================================================== */}
      {/* LAYER 1: FULL-SCREEN REAL TOGOLESE BEVERAGE VIDEO BACKGROUND          */}
      {/* ===================================================================== */}
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        <AnimatePresence mode="sync">
          <motion.video
            key={currentVideo.videoSrc}
            ref={videoRef}
            src={currentVideo.videoSrc}
            poster={currentVideo.posterSrc}
            autoPlay
            muted={videoMuted}
            playsInline
            onEnded={handleVideoEnded}
            initial={{ opacity: 0, scale: 1.06 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              opacity: { duration: 0.85, ease: "easeInOut" },
              scale: { duration: 9, ease: "easeOut" },
            }}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
        </AnimatePresence>

        {/* Balanced cinematic contrast scrims: keeps video clearly visible while guaranteeing crisp legibility */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#061220]/80 via-[#061220]/40 to-[#061220]/80" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#061220]/70 via-transparent to-[#061220]/85" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_25%_40%,rgba(20,184,166,0.14),transparent_50%),radial-gradient(circle_at_80%_75%,rgba(245,165,34,0.16),transparent_50%)]" />

        {/* Subtle chilled beverage bubbles floating up across the full screen */}
        {FLOATING_BUBBLES.map((b, idx) => (
          <motion.span
            key={idx}
            animate={{ y: [0, -240], opacity: [0, 0.5, 0] }}
            transition={{
              duration: b.duration,
              delay: b.delay,
              repeat: Infinity,
              ease: "easeOut",
            }}
            style={{ left: b.left, width: b.size, height: b.size }}
            className="absolute bottom-4 rounded-full bg-gradient-to-tr from-[#14B8A6]/60 to-[#F5A522]/70 blur-[0.4px]"
          />
        ))}
      </div>

      {/* ===================================================================== */}
      {/* LAYER 2: FLOATING FULL-WIDTH TOP BAR OVER VIDEO                       */}
      {/* ===================================================================== */}
      <header className="relative z-20 w-full max-w-7xl mx-auto px-4 sm:px-8 pt-4 sm:pt-6 flex items-center justify-between gap-3">
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-[#091A2E]/60 backdrop-blur-xl border border-white/15 shadow-lg"
        >
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#14B8A6] opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#14B8A6]" />
          </span>
          <span className="text-[11px] sm:text-xs font-extrabold tracking-wide text-white">
            ESSIVIVI LIVE • Grand Lomé &amp; Environs (Togo)
          </span>
          <span className="hidden md:inline-block text-[11px] text-amber-300 font-bold pl-2 border-l border-white/15">
            13 Communes • 3 Dépôts
          </span>
        </motion.div>

        {/* Background Video Ambient Controls (Play/Pause & Sound Toggle) */}
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.08 }}
          className="flex items-center gap-2"
        >
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#091A2E]/60 backdrop-blur-xl border border-white/15 text-[11px] font-bold text-slate-200">
            <Film className="w-3.5 h-3.5 text-[#F5A522]" />
            <span>{currentVideo.label}</span>
          </div>

          <button
            type="button"
            onClick={handleTogglePlayPause}
            title={
              videoPaused
                ? "Relancer la vidéo d'arrière-plan"
                : "Mettre en pause la vidéo d'arrière-plan"
            }
            className="p-2.5 rounded-full bg-[#091A2E]/65 hover:bg-[#0D233B]/90 backdrop-blur-xl border border-white/20 hover:border-[#14B8A6] text-white transition-all shadow-lg"
          >
            {videoPaused ? (
              <Play className="w-3.5 h-3.5 text-[#14B8A6] fill-current" />
            ) : (
              <Pause className="w-3.5 h-3.5 text-amber-300" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setVideoMuted((m) => !m)}
            title={
              videoMuted
                ? "Activer le son de la vidéo"
                : "Couper le son de la vidéo"
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#091A2E]/65 hover:bg-[#0D233B]/90 backdrop-blur-xl border border-white/20 hover:border-[#14B8A6] text-xs font-bold text-white transition-all shadow-lg"
          >
            {videoMuted ? (
              <>
                <VolumeX className="w-3.5 h-3.5 text-amber-300" />
                <span className="hidden sm:inline">Son Off</span>
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5 text-[#14B8A6]" />
                <span className="hidden sm:inline">Son Actif</span>
              </>
            )}
          </button>
        </motion.div>
      </header>

      {/* ===================================================================== */}
      {/* LAYER 3: FULL-SCREEN CENTER STAGE (BRAND HERO + GLASS AUTH PORTAL)    */}
      {/* ===================================================================== */}
      <main className="relative z-20 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8 flex flex-col lg:flex-row items-center justify-between gap-8 lg:gap-12">
        {/* LEFT FLOATING BRAND SHOWCASE — SITS TRANSPARENTLY OVER FULL-SCREEN VIDEO */}
        <div className="w-full lg:w-7/12 flex flex-col items-center lg:items-start text-center lg:text-left space-y-5">
          {/* Official ESSIVIVI Transparent Logo Floating Directly Over the Video */}
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.55, ease: "easeOut" }}
            className="relative"
          >
            <div className="pointer-events-none absolute -inset-4 rounded-full bg-gradient-to-tr from-[#14B8A6]/25 via-transparent to-[#F5A522]/25 blur-2xl" />
            <motion.img
              src="/images/logo-essivivi.png"
              alt="Logo officiel ESSIVIVI — La livraison de boissons à Lomé"
              whileHover={{ scale: 1.03 }}
              transition={{ type: "spring", stiffness: 260, damping: 18 }}
              className="relative w-52 sm:w-64 lg:w-80 h-auto object-contain select-none drop-shadow-[0_16px_38px_rgba(4,12,24,0.95)]"
            />
          </motion.div>

          {/* Dynamic Role-Reactive Headline Over the Fullscreen Video */}
          <div className="space-y-3 max-w-xl">
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.1 }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-[11px] sm:text-xs font-black uppercase tracking-wider text-amber-300 shadow"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F5A522]" />
              <span>La livraison de boissons à Lomé</span>
            </motion.div>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeRoleMeta.role}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.28, ease: "easeOut" }}
                className="space-y-2.5"
              >
                <h1 className="text-2xl sm:text-4xl lg:text-[2.65rem] font-black leading-[1.12] tracking-tight text-white drop-shadow-[0_6px_24px_rgba(0,0,0,0.75)]">
                  {activeRoleMeta.heroTitle}
                </h1>
                <p className="hidden sm:block text-sm sm:text-base text-slate-100/90 font-medium leading-relaxed drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)]">
                  {activeRoleMeta.heroSubtitle}
                </p>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Translucent Feature Chips Floating Over Video */}
          <AnimatePresence mode="wait">
            <motion.div
              key={`chips-${activeRoleMeta.role}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
              className="hidden sm:flex flex-wrap justify-center lg:justify-start gap-2.5 pt-1"
            >
              {activeRoleMeta.highlights.map((item) => (
                <div
                  key={item}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-[#091A2E]/55 backdrop-blur-xl border border-white/20 text-xs font-bold text-white shadow-lg"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" />
                  <span>{item}</span>
                </div>
              ))}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* RIGHT FLOATING LIQUID-GLASS LOGIN & REGISTRATION CARD */}
        <motion.div
          initial={{ opacity: 0, y: 22, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.5, ease: "easeOut" }}
          className="w-full max-w-[460px] lg:w-5/12 relative rounded-[2rem] bg-[#081729]/68 backdrop-blur-2xl border border-white/20 shadow-[0_30px_90px_rgba(0,0,0,0.72)] p-5 sm:p-7 space-y-4 overflow-hidden"
        >
          {/* Top luminous specular accent bar */}
          <div className="pointer-events-none absolute top-0 inset-x-8 h-[2px] bg-gradient-to-r from-transparent via-[#14B8A6] to-[#F5A522]" />

          {/* Card Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#14B8A6]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#F5A522]" />
                <span>Accès direct • Sans page intermédiaire</span>
              </div>
              <AnimatePresence mode="wait">
                <motion.h2
                  key={`${authMode}-${selectedRole}`}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 8 }}
                  transition={{ duration: 0.18 }}
                  className="text-xl sm:text-2xl font-black tracking-tight text-white"
                >
                  {authMode === "LOGIN"
                    ? selectedRole === "MANAGER"
                      ? "Connexion Administration"
                      : `Connexion ${activeRoleMeta.label}`
                    : `Nouveau compte ${activeRoleMeta.label}`}
                </motion.h2>
              </AnimatePresence>
            </div>
            <img
              src="/images/logo-essivivi-icon.png"
              alt="Icône ESSIVIVI"
              className="w-11 h-11 rounded-2xl object-cover border border-white/20 shadow-md shrink-0"
            />
          </div>

          {/* Animated Mode Switcher: Se connecter <-> Créer un compte */}
          <div className="relative grid grid-cols-2 p-1 rounded-2xl bg-black/35 border border-white/15">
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
                      ? "text-slate-950"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {active ? (
                    <motion.div
                      layoutId="fullscreenAuthModePill"
                      transition={{
                        type: "spring",
                        stiffness: 400,
                        damping: 30,
                      }}
                      className="absolute inset-0 rounded-xl bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] shadow-lg -z-10"
                    />
                  ) : null}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Animated 3-Role Selector Cards */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
              {authMode === "LOGIN"
                ? "Votre espace de destination :"
                : "Type de compte à ouvrir :"}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    role: "CLIENT" as UserRole,
                    title: "Client",
                    dest: "→ Boutique",
                    icon: <ShoppingBag className="w-4 h-4" />,
                  },
                  {
                    role: "DRIVER" as UserRole,
                    title: "Livreur",
                    dest: "→ Missions",
                    icon: <Truck className="w-4 h-4" />,
                  },
                  {
                    role: "MANAGER" as UserRole,
                    title: "Gestionnaire",
                    dest: "→ Admin",
                    icon: <Building2 className="w-4 h-4" />,
                  },
                ]
              ).map((item) => {
                const isSelected = selectedRole === item.role;
                return (
                  <motion.button
                    key={item.role}
                    type="button"
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => handleSelectRole(item.role)}
                    className={`relative p-2.5 rounded-2xl border text-center flex flex-col items-center gap-1 transition-all ${
                      isSelected
                        ? "border-[#F5A522] bg-white/15 text-white shadow-[0_0_24px_rgba(245,165,34,0.22)]"
                        : "border-white/15 bg-white/[0.04] text-slate-300 hover:bg-white/[0.09] hover:border-white/25"
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                        isSelected
                          ? "bg-[#F5A522] text-slate-950 shadow"
                          : "bg-white/10 text-slate-300"
                      }`}
                    >
                      {item.icon}
                    </div>
                    <span className="text-xs font-black leading-tight">
                      {item.title}
                    </span>
                    <span
                      className={`text-[10px] font-bold ${
                        isSelected ? "text-[#2DD4BF]" : "text-slate-400"
                      }`}
                    >
                      {item.dest}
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
                initial={{ opacity: 0, height: 0, y: -4 }}
                animate={{ opacity: 1, height: "auto", y: 0 }}
                exit={{ opacity: 0, height: 0, y: -4 }}
                className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/50 text-rose-100 text-xs font-bold"
              >
                {errorMsg}
              </motion.div>
            ) : null}
          </AnimatePresence>

          {/* Animated Form Body: LOGIN vs REGISTER */}
          <AnimatePresence mode="wait">
            {authMode === "LOGIN" ? (
              <motion.form
                key="glass-login-form"
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 16 }}
                transition={{ duration: 0.22, ease: "easeOut" }}
                onSubmit={handleLoginSubmit}
                className="space-y-3.5 text-xs"
              >
                <div className="space-y-1.5">
                  <label className="font-bold text-slate-200">
                    E-mail ou Numéro de téléphone (+228)
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-300/80 absolute left-3.5 top-3" />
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
                      className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/10 hover:bg-white/[0.13] focus:bg-white/[0.16] border border-white/20 focus:border-[#14B8A6] focus:ring-2 focus:ring-[#14B8A6]/30 outline-none text-white placeholder:text-slate-300/60 font-medium transition-all"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-slate-200">
                    Mot de passe
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-300/80 absolute left-3.5 top-3" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Votre mot de passe"
                      className="w-full pl-10 pr-10 py-3 rounded-xl bg-white/10 hover:bg-white/[0.13] focus:bg-white/[0.16] border border-white/20 focus:border-[#14B8A6] focus:ring-2 focus:ring-[#14B8A6]/30 outline-none text-white placeholder:text-slate-300/60 font-medium transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-2.5 p-1 text-slate-300 hover:text-white"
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
                  whileTap={{ scale: 0.985 }}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#F5A522] via-[#F7B733] to-[#F5A522] hover:brightness-105 text-slate-950 font-black text-sm shadow-[0_12px_30px_rgba(245,165,34,0.35)] flex items-center justify-center gap-2 transition-all"
                >
                  <span>
                    {submitting
                      ? "Connexion en cours..."
                      : selectedRole === "MANAGER"
                      ? "Ouvrir l'Administration"
                      : `Ouvrir l'espace ${activeRoleMeta.label}`}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </motion.button>

                <div className="text-center pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("REGISTER");
                      setErrorMsg(null);
                    }}
                    className="text-xs font-extrabold text-[#2DD4BF] hover:text-amber-300 transition-colors hover:underline"
                  >
                    Pas encore enregistré ? Créer un compte{" "}
                    {activeRoleMeta.label} →
                  </button>
                </div>
              </motion.form>
            ) : (
              <motion.form
                key={`glass-register-form-${selectedRole}`}
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.22, ease: "easeOut" }}
                onSubmit={handleRegisterSubmit}
                className="space-y-2.5 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="relative">
                    <User className="w-3.5 h-3.5 text-slate-300/80 absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      placeholder="Nom & Prénom"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/10 focus:bg-white/[0.16] border border-white/20 focus:border-[#14B8A6] outline-none text-white placeholder:text-slate-300/60"
                    />
                  </div>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-300/80 absolute left-3 top-3" />
                    <input
                      type="tel"
                      required
                      placeholder="Tél (+22890...)"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/10 focus:bg-white/[0.16] border border-white/20 focus:border-[#14B8A6] outline-none text-white placeholder:text-slate-300/60"
                    />
                  </div>
                </div>

                <div className="relative">
                  <Mail className="w-3.5 h-3.5 text-slate-300/80 absolute left-3 top-3" />
                  <input
                    type="email"
                    required
                    placeholder="Adresse e-mail"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/10 focus:bg-white/[0.16] border border-white/20 focus:border-[#14B8A6] outline-none text-white placeholder:text-slate-300/60"
                  />
                </div>

                <div className="space-y-1">
                  <div className="relative">
                    <Lock className="w-3.5 h-3.5 text-slate-300/80 absolute left-3 top-3" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      placeholder="Mot de passe (8+ caractères, lettres & chiffres)"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-white/10 focus:bg-white/[0.16] border border-white/20 focus:border-[#14B8A6] outline-none text-white placeholder:text-slate-300/60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-2.5 text-slate-300 hover:text-white"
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
                    <div className="flex items-center gap-3 text-[10px] font-bold px-1">
                      <span
                        className={
                          passwordHasMinLen
                            ? "text-[#2DD4BF]"
                            : "text-amber-300"
                        }
                      >
                        {passwordHasMinLen
                          ? "✓ 8+ caractères"
                          : "• 8+ caractères"}
                      </span>
                      <span
                        className={
                          passwordHasMix ? "text-[#2DD4BF]" : "text-amber-300"
                        }
                      >
                        {passwordHasMix
                          ? "✓ Lettres & chiffres"
                          : "• Lettres & chiffres requis"}
                      </span>
                    </div>
                  ) : null}
                </div>

                {selectedRole !== "MANAGER" ? (
                  <div className="space-y-1">
                    <label className="font-bold text-slate-200 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#14B8A6]" />
                      {selectedRole === "CLIENT"
                        ? "Quartier de livraison (Grand Lomé) :"
                        : "Zone de départ dans le Grand Lomé :"}
                    </label>
                    <select
                      value={regLandmarkId}
                      onChange={(e) => setRegLandmarkId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-white/10 border border-white/20 focus:border-[#14B8A6] outline-none text-white"
                    >
                      {GRAND_LOME_LANDMARKS.map((lm) => (
                        <option
                          key={lm.id}
                          value={lm.id}
                          className="bg-[#0D233B] text-white"
                        >
                          {lm.label} ({lm.commune})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                {selectedRole === "CLIENT" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={clientType}
                      onChange={(e) => setClientType(e.target.value)}
                      className="px-3 py-2.5 rounded-xl bg-white/10 border border-white/20 outline-none text-white"
                    >
                      <option
                        value="PARTICULIER"
                        className="bg-[#0D233B] text-white"
                      >
                        Particulier / Domicile
                      </option>
                      <option
                        value="MAQUIS"
                        className="bg-[#0D233B] text-white"
                      >
                        Maquis
                      </option>
                      <option value="BAR" className="bg-[#0D233B] text-white">
                        Bar / Terrasse
                      </option>
                      <option
                        value="RESTAURANT"
                        className="bg-[#0D233B] text-white"
                      >
                        Restaurant / Hôtel
                      </option>
                      <option
                        value="BOUTIQUE"
                        className="bg-[#0D233B] text-white"
                      >
                        Boutique / Dépôt
                      </option>
                    </select>
                    <input
                      type="text"
                      placeholder="Établissement (optionnel)"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className="px-3 py-2.5 rounded-xl bg-white/10 border border-white/20 outline-none text-white placeholder:text-slate-300/60"
                    />
                  </div>
                ) : null}

                {selectedRole === "DRIVER" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={vehicleType}
                      onChange={(e) => setVehicleType(e.target.value)}
                      className="px-3 py-2.5 rounded-xl bg-white/10 border border-white/20 outline-none text-white"
                    >
                      <option
                        value="TRICYCLE"
                        className="bg-[#0D233B] text-white"
                      >
                        Tricycle Casiers
                      </option>
                      <option value="VAN" className="bg-[#0D233B] text-white">
                        Fourgonnette
                      </option>
                      <option value="MOTO" className="bg-[#0D233B] text-white">
                        Moto Cargo
                      </option>
                    </select>
                    <input
                      type="text"
                      placeholder="Plaque (ex: TG-7042-EV)"
                      value={vehiclePlate}
                      onChange={(e) => setVehiclePlate(e.target.value)}
                      className="px-3 py-2.5 rounded-xl bg-white/10 border border-white/20 outline-none text-white placeholder:text-slate-300/60"
                    />
                  </div>
                ) : null}

                <motion.button
                  type="submit"
                  disabled={submitting}
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.985 }}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#14B8A6] via-[#2DD4BF] to-[#14B8A6] hover:brightness-105 text-slate-950 font-black text-sm shadow-[0_12px_30px_rgba(20,184,166,0.35)] flex items-center justify-center gap-2 transition-all"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>
                    {submitting
                      ? "Création & redirection..."
                      : selectedRole === "MANAGER"
                      ? "Créer & ouvrir l'Administration"
                      : `Créer & ouvrir l'espace ${activeRoleMeta.label}`}
                  </span>
                </motion.button>

                <div className="text-center pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("LOGIN");
                      setErrorMsg(null);
                    }}
                    className="text-xs font-bold text-slate-200 hover:text-amber-300 hover:underline"
                  >
                    Déjà inscrit ? Se connecter
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {/* Collapsible Glass Quick-Test Accounts Drawer */}
          <div className="pt-2.5 border-t border-white/15">
            <button
              type="button"
              onClick={() => setShowDemoDrawer((v) => !v)}
              className="w-full flex items-center justify-between text-[11px] font-bold text-slate-300 hover:text-white transition-colors"
            >
              <span>Comptes démo préconfigurés (accès rapide 1-clic)</span>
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
                  <div className="pt-2 space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {demoAccounts.map((acc) => (
                      <button
                        key={acc.email}
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleQuickDemoAccess(acc)}
                        className="w-full p-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-white/15 hover:border-[#14B8A6] text-left flex items-center justify-between gap-2 transition-all text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">
                            {acc.label}
                          </p>
                          <p className="text-[10px] text-slate-300 truncate">
                            {acc.email} • {acc.neighborhood}
                          </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-[#F5A522] text-slate-950 font-black text-[10px] shrink-0">
                          Ouvrir →
                        </span>
                      </button>
                    ))}
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </motion.div>
      </main>

      {/* ===================================================================== */}
      {/* LAYER 4: FULL-SCREEN BOTTOM REAL-VIDEO SCENE SELECTOR BAR             */}
      {/* ===================================================================== */}
      <footer className="relative z-20 w-full max-w-7xl mx-auto px-4 sm:px-8 pb-4 sm:pb-6 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:pb-0">
          {BACKGROUND_VIDEOS.map((clip, idx) => {
            const isCurrent = activeVideoIdx === idx;
            return (
              <button
                key={clip.id}
                type="button"
                onClick={() => {
                  setActiveVideoIdx(idx);
                  setVideoPaused(false);
                }}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap backdrop-blur-xl border transition-all flex items-center gap-1.5 ${
                  isCurrent
                    ? "bg-[#F5A522] text-slate-950 border-[#F5A522] shadow-[0_4px_18px_rgba(245,165,34,0.4)]"
                    : "bg-[#091A2E]/55 text-slate-200 border-white/15 hover:bg-[#091A2E]/80 hover:border-white/30"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isCurrent ? "bg-slate-950 animate-pulse" : "bg-[#14B8A6]"
                  }`}
                />
                <span>{clip.label}</span>
              </button>
            );
          })}
        </div>

        <div className="text-[11px] font-semibold text-slate-300/90 hidden xl:block drop-shadow">
          T-Money • Flooz • Espèces • Livraison express Lomé &amp; environs
        </div>
      </footer>
    </div>
  );
}
