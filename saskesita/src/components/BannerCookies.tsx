"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

/**
 * Banner de consentimiento de cookies.
 *
 * Persiste la aceptación en localStorage con la clave `saskesita_cookies_v1`
 * (valor "1"). Si ya hay consentimiento, no se muestra.
 *
 * Para evitar parpadeo/desajustes de hidratación arranca oculto y, tras montar,
 * un useEffect comprueba el storage y lo muestra solo si falta el consentimiento
 * (mismo patrón "montado + cargado" que src/lib/carrito/contexto.tsx).
 */

const CLAVE_STORAGE = "saskesita_cookies_v1";

export default function BannerCookies() {
  const [visible, setVisible] = useState(false);

  // Tras montar, decide si mostrar la barra según el consentimiento guardado.
  useEffect(() => {
    try {
      if (localStorage.getItem(CLAVE_STORAGE) !== "1") setVisible(true);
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
    setVisible(false);
  }

  if (!visible) return null;

  return (
    // El contenedor exterior es solo una franja abajo y no captura clics
    // (pointer-events-none), de modo que el resto de la página sigue clickeable.
    <div
      className="pointer-events-none fixed bottom-0 left-0 right-0 z-[100]"
      role="dialog"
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
          <button
            type="button"
            onClick={aceptar}
            className="shrink-0 rounded-full bg-rosa-vivo px-4 py-2 text-[13px] font-semibold text-white sm:ml-auto"
          >
            Aceptar
          </button>
        </div>
      </div>
    </div>
  );
}
