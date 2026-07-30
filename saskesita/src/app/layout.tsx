import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Quicksand, Nunito } from "next/font/google";
import { CarritoProvider } from "@/lib/carrito/contexto";
import { FavoritosProvider } from "@/lib/favoritos/contexto";
import BannerCookies from "@/components/BannerCookies";
import AnalyticsConsentido from "@/components/AnalyticsConsentido";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import "./globals.css";

const SITIO =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesitashop.com.mx";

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

/** Barra del navegador móvil en el rosa pastel del fondo de marca
 *  (`--fondo` en globals.css), para que se funda con la página. */
export const viewport: Viewport = {
  themeColor: "#fbeaf0",
};

/**
 * Datos estructurados (JSON-LD) globales: identidad del negocio (Organization)
 * y buscador interno del sitio (WebSite + SearchAction hacia /catalogo?q=).
 * Las redes sociales (sameAs) viven en la configuración de Supabase y el
 * layout raíz no hace fetch de datos, así que se omiten a propósito.
 */
const DATOS_ESTRUCTURADOS = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITIO}/#organizacion`,
      name: "Saskesita",
      url: SITIO,
      logo: `${SITIO}/logo.png`,
    },
    {
      "@type": "WebSite",
      "@id": `${SITIO}/#sitio`,
      name: "Saskesita",
      url: SITIO,
      publisher: { "@id": `${SITIO}/#organizacion` },
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: `${SITIO}/catalogo?q={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
    },
  ],
};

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

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Render DINÁMICO en todo el árbol (patrón de la guía oficial de CSP de
  // Next): la CSP por nonce que emite `src/proxy.ts` exige que cada página se
  // renderice por request — un HTML prerenderizado en build no puede llevar el
  // nonce fresco y sus scripts quedarían bloqueados. Costo aceptado: adiós
  // prerender estático/ISR a cambio de `script-src` sin 'unsafe-inline'.
  await connection();

  return (
    <html
      lang="es"
      className={`${quicksand.variable} ${nunito.variable} h-full`}
    >
      <body className="min-h-full flex flex-col">
        {/* JSON-LD (Organization + WebSite). Script nativo, no next/script:
            es dato estructurado, no código ejecutable. El replace escapa `<`
            para prevenir inyección de HTML dentro del JSON. */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(DATOS_ESTRUCTURADOS).replace(
              /</g,
              "\\u003c",
            ),
          }}
        />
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
            {/* C-039: el destino del skip-link (`#contenido`) es ahora el
                `<main>` de cada página (enfocable con tabIndex=-1), que va
                DESPUÉS del header — así el enlace salta de verdad la navegación.
                Antes el ancla envolvía todo (incluido el header) y no saltaba. */}
            {children}
          </FavoritosProvider>
        </CarritoProvider>
        <BannerCookies />
        <AnalyticsConsentido />
        <GoogleAnalytics />
      </body>
    </html>
  );
}
