"use client";

import Script from "next/script";
import { useConsentimientoAnalitico } from "@/lib/cookies/consentimiento";

/**
 * Google Analytics 4 (C-041), doblemente condicionado:
 *
 *  - INERTE sin `NEXT_PUBLIC_GA_MEASUREMENT_ID`: sin la key no renderiza nada,
 *    igual que Captcha/Sentry/Resend. La app funciona idéntica y las pruebas
 *    E2E siguen pasando (no se carga gtag ni se hacen peticiones a Google).
 *  - RESPETA el consentimiento de cookies (LFPDPPP): solo carga `gtag.js` si el
 *    usuario aceptó cookies analíticas (mismo hook que `AnalyticsConsentido`).
 *
 * Carga con `next/script`, que hereda el nonce del CSP automáticamente (gracias a
 * `strict-dynamic` en src/proxy.ts). El CSP abre googletagmanager.com (script/img)
 * y google-analytics.com (connect) SOLO cuando hay measurement id, para no
 * ensanchar la política si la analítica está apagada.
 */

// Literal `process.env.NEXT_PUBLIC_*` (no vía @/lib/env): Next solo inlinea la
// variable en el bundle de cliente cuando se lee de forma literal (ver env.ts).
const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? "";

/** true si GA4 está configurado (hay measurement id). */
export function analyticsGaActivo(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID);
}

export default function GoogleAnalytics() {
  const permitido = useConsentimientoAnalitico();

  // Sin key o sin consentimiento: no-op total (ni script, ni gtag, ni beacons).
  if (!GA_ID || !permitido) return null;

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
          gtag('config', '${GA_ID}');
        `}
      </Script>
    </>
  );
}
