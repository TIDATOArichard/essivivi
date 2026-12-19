"use client";

import React from "react";
import Link from "next/link";
import { useAuth, routeForRole } from "@/hooks/useAuth";

export default function EntryShellPage() {
  const { user } = useAuth();

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-4">
      <h1 className="text-4xl font-black bg-gradient-to-r from-cyan-400 to-amber-400 bg-clip-text text-transparent">
        ESSIVIVI
      </h1>
      <p className="text-sm text-slate-400">
        La livraison de boissons à Lomé
      </p>
      {user ? (
        <Link
          href={routeForRole(user.role)}
          className="px-5 py-2.5 rounded-xl bg-cyan-500 text-slate-950 font-black text-xs"
        >
          Ouvrir mon espace ({user.role})
        </Link>
      ) : null}
    </main>
  );
}
