"use client";

import { useEffect, useState } from "react";
import { Analytics } from "@vercel/analytics/next";

/**
 * Envoltorio de @vercel/analytics que respeta el consentimiento de cookies
 * (PRIV-02, LFPDPPP).
 *
 * Lee la misma clave de localStorage que `BannerCookies` (`saskesita_cookies_v1`)
 * y monta `<Analytics/>` SOLO si el usuario aceptó cookies analíticas (valor "1").
 * Si rechazó (valor "esenciales") o aún no decidió, no renderiza nada.
 *
 * Para reaccionar sin recargar, escucha el evento custom `cookies-consent` que
 * el banner dispara al aceptar, además del evento nativo `storage` (cambios de
 * consentimiento en otra pestaña).
 */

const CLAVE_STORAGE = "saskesita_cookies_v1";

function consentimientoAnalitico(): boolean {
  try {
    return localStorage.getItem(CLAVE_STORAGE) === "1";
  } catch {
    /* storage no disponible: por defecto no cargamos analítica */
    return false;
  }
}

export default function AnalyticsConsentido() {
  const [permitido, setPermitido] = useState(false);

  useEffect(() => {
    const sincronizar = () => setPermitido(consentimientoAnalitico());

    // Estado inicial tras montar (evita desajustes de hidratación).
    sincronizar();

    // El banner dispara este evento al aceptar; reaccionamos sin recargar.
    window.addEventListener("cookies-consent", sincronizar);
    // Cambios de consentimiento desde otra pestaña.
    window.addEventListener("storage", sincronizar);

    return () => {
      window.removeEventListener("cookies-consent", sincronizar);
      window.removeEventListener("storage", sincronizar);
    };
  }, []);

  if (!permitido) return null;

  return <Analytics />;
}
