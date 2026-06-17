import type { Metadata } from "next";
import { Quicksand, Nunito } from "next/font/google";
import { CarritoProvider } from "@/lib/carrito/contexto";
import { FavoritosProvider } from "@/lib/favoritos/contexto";
import BannerCookies from "@/components/BannerCookies";
import AnalyticsConsentido from "@/components/AnalyticsConsentido";
import "./globals.css";

const SITIO =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesita-shop.vercel.app";

const quicksand = Quicksand({
  variable: "--font-titulo",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const nunito = Nunito({
  variable: "--font-texto",
  subsets: ["latin"],
  weight: ["300", "400", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITIO),
  title: "Saskesita · Coleccionables japoneses",
  description:
    "Figuras, blind box, peluches y más, directo de Japón a tu colección. Preventas y envíos a todo México.",
  icons: { icon: "/logo.png", apple: "/logo.png" },
  openGraph: {
    type: "website",
    siteName: "Saskesita",
    locale: "es_MX",
    url: SITIO,
    title: "Saskesita · Coleccionables japoneses",
    description:
      "Figuras, blind box, peluches y más, directo de Japón a tu colección.",
  },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${quicksand.variable} ${nunito.variable} h-full`}
    >
      <body className="min-h-full flex flex-col">
        {/* Skip-link: oculto salvo cuando recibe foco por teclado. Permite
            saltar la navegación e ir directo al contenido principal. */}
        <a
          href="#contenido"
          className="sr-only rounded-full bg-rosa-vivo px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50"
        >
          Saltar al contenido
        </a>
        <CarritoProvider>
          <FavoritosProvider>
            {/* Destino del skip-link: envuelve el contenido de cada página.
                El `<main>` real vive en cada layout/página; este wrapper solo
                aporta el ancla global `#contenido`. */}
            <div id="contenido" className="contents">
              {children}
            </div>
          </FavoritosProvider>
        </CarritoProvider>
        <BannerCookies />
        <AnalyticsConsentido />
      </body>
    </html>
  );
}
