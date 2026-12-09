import type { NextConfig } from "next";

/**
 * Cabeceras de seguridad aplicadas a todas las rutas. Endurecen el navegador
 * contra clickjacking, sniffing de tipo MIME, fuga de referer y uso de APIs
 * potentes que la tienda no necesita. (HSTS ya lo añade Vercel; lo declaramos
 * también aquí para que viaje con el dominio propio y en cualquier hosting.)
 *
 * La Content-Security-Policy YA NO vive aquí: el plan de endurecimiento que se
 * ensayó con una cabecera Report-Only se cumplió y la CSP enforcing se emite
 * ahora POR REQUEST en `src/proxy.ts`, con un nonce en `script-src` (sin
 * 'unsafe-inline'). Una cabecera estática no puede llevar un nonce distinto en
 * cada request, por eso se movió al proxy y aquí se retiraron tanto la
 * enforcing antigua como la Report-Only de ensayo.
 */
const cabecerasSeguridad = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // DENY para alinear con la CSP `frame-ancestors 'none'` (nadie nos embebe).
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

/**
 * «Mi pedido» y el enlace del correo (spec §3.8): nunca en caché compartida,
 * sin Referer (la URL de /p lleva el token) y fuera de los buscadores. Van
 * DESPUÉS de la regla global: si dos reglas ponen la misma cabecera, gana la
 * última (headers.md, «Header Overriding Behavior»).
 */
const cabecerasPrivadas = [
  { key: "Cache-Control", value: "private, no-store" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex" },
];

const nextConfig: NextConfig = {
  // No anunciar el framework en la cabecera `X-Powered-By` (menos huella para
  // un atacante que busca versiones vulnerables). INFO de la auditoría.
  poweredByHeader: false,
  images: {
    // Sirve AVIF (mejor compresión) con WebP como respaldo; el navegador elige
    // según su cabecera Accept y, si no soporta ninguno, cae al formato original
    // (PERF-04). El orden importa: AVIF se prefiere sobre WebP.
    formats: ["image/avif", "image/webp"],
    // 31 días: las fotos se suben con nombre UUID y `upsert: false`, así que una
    // URL nunca cambia de contenido (Sección 6 · E4). Para retirar una foto ya
    // publicada hay que purgarla a mano en Vercel.
    minimumCacheTTL: 2678400,
    // 480 para que un celular DPR 3 pida 480w para una tarjeta de 154 px en vez
    // de 640w. Va aquí y no en imageSizes: imageSizes debe ser menor que el
    // menor deviceSizes (guía de next/image).
    deviceSizes: [480, 640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    // Permite servir las imágenes de producto guardadas en Supabase Storage.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "hnhregqfoosabkworvgt.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  async headers() {
    return [
      { source: "/:path*", headers: cabecerasSeguridad },
      { source: "/pedido/:path*", headers: cabecerasPrivadas },
      { source: "/p/:path*", headers: cabecerasPrivadas },
      // Sección 6 E9: los adornos llevan versión en el nombre; se cachean un año.
      {
        source: "/adornos/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
