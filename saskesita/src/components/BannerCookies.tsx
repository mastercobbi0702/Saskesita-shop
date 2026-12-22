"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  CLAVE_CONSENTIMIENTO,
  EVENTO_PREFERENCIAS,
  debeRecargarAlCambiar,
  type DecisionCookies,
} from "@/lib/cookies/consentimiento";

/**
 * Banner de consentimiento de cookies (LFPDPPP, PRIV-02).
 *
 * Persiste la decisión en localStorage con la clave `CLAVE_CONSENTIMIENTO`:
 *  - "1"          → el usuario aceptó cookies analíticas.
 *  - "esenciales" → el usuario rechazó: solo cookies esenciales, sin analítica.
 * Si ya hay una decisión guardada (cualquiera de los dos valores), no se muestra
 * al entrar.
 *
 * «Preferencias de cookies» del pie (B6 T5, E/P-08; Aviso §6 y §7) dispara
 * `EVENTO_PREFERENCIAS`: el banner vuelve a salir con la decisión actual
 * («Ahora: elegiste …») y el foco pasa a su primer botón. B7 T0 (5): esa línea
 * queda ligada al primer botón (`aria-describedby`) y, al cerrar el aviso, el
 * foco vuelve al botón del pie que lo abrió (WCAG 2.4.3).
 *
 * Al decidir dispara el evento custom `cookies-consent` para que
 * `AnalyticsConsentido` monte la analítica sin recargar la página. Retirar un
 * «Aceptar» (`debeRecargarAlCambiar`) recarga la página: la medición ya cargada
 * no se puede descargar de otra forma.
 *
 * Para evitar parpadeo/desajustes de hidratación arranca oculto y, tras montar,
 * un useEffect comprueba el storage y lo muestra solo si falta el consentimiento
 * (mismo patrón "montado + cargado" que src/lib/carrito/contexto.tsx).
 */

// Literal `process.env.NEXT_PUBLIC_*`: Next solo lo inlinea en el cliente así.
const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? "";

/** La decisión guardada, o null si no hay (o el storage no está disponible). */
function leerDecision(): string | null {
  try {
    return localStorage.getItem(CLAVE_CONSENTIMIENTO);
  } catch {
    return null;
  }
}

/**
 * El texto del aviso: el propuesto del documento legal («Aviso de cookies»), sin
 * «y velocidad» hasta el #107. Con GA4, la variante del documento tal cual, en su
 * lugar: «…y Google Analytics, que usa cookies.» (R12; pregunta 39 al abogado).
 */
export function textoAvisoCookies(conGoogleAnalytics: boolean): string {
  return conGoogleAnalytics
    ? "Usamos lo necesario para que la tienda funcione. Si aceptas, también medimos visitas con Vercel y Google Analytics, que usa cookies."
    : "Usamos lo necesario para que la tienda funcione. Si aceptas, también medimos visitas con Vercel para mejorar la tienda.";
}

const NOMBRE_DECISION: Record<string, string> = {
  "1": "Aceptar",
  esenciales: "Solo esenciales",
};

export default function BannerCookies() {
  const [visible, setVisible] = useState(false);
  // Decisión que había al abrir «Preferencias de cookies» (null al entrar).
  const [actual, setActual] = useState<string | null>(null);
  // Cada apertura desde el pie mueve el foco al primer botón.
  const [aperturas, setAperturas] = useState(0);
  const primerBoton = useRef<HTMLButtonElement>(null);
  // El botón del pie que lo reabrió: al cerrar, el foco vuelve ahí (WCAG 2.4.3).
  const origen = useRef<HTMLElement | null>(null);
  const idAhora = useId();

  // Tras montar, decide si mostrar la barra según la decisión guardada, y
  // escucha «Preferencias de cookies» del pie.
  useEffect(() => {
    try {
      // Mostrar solo si aún no hay ninguna decisión registrada.
      if (localStorage.getItem(CLAVE_CONSENTIMIENTO) === null) setVisible(true);
    } catch {
      /* storage no disponible: mejor mostrar el aviso */
      setVisible(true);
    }

    const abrir = (e: Event) => {
      origen.current = (e as CustomEvent<{ origen?: HTMLElement | null }>).detail?.origen ?? null;
      setActual(leerDecision());
      setVisible(true);
      setAperturas((n) => n + 1);
    };
    window.addEventListener(EVENTO_PREFERENCIAS, abrir);
    return () => window.removeEventListener(EVENTO_PREFERENCIAS, abrir);
  }, []);

  useEffect(() => {
    if (aperturas > 0) primerBoton.current?.focus();
  }, [aperturas]);

  function decidir(valor: DecisionCookies) {
    const previo = leerDecision();
    try {
      localStorage.setItem(CLAVE_CONSENTIMIENTO, valor);
    } catch {
      /* storage lleno o no disponible: ocultamos igualmente */
    }
    if (debeRecargarAlCambiar(previo, valor)) {
      window.location.reload();
      return;
    }
    // Avisa a AnalyticsConsentido (y GA4) para que carguen o no la analítica
    // sin recargar.
    window.dispatchEvent(new Event("cookies-consent"));
    setVisible(false);
    // Reabierto desde el pie: el foco vuelve a «Preferencias de cookies» (no se pierde en el body).
    origen.current?.focus();
    origen.current = null;
  }

  if (!visible) return null;

  const nombreActual = actual ? NOMBRE_DECISION[actual] : undefined;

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
          <div className="text-center text-tinta sm:text-left">
            {/* Texto propuesto del documento legal («Aviso de cookies»): textoAvisoCookies. */}
            <p>
              {textoAvisoCookies(Boolean(GA_ID))}{" "}
              <Link
                href="/legal/aviso-privacidad"
                className="font-semibold text-rosa-osc underline underline-offset-2"
              >
                Aviso de privacidad
              </Link>
            </p>
            {nombreActual ? (
              <p id={idAhora} className="mt-1">
                Ahora: elegiste «{nombreActual}».
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:ml-auto">
            <button
              ref={primerBoton}
              type="button"
              aria-describedby={nombreActual ? idAhora : undefined}
              onClick={() => decidir("esenciales")}
              className="shrink-0 rounded-full border border-linea bg-white px-4 py-2 text-[13px] font-semibold text-tinta"
            >
              Solo esenciales
            </button>
            <button
              type="button"
              onClick={() => decidir("1")}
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
