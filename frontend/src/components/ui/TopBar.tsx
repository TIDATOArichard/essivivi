"use client";

import React from "react";
import Link from "next/link";
import { LogOut, MapPin, Moon, Sun, Wifi, WifiOff } from "lucide-react";
import { useTheme } from "@/hooks/useTheme";
import { useAuth } from "@/hooks/useAuth";

interface TopBarProps {
  spaceLabel: string;
  socketConnected: boolean;
  extraRight?: React.ReactNode;
}

const ROLE_BADGES: Record<string, string> = {
  MANAGER:
    "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30",
  DRIVER:
    "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30",
  CLIENT:
    "bg-stone-200/80 text-stone-800 dark:bg-zinc-800 dark:text-zinc-200 border-stone-300 dark:border-zinc-700",
};

const ROLE_LABELS: Record<string, string> = {
  MANAGER: "Gestionnaire",
  DRIVER: "Livreur",
  CLIENT: "Client",
};

export default function TopBar({
  spaceLabel,
  socketConnected,
  extraRight,
}: TopBarProps) {
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();

  return (
    <header className="sticky top-0 z-40 border-b border-stone-200/90 dark:border-zinc-800 bg-white/95 dark:bg-[#171A1E]/95 backdrop-blur-xl shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-3 group">
            <div className="w-10 h-10 rounded-2xl bg-[#067A46] flex items-center justify-center shadow-md shadow-emerald-700/20 group-hover:scale-105 transition-transform relative overflow-hidden">
              <span className="font-black text-white text-base tracking-tighter">
                EV
              </span>
              <span className="absolute bottom-0 inset-x-0 h-1 bg-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-black tracking-tight text-lg text-slate-900 dark:text-white">
                  ESSI<span className="text-[#067A46] dark:text-emerald-400">VIVI</span>
                </span>
                <span className="hidden sm:inline-block text-[11px] px-2.5 py-0.5 rounded-full font-bold border border-emerald-600/25 bg-emerald-600/10 text-[#067A46] dark:text-emerald-300">
                  {spaceLabel}
                </span>
              </div>
              <p className="text-[11px] text-stone-500 dark:text-zinc-400 hidden sm:flex items-center gap-1">
                <MapPin className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                Grand Lomé &amp; Environs • Togo
              </p>
            </div>
          </Link>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {extraRight}

          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${
              socketConnected
                ? "bg-emerald-600/10 text-[#067A46] dark:text-emerald-300 border-emerald-600/25"
                : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
            }`}
            title={
              socketConnected
                ? "Connecté en direct au réseau ESSIVIVI Lomé"
                : "Synchronisation en cours..."
            }
          >
            {socketConnected ? (
              <Wifi className="w-3.5 h-3.5" />
            ) : (
              <WifiOff className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">
              {socketConnected ? "En direct • Lomé" : "Connexion..."}
            </span>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Basculer le thème clair/sombre"
            className="p-2 rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-900 hover:border-emerald-600 transition-colors"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-slate-700" />
            )}
          </button>

          {user ? (
            <div className="flex items-center gap-2">
              <div className="hidden lg:flex flex-col items-end">
                <span className="text-xs font-bold leading-tight text-slate-900 dark:text-zinc-100">
                  {user.full_name}
                </span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded border font-bold ${
                    ROLE_BADGES[user.role] || ""
                  }`}
                >
                  {ROLE_LABELS[user.role] || user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={logout}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-stone-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 border border-stone-200 dark:border-zinc-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:hover:bg-rose-950/50 dark:hover:text-rose-300 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Déconnexion</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
