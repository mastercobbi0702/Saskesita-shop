"use client";

import { useTransition } from "react";
import { cerrarSesion } from "@/lib/auth/actions";

/**
 * Botón para cerrar la sesión. Invoca la Server Action `cerrarSesion`,
 * que limpia la sesión y redirige al login.
 */
export function BotonCerrarSesion() {
  const [pendiente, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pendiente}
      onClick={() => startTransition(() => cerrarSesion())}
      className="w-full rounded-sm border border-linea bg-white px-3 py-2 text-left text-sm text-gris transition-colors hover:border-dorado hover:text-tinta disabled:opacity-60"
    >
      {pendiente ? "Cerrando…" : "Cerrar sesión"}
    </button>
  );
}
