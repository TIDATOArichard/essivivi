import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeProvider } from "@/hooks/useTheme";
import { AuthProvider } from "@/hooks/useAuth";

export const metadata: Metadata = {
  title: "ESSIVIVI – La livraison de boissons à Lomé & Grand Lomé",
  description:
    "Commandez vos boissons fraîches à Lomé et environs (Flag Spéciale, Beaufort, Pils, Djama, Youki, Voltic, Possotomé) : livraison express suivie sur carte en temps réel.",
  manifest: "/manifest.json",
  icons: {
    icon: "/icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#067A46",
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
