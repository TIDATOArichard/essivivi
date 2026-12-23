import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeProvider } from "@/hooks/useTheme";
import { AuthProvider } from "@/hooks/useAuth";

export const metadata: Metadata = {
  title: "ESSIVIVI – Connexion & Livraison de boissons à Lomé",
  description:
    "Portail officiel ESSIVIVI à Lomé et Grand Lomé (Togo) : connexion directe Espace Client, Espace Livreur et Administration Gestionnaire.",
  manifest: "/manifest.json",
  icons: {
    icon: "/images/logo-essivivi-icon.png",
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0D233B",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body className="min-h-screen transition-colors duration-200">
        <ThemeProvider>
          <AuthProvider>{children}</AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
