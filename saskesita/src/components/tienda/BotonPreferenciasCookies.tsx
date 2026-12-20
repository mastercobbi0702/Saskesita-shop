"use client";

import { abrirPreferenciasCookies } from "@/lib/cookies/consentimiento";

/**
 * «Preferencias de cookies» del pie (B6 T5, E/P-08; Aviso §6 y §7): vuelve a
 * mostrar el aviso de cookies (`BannerCookies`) para cambiar la decisión.
 */
export default function BotonPreferenciasCookies() {
  return (
    <button
      type="button"
      onClick={abrirPreferenciasCookies}
      className="underline underline-offset-2 transition-colors hover:text-dorado"
    >
      Preferencias de cookies
    </button>
  );
}
