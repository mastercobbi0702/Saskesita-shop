"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

/**
 * Banner de consentimiento de cookies (LFPDPPP, PRIV-02).
 *
 * Persiste la decisión en localStorage con la clave `saskesita_cookies_v1`:
 *  - "1"          → el usuario aceptó cookies analíticas.
 *  - "esenciales" → el usuario rechazó: solo cookies esenciales, sin analítica.
 * Si ya hay una decisión guardada (cualquiera de los dos valores), no se muestra.
 *
 * Al aceptar dispara el evento custom `cookies-consent` para que
 * `AnalyticsConsentido` monte la analítica sin recargar la página.
 *
 * Para evitar parpadeo/desajustes de hidratación arranca oculto y, tras montar,
 * un useEffect comprueba el storage y lo muestra solo si falta el consentimiento
 * (mismo patrón "montado + cargado" que src/lib/carrito/contexto.tsx).
 */

const CLAVE_STORAGE = "saskesita_cookies_v1";

export default function BannerCookies() {
  const [visible, setVisible] = useState(false);

  // Tras montar, decide si mostrar la barra según la decisión guardada.
  useEffect(() => {
    try {
      // Mostrar solo si aún no hay ninguna decisión registrada.
      if (localStorage.getItem(CLAVE_STORAGE) === null) setVisible(true);
    } catch {
      /* storage no disponible: mejor mostrar el aviso */
      setVisible(true);
    }
  }, []);

  function aceptar() {
    try {
      localStorage.setItem(CLAVE_STORAGE, "1");
    } catch {
      /* storage lleno o no disponible: ocultamos igualmente */
    }
    // Avisa a AnalyticsConsentido para que cargue la analítica sin recargar.
    try {
      window.dispatchEvent(new Event("cookies-consent"));
    } catch {
      /* entorno sin window: no procede */
    }
    setVisible(false);
  }

  function soloEsenciales() {
    try {
      localStorage.setItem(CLAVE_STORAGE, "esenciales");
    } catch {
      /* storage lleno o no disponible: ocultamos igualmente */
    }
    // No activamos analítica; igualmente notificamos por consistencia.
    try {
      window.dispatchEvent(new Event("cookies-consent"));
    } catch {
      /* entorno sin window: no procede */
    }
    setVisible(false);
  }

  if (!visible) return null;

  return (
    // El contenedor exterior es solo una franja abajo y no captura clics
    // (pointer-events-none), de modo que el resto de la página sigue clickeable.
    //
    // WCAG 2.2 · A11Y-09: este aviso es un mensaje informativo persistente, no
    // un cuadro de diálogo modal. Usar role="region" (en vez de role="dialog")
    // evita prometer a los lectores de pantalla un comportamiento modal que no
    // existe: NO atrapamos el foco ni bloqueamos el resto de la página, y el
    // orden de tabulación (enlace → "Solo esenciales" → "Aceptar") sigue el
    // flujo natural del documento.
    <div
      className="pointer-events-none fixed bottom-0 left-0 right-0 z-[100]"
      role="region"
      aria-label="Aviso de cookies"
    >
      {/* La barra interna sí captura clics (pointer-events-auto). */}
      <div className="pointer-events-auto border-t border-linea bg-crema/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-2 px-4 py-3 text-[13px] text-gris sm:flex-row sm:gap-4">
          <p className="text-center text-tinta sm:text-left">
            Usamos cookies para que la tienda funcione y mejorar tu experiencia.{" "}
            <Link
              href="/legal/aviso-privacidad"
              className="font-semibold text-rosa-vivo underline underline-offset-2"
            >
              Aviso de privacidad
            </Link>
          </p>
          <div className="flex shrink-0 items-center gap-2 sm:ml-auto">
            <button
              type="button"
              onClick={soloEsenciales}
              className="shrink-0 rounded-full border border-linea bg-white px-4 py-2 text-[13px] font-semibold text-tinta"
            >
              Solo esenciales
            </button>
            <button
              type="button"
              onClick={aceptar}
              className="shrink-0 rounded-full bg-rosa-vivo px-4 py-2 text-[13px] font-semibold text-white"
            >
              Aceptar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
