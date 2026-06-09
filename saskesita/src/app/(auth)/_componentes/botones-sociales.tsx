"use client";

import { useTransition } from "react";
import { iniciarSesionSocial } from "@/lib/auth/actions";

/**
 * Botones "Continuar con Google" y "Continuar con Facebook".
 *
 * Estilo Dirección C, inspirado en la maqueta `checkout.html` (sección
 * "Tus datos"): fondo blanco, borde fino color línea, esquinas casi rectas y
 * borde dorado al pasar el cursor. Implementado con Tailwind directo para no
 * depender de componentes de otros agentes.
 */
export function BotonesSociales({ destino }: { destino?: string }) {
  const [pendiente, startTransition] = useTransition();

  const continuar = (proveedor: "google" | "facebook") => {
    startTransition(async () => {
      // La Server Action redirige al proveedor; si falla, devuelve un error.
      await iniciarSesionSocial(proveedor, destino);
    });
  };

  return (
    <div className="flex gap-3">
      <button
        type="button"
        disabled={pendiente}
        onClick={() => continuar("google")}
        className="flex-1 rounded-sm border border-linea bg-white px-3 py-2.5 text-center text-sm text-gris transition-colors hover:border-dorado disabled:opacity-60"
      >
        <span aria-hidden className="mr-1 font-semibold">
          G
        </span>{" "}
        Continuar con Google
      </button>
      <button
        type="button"
        disabled={pendiente}
        onClick={() => continuar("facebook")}
        className="flex-1 rounded-sm border border-linea bg-white px-3 py-2.5 text-center text-sm text-gris transition-colors hover:border-dorado disabled:opacity-60"
      >
        <span aria-hidden className="mr-1 font-semibold">
          f
        </span>{" "}
        Continuar con Facebook
      </button>
    </div>
  );
}
