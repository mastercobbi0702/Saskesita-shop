import { type NextRequest } from "next/server";
import { actualizarSesion } from "@/lib/auth/middleware";

/**
 * Proxy global (antes "middleware" en versiones previas de Next.js).
 *
 * Hace tres cosas por request:
 *  1. Refresca la sesión de Supabase y protege las rutas del panel (`/panel*`).
 *     La lógica vive en `src/lib/auth/middleware.ts`.
 *  2. Genera un NONCE único y emite la Content-Security-Policy enforcing con
 *     él (script-src SIN 'unsafe-inline'). Sigue el patrón canónico de Next
 *     (guía oficial "Content Security Policy"): la CSP viaja como cabecera del
 *     request para que Next extraiga el nonce y lo ponga en sus scripts, y
 *     como cabecera de la respuesta para que el navegador la aplique.
 *  3. Propaga un id de correlación (`x-request-id`) para logs (SRE-03).
 *
 * COSTO ACEPTADO del nonce: obliga a render DINÁMICO en todas las páginas
 * HTML (el layout raíz llama a `connection()`); se pierde el prerender
 * estático y el ISR (p. ej. el que tenía `/producto/[slug]`), porque un HTML
 * cacheado en build no puede llevar el nonce fresco de cada request. A cambio,
 * un script inline inyectado (XSS) ya no se ejecuta: solo corre lo que lleva
 * el nonce impredecible de ese request.
 */

/**
 * Origen de Supabase (REST/Storage/Auth + Realtime) para img-src/connect-src.
 * Se deriva de la variable de entorno para no hardcodear el proyecto; si falta
 * (p. ej. arranque local sin envs) caemos al proyecto conocido para que la CSP
 * siga siendo válida.
 */
const ORIGEN_SUPABASE =
  process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "") ??
  "https://hnhregqfoosabkworvgt.supabase.co";
// Realtime usa WebSocket sobre el mismo host (https:// -> wss://).
const ORIGEN_SUPABASE_WSS = ORIGEN_SUPABASE.replace(/^https:/, "wss:");

/**
 * Construye la CSP enforcing para un nonce dado. Es la política que antes
 * vivía estática en `next.config.ts`, con `script-src` endurecido:
 *
 *  - 'nonce-…': solo ejecutan los scripts que Next marca con el nonce del
 *    request (bundles, scripts inline de hidratación y todo `next/script`,
 *    que lo toma solo del HeadManagerContext — Turnstile incluido).
 *  - 'strict-dynamic': los scripts con nonce pueden cargar otros scripts
 *    (chunks dinámicos, el api.js de Turnstile, el script que inyecta
 *    <Analytics/> de Vercel). Los ORÍGENES listados y 'self' quedan solo como
 *    respaldo para navegadores CSP2 (los CSP3 los ignoran a favor del nonce).
 *  - 'unsafe-eval' SOLO en desarrollo: React usa eval() en dev para
 *    reconstruir stacks de error del servidor; en producción no hace falta.
 *
 * style-src CONSERVA 'unsafe-inline' a propósito: Tailwind v4 y el App Router
 * inyectan `<style>` inline sin nonce. El resto de directivas es equivalente
 * a la política anterior (mismos orígenes y razones):
 *
 *  - Supabase (REST/Storage/Auth + realtime wss): datos, imágenes y sesión.
 *  - Cloudflare Turnstile (script + iframe + fetch del reto): CAPTCHA de los
 *    formularios de auth (src/components/Captcha.tsx).
 *  - Vercel Analytics (https://va.vercel-scripts.com): script + beacons.
 *  - data:/blob: en imágenes para el QR de 2FA (SVG en data URI) y
 *    previsualizaciones.
 *
 * Los <script type="application/ld+json"> (JSON-LD) no son ejecutables y no
 * los bloquea script-src; no necesitan nonce.
 */
function construirCsp(nonce: string): string {
  const esDev = process.env.NODE_ENV === "development";

  // GA4 (C-041): abrimos los orígenes de Google Analytics SOLO cuando hay
  // measurement id, para no ensanchar el CSP si la analítica está apagada.
  // - script-src/img-src: googletagmanager.com (respaldo CSP2; con next/script
  //   + nonce + 'strict-dynamic' ya funciona en CSP3, pero se lista igual).
  // - connect-src: google-analytics.com (obligatorio; 'strict-dynamic' NO
  //   afecta a connect-src, así que sin esto los beacons se bloquearían).
  const gaActivo = Boolean(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID);
  const gaScript = gaActivo ? " https://www.googletagmanager.com" : "";
  const gaImg = gaActivo
    ? " https://www.googletagmanager.com https://*.google-analytics.com"
    : "";
  const gaConnect = gaActivo
    ? " https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com"
    : "";

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${esDev ? " 'unsafe-eval'" : ""} https://challenges.cloudflare.com https://va.vercel-scripts.com${gaScript}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${ORIGEN_SUPABASE}${gaImg}`,
    // Turnstile hace fetch a challenges.cloudflare.com para resolver el reto;
    // sin este origen en connect-src el CAPTCHA se rompería al activarse.
    `connect-src 'self' ${ORIGEN_SUPABASE} ${ORIGEN_SUPABASE_WSS} https://challenges.cloudflare.com https://va.vercel-scripts.com${gaConnect}`,
    "frame-src https://challenges.cloudflare.com",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export async function proxy(request: NextRequest) {
  // Nonce fresco e impredecible por request (patrón de la guía oficial).
  const nonce = Buffer.from(globalThis.crypto.randomUUID()).toString("base64");
  const csp = construirCsp(nonce);

  // La CSP debe viajar TAMBIÉN en las cabeceras del request: Next la parsea
  // durante el render para extraer el nonce y aplicarlo a sus scripts. Se
  // mutan ANTES de llamar a `actualizarSesion` porque ahí dentro se crea la
  // respuesta con `NextResponse.next({ request })`, que reenvía las cabeceras
  // del request tal como estén en ese momento (es el mismo mecanismo con el
  // que el patrón oficial de @supabase/ssr reescribe las cookies del request).
  request.headers.set("content-security-policy", csp);
  request.headers.set("x-nonce", nonce);

  const respuesta = await actualizarSesion(request);

  // Id de correlación por request: reutiliza el entrante o genera uno nuevo
  // para poder correlacionar logs cliente↔servidor (SRE-03).
  const id =
    request.headers.get("x-request-id") ?? globalThis.crypto.randomUUID();
  respuesta.headers.set("x-request-id", id);

  // CSP enforcing hacia el navegador, con el MISMO nonce que vio el render.
  respuesta.headers.set("Content-Security-Policy", csp);

  return respuesta;
}

export const config = {
  /*
   * Lista NEGATIVA (Sección 6 · E3): el proxy corre en TODA ruta salvo las que
   * se excluyen aquí, así que cualquier página HTML nueva conserva la CSP por
   * nonce y el refresco de sesión sin acordarse de nada.
   *
   * Se excluyen, porque no son HTML ni necesitan sesión, y el CDN los sirve sin
   * esperar el arranque en frío del proxy (1.2–1.6 s medidos):
   *  - `/api/` (cron con CRON_SECRET, salud y webhook firmado; no usan cookies
   *    de sesión) y `_vercel` (Analytics);
   *  - robots.txt, sitemap.xml, manifest.webmanifest y opengraph-image;
   *  - estáticos de Next y archivos de `public/` (imágenes, video y fuentes).
   *
   * Además, siguiendo la guía oficial de CSP, se OMITEN los prefetches de
   * `next/link` (cabeceras `next-router-prefetch` / `purpose: prefetch`): su
   * respuesta es payload RSC, no un documento HTML, así que no necesita nonce
   * ni CSP. La navegación real (sin esas cabeceras) sí pasa por aquí.
   */
  matcher: [
    {
      source:
        "/((?!api/|_next/static|_next/image|_vercel|favicon\\.ico|robots\\.txt|sitemap\\.xml|manifest\\.webmanifest|opengraph-image|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|mp4|webm|woff2?)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
