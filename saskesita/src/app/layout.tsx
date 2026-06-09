import type { Metadata } from "next";
import { Quicksand, Nunito } from "next/font/google";
import { CarritoProvider } from "@/lib/carrito/contexto";
import "./globals.css";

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
  title: "Saskesita · Coleccionables japoneses",
  description:
    "Figuras, blind box, peluches y más, directo de Japón a tu colección. Preventas y envíos a todo México.",
  icons: { icon: "/logo.png", apple: "/logo.png" },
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
        <CarritoProvider>{children}</CarritoProvider>
      </body>
    </html>
  );
}
