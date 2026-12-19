"use client";

import React from "react";
import Link from "next/link";
import { Droplets, LogOut, Moon, Sun, Wifi, WifiOff } from "lucide-react";
import { useTheme } from "@/hooks/useTheme";
import { useAuth } from "@/hooks/useAuth";

interface TopBarProps {
  spaceLabel: string;
  socketConnected: boolean;
  extraRight?: React.ReactNode;
}

const ROLE_BADGES: Record<string, string> = {
  MANAGER: "bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/30",
  DRIVER: "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30",
  CLIENT: "bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/30",
};

export default function TopBar({
  spaceLabel,
  socketConnected,
  extraRight,
}: TopBarProps) {
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-cyan-950/70 bg-white/85 dark:bg-[#061524]/85 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/25 group-hover:scale-105 transition-transform">
              <Droplets className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-black tracking-tight text-lg bg-gradient-to-r from-cyan-500 via-sky-400 to-amber-400 bg-clip-text text-transparent">
                  ESSIVIVI
                </span>
                <span className="hidden sm:inline-block text-xs px-2 py-0.5 rounded-full font-semibold border border-cyan-500/30 bg-cyan-500/10 text-cyan-600 dark:text-cyan-300">
                  {spaceLabel}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block">
                La livraison de boissons à Lomé
              </p>
            </div>
          </Link>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {extraRight}

          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
              socketConnected
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/30"
                : "bg-amber-500/10 text-amber-600 dark:text-amber-300 border-amber-500/30"
            }`}
            title={
              socketConnected
                ? "Synchronisation Temps Réel WebSocket active"
                : "Reconnexion Temps Réel..."
            }
          >
            {socketConnected ? (
              <Wifi className="w-3.5 h-3.5" />
            ) : (
              <WifiOff className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">
              {socketConnected ? "Live Lomé" : "Sync..."}
            </span>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Basculer le thème clair/sombre"
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/80 hover:border-cyan-400 transition-colors"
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
                <span className="text-xs font-semibold leading-tight">
                  {user.full_name}
                </span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded border font-bold ${
                    ROLE_BADGES[user.role] || ""
                  }`}
                >
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={logout}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-300 border border-rose-500/25 hover:bg-rose-500/20 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Quitter</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
