import type { Metadata } from "next";

/**
 * Open Graph compartido entre segmentos.
 *
 * POR QUÉ EXISTE: en Next, `openGraph` NO se fusiona entre el layout y la
 * página — si una página define el suyo, REEMPLAZA por completo el del layout
 * (ver "Merging" en la guía de generateMetadata). Así, /catalogo y las fichas
 * de producto sin foto se compartían SIN imagen, sin `og:site_name` y sin
 * `og:locale`. Toda página que defina `openGraph` debe esparcir `OG_BASE`.
 */

/** Imagen general de marca, la que genera `app/opengraph-image.tsx` (1200×630). */
export const IMAGEN_OG_SITIO = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  alt: "Saskesita · Coleccionables japoneses",
  type: "image/png",
};

/** Campos comunes. Las URLs relativas se vuelven absolutas con el `metadataBase` del layout. */
export const OG_BASE = {
  type: "website" as const,
  siteName: "Saskesita",
  locale: "es_MX",
  images: [IMAGEN_OG_SITIO],
} satisfies NonNullable<Metadata["openGraph"]>;
