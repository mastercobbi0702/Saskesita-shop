"use client";

import { useEffect, useState } from "react";

/**
 * Consentimiento de cookies analíticas (PRIV-02, LFPDPPP).
 *
 * Fuente única de verdad para las integraciones de analítica del cliente
 * (@vercel/analytics y GA4): ambas deben cargar SOLO si el usuario aceptó
 * cookies analíticas, y reaccionar en vivo cuando cambia el consentimiento.
 * Antes esta lógica vivía duplicada en `AnalyticsConsentido`; extraerla evita
 * que las dos integraciones diverjan si cambia la clave o los eventos.
 */

/** Clave de localStorage que fija `BannerCookies` al aceptar/rechazar cookies. */
export const CLAVE_CONSENTIMIENTO = "saskesita_cookies_v1";

/** true si el usuario aceptó cookies analíticas (valor "1"). */
function leerConsentimiento(): boolean {
  try {
    return localStorage.getItem(CLAVE_CONSENTIMIENTO) === "1";
  } catch {
    /* storage no disponible: por defecto no cargamos analítica */
    return false;
  }
}

/**
 * Hook que indica si hay consentimiento analítico, reaccionando sin recargar al
 * evento `cookies-consent` (que dispara `BannerCookies` al aceptar) y a cambios
 * desde otra pestaña (`storage`). Arranca en `false` para no desajustar la
 * hidratación: el servidor nunca ve el `localStorage`, así que el primer render
 * (server y cliente) coincide en "sin consentimiento".
 */
export function useConsentimientoAnalitico(): boolean {
  const [permitido, setPermitido] = useState(false);

  useEffect(() => {
    const sincronizar = () => setPermitido(leerConsentimiento());

    // Estado inicial tras montar (evita desajustes de hidratación).
    sincronizar();

    window.addEventListener("cookies-consent", sincronizar);
    window.addEventListener("storage", sincronizar);

    return () => {
      window.removeEventListener("cookies-consent", sincronizar);
      window.removeEventListener("storage", sincronizar);
    };
  }, []);

  return permitido;
}
