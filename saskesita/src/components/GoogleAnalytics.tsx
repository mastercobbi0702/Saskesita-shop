"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { useConsentimientoAnalitico } from "@/lib/cookies/consentimiento";
import { esRutaPrivada } from "@/lib/cookies/rutas-privadas";

/**
 * Google Analytics 4 (C-041), doblemente condicionado:
 *
 *  - INERTE sin `NEXT_PUBLIC_GA_MEASUREMENT_ID`: sin la key no renderiza nada,
 *    igual que Captcha/Sentry/Resend. La app funciona idéntica y las pruebas
 *    E2E siguen pasando (no se carga gtag ni se hacen peticiones a Google).
 *  - RESPETA el consentimiento de cookies (LFPDPPP): solo carga `gtag.js` si el
 *    usuario aceptó cookies analíticas (mismo hook que `AnalyticsConsentido`).
 *
 * Y respeta las rutas privadas (B6 T8, E/P-09; Aviso de privacidad §7, «[SOLO
 * SI SE ACTIVA GOOGLE ANALYTICS]»): no se carga hasta la primera página
 * pública; la configuración no manda la vista de página sola
 * (`send_page_view: false`) y cada vista se manda a mano solo en las rutas
 * públicas. En las privadas se apaga con `window["ga-disable-<ID>"]`, que corta
 * también los eventos automáticos. La medición por historial del navegador se
 * apaga en la consola de GA4, no aquí (D8).
 *
 * Carga con `next/script`, que hereda el nonce del CSP automáticamente (gracias a
 * `strict-dynamic` en src/proxy.ts). El CSP abre googletagmanager.com (script/img)
 * y google-analytics.com (connect) SOLO cuando hay measurement id, para no
 * ensanchar la política si la analítica está apagada.
 */

// Literal `process.env.NEXT_PUBLIC_*` (no vía @/lib/env): Next solo inlinea la
// variable en el bundle de cliente cuando se lee de forma literal (ver env.ts).
const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? "";

/** Lo que GA4 lee de `window`: la cola `dataLayer` y el interruptor `ga-disable-<ID>`. */
type VentanaGa4 = Record<string, unknown> & { dataLayer?: unknown[] };

/**
 * Cada cambio de ruta con GA4 ya cargado: en una ruta privada apaga gtag y no
 * manda nada; en una pública lo vuelve a encender y encola la vista de página.
 */
export function vistaDePaginaGa4(
  ventana: VentanaGa4,
  id: string,
  ruta: string,
  direccion: string,
): void {
  const privada = esRutaPrivada(ruta);
  ventana[`ga-disable-${id}`] = privada;
  if (privada) return;
  const cola = (ventana.dataLayer ??= []);
  // gtag.js solo entiende objetos `arguments` en la cola, no arreglos.
  function gtag(..._comando: unknown[]) {
    // eslint-disable-next-line prefer-rest-params
    cola.push(arguments);
  }
  gtag("event", "page_view", { page_location: direccion });
}

export default function GoogleAnalytics() {
  const permitido = useConsentimientoAnalitico();
  const ruta = usePathname();

  // Se enciende una sola vez, en la primera página pública con consentimiento;
  // después gtag se queda cargado y lo apaga `ga-disable` en las privadas.
  const [cargado, setCargado] = useState(false);
  if (!cargado && GA_ID && permitido && !esRutaPrivada(ruta)) setCargado(true);

  // Corre después de los efectos de <Script>: el `ga4-init` ya encoló js/config.
  useEffect(() => {
    if (!cargado || !permitido) return;
    vistaDePaginaGa4(
      window as unknown as VentanaGa4,
      GA_ID,
      ruta,
      window.location.href,
    );
  }, [cargado, permitido, ruta]);

  // Sin key, sin consentimiento o sin haber pasado por una página pública:
  // no-op total (ni script, ni gtag, ni beacons).
  if (!GA_ID || !permitido || !cargado) return null;

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
        strategy="afterInteractive"
      />
      <Script id="ga4-init" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${GA_ID}', { send_page_view: false });
        `}
      </Script>
    </>
  );
}
