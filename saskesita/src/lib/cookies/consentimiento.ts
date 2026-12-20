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

/** Lo que guarda `BannerCookies`: "1" («Aceptar») o "esenciales" («Solo esenciales»). */
export type DecisionCookies = "1" | "esenciales";

/**
 * Evento que vuelve a mostrar el aviso de cookies: lo dispara «Preferencias de
 * cookies» del pie y lo escucha `BannerCookies` (B6 T5, E/P-08; Aviso §6 y §7).
 */
export const EVENTO_PREFERENCIAS = "cookies-preferencias";

/**
 * Abre otra vez el aviso de cookies para cambiar la decisión. `origen`: el botón
 * que lo abrió; al cerrar el aviso el foco vuelve ahí (B7 T0, 5; WCAG 2.4.3).
 */
export function abrirPreferenciasCookies(origen: HTMLElement | null = null): void {
  window.dispatchEvent(new CustomEvent(EVENTO_PREFERENCIAS, { detail: { origen } }));
}

/**
 * true solo al retirar un «Aceptar» («1» → «Solo esenciales»): la medición ya
 * cargada (el script de Vercel, GA4) no se puede descargar sin recargar la
 * página. En la primera decisión, al aceptar o sin cambio basta con el evento
 * `cookies-consent`.
 */
export function debeRecargarAlCambiar(
  previo: string | null,
  nuevo: DecisionCookies,
): boolean {
  return previo === "1" && nuevo === "esenciales";
}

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
