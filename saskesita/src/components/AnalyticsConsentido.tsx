"use client";

import { Analytics } from "@vercel/analytics/next";
import { useConsentimientoAnalitico } from "@/lib/cookies/consentimiento";

/**
 * Envoltorio de @vercel/analytics que respeta el consentimiento de cookies
 * (PRIV-02, LFPDPPP).
 *
 * Monta `<Analytics/>` SOLO si el usuario aceptó cookies analíticas, reutilizando
 * el hook compartido `useConsentimientoAnalitico` (misma clave y eventos que el
 * banner). Si rechazó o aún no decidió, no renderiza nada.
 */
export default function AnalyticsConsentido() {
  const permitido = useConsentimientoAnalitico();

  if (!permitido) return null;

  return <Analytics />;
}
