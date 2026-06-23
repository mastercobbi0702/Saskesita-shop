"use client";

import { useActionState } from "react";
import {
  suscribirBoletinAction,
  type ResultadoBoletin,
} from "@/lib/datos/acciones-boletin";

const ESTADO_INICIAL: ResultadoBoletin = {};

/**
 * Formulario de suscripción al boletín, pensado para el pie oscuro del sitio.
 * Usa `useActionState` (React 19) sobre la Server Action `suscribirBoletinAction`.
 * Al suscribirse, reemplaza el formulario por un mensaje de agradecimiento.
 */
export function FormularioBoletin() {
  const [estado, accion, pendiente] = useActionState(
    suscribirBoletinAction,
    ESTADO_INICIAL,
  );

  if (estado.ok) {
    return (
      <p className="text-[13px] text-[#F4ECE0]" role="status">
        ¡Gracias! Te avisaremos de novedades, preventas y ofertas. 🎀
      </p>
    );
  }

  return (
    <form action={accion} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <input
          type="email"
          name="correo"
          required
          autoComplete="email"
          aria-label="Tu correo para el boletín"
          placeholder="tucorreo@ejemplo.com"
          className="min-w-0 flex-1 rounded-[6px] border border-[#5a554e] bg-[#2c2926] px-3 py-2 text-[13px] text-[#F4ECE0] outline-none placeholder:text-[#8a847c] focus:border-dorado"
        />
        <button
          type="submit"
          disabled={pendiente}
          className="shrink-0 rounded-[6px] bg-dorado px-4 py-2 text-[12.5px] font-medium text-white transition-colors hover:bg-dorado-osc disabled:opacity-60"
        >
          {pendiente ? "…" : "Suscribirme"}
        </button>
      </div>
      {estado.error ? (
        <p className="text-[12px] text-[#e7a9a9]" role="alert">
          {estado.error}
        </p>
      ) : null}
    </form>
  );
}
