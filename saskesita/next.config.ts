import type { NextConfig } from "next";

/**
 * Origen de Supabase (REST/Storage/Auth + Realtime). Lo derivamos de la variable
 * de entorno para no hardcodear el proyecto; si falta (p. ej. en un build de CI
 * sin envs) caemos al proyecto conocido para que la CSP siga siendo válida.
 */
const ORIGEN_SUPABASE =
  process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "") ??
  "https://hnhregqfoosabkworvgt.supabase.co";
// Realtime usa WebSocket sobre el mismo host (https:// -> wss://).
const ORIGEN_SUPABASE_WSS = ORIGEN_SUPABASE.replace(/^https:/, "wss:");

/**
 * Content-Security-Policy pragmática (sin nonce). Permite SOLO los orígenes que
 * la tienda usa de verdad y bloquea el resto. Se usa 'unsafe-inline' para
 * script/style porque el App Router de Next inyecta scripts/estilos inline y
 * Tailwind v4 inyecta estilos inline; una política por nonce exigiría tocar el
 * middleware/proxy y se deja para un paso posterior.
 *
 * Orígenes permitidos y por qué:
 *  - Supabase (REST/Storage/Auth + realtime wss): datos, imágenes y sesión.
 *  - Cloudflare Turnstile (script + iframe): CAPTCHA anti-bots en los formularios
 *    de auth (src/components/Captcha.tsx).
 *  - Vercel Analytics (https://va.vercel-scripts.com): script + beacons.
 *  - data:/blob: en imágenes para el QR de 2FA (SVG en data URI) y previsualizaciones.
 * Notas: las fuentes de next/font/google se descargan en build y se sirven desde
 * 'self' (no necesitan dominio externo). WhatsApp (wa.me), MercadoPago y Resend no
 * aparecen aquí porque son enlaces de navegación o llamadas server-side, no fetch
 * del navegador.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${ORIGEN_SUPABASE}`,
  // Turnstile hace fetch a challenges.cloudflare.com para resolver el reto; sin
  // este origen en connect-src el CAPTCHA se rompería al activarse.
  `connect-src 'self' ${ORIGEN_SUPABASE} ${ORIGEN_SUPABASE_WSS} https://challenges.cloudflare.com https://va.vercel-scripts.com`,
  "frame-src https://challenges.cloudflare.com",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
]
  .map((directiva) => directiva.trim())
  .join("; ");

/**
 * CSP en modo SOLO-REPORTE (Report-Only): un navegador NUNCA bloquea con esta
 * cabecera, únicamente informa en consola (y, si se configura `report-to`, al
 * endpoint) qué se rompería con una política más estricta. La usamos como ensayo
 * del endurecimiento de `script-src`: es idéntica a la enforcing salvo que QUITA
 * 'unsafe-inline' de script-src. Cuando los reportes confirmen que no se rompe
 * nada (los scripts inline del App Router migrarán a nonce/hash en un paso
 * posterior), se podrá mover esta política a la cabecera enforcing y, en esa
 * misma fase, activar `experimental.sri`. POR AHORA NO se toca la enforcing.
 */
const contentSecurityPolicyReportOnly = [
  "default-src 'self'",
  // script-src SIN 'unsafe-inline' (lo único que cambia frente a la enforcing).
  "script-src 'self' https://challenges.cloudflare.com https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${ORIGEN_SUPABASE}`,
  `connect-src 'self' ${ORIGEN_SUPABASE} ${ORIGEN_SUPABASE_WSS} https://challenges.cloudflare.com https://va.vercel-scripts.com`,
  "frame-src https://challenges.cloudflare.com",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
]
  .map((directiva) => directiva.trim())
  .join("; ");

/**
 * Cabeceras de seguridad aplicadas a todas las rutas. Endurecen el navegador
 * contra clickjacking, sniffing de tipo MIME, fuga de referer y uso de APIs
 * potentes que la tienda no necesita. (HSTS ya lo añade Vercel; lo declaramos
 * también aquí para que viaje con el dominio propio y en cualquier hosting.)
 */
const cabecerasSeguridad = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  // Solo-reporte: ensaya el enforce de script-src sin bloquear nada. Ver el
  // comentario de `contentSecurityPolicyReportOnly`. El enforce real de
  // script-src (quitar 'unsafe-inline') se hará TRAS revisar estos reportes.
  {
    key: "Content-Security-Policy-Report-Only",
    value: contentSecurityPolicyReportOnly,
  },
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

const nextConfig: NextConfig = {
  images: {
    // Sirve AVIF (mejor compresión) con WebP como respaldo; el navegador elige
    // según su cabecera Accept y, si no soporta ninguno, cae al formato original
    // (PERF-04). El orden importa: AVIF se prefiere sobre WebP.
    formats: ["image/avif", "image/webp"],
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
    return [{ source: "/:path*", headers: cabecerasSeguridad }];
  },
};

export default nextConfig;
