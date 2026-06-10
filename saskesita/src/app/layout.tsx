import type { Metadata } from "next";
import { Quicksand, Nunito } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { CarritoProvider } from "@/lib/carrito/contexto";
import { FavoritosProvider } from "@/lib/favoritos/contexto";
import BannerCookies from "@/components/BannerCookies";
import "./globals.css";

const SITIO = process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesita-shop.vercel.app";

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
        <CarritoProvider>
          <FavoritosProvider>{children}</FavoritosProvider>
        </CarritoProvider>
        <BannerCookies />
        <Analytics />
      </body>
    </html>
  );
}
