"use client";

import { useActionState, type ReactNode } from "react";
import {
  suscribirBoletinAction,
  type ResultadoBoletin,
} from "@/lib/datos/acciones-boletin";

const ESTADO_INICIAL: ResultadoBoletin = {};

/**
 * Formulario de suscripción al boletín, pensado para el pie oscuro del sitio.
 * Usa `useActionState` (React 19) sobre la Server Action `suscribirBoletinAction`.
 * Al suscribirse, reemplaza el formulario por un mensaje de agradecimiento.
 * El pie solo lo monta con la tienda encendida (S21) y le pasa el aviso corto
 * (B6 T3, E/P-07) ya pintado en el servidor, que va dentro del formulario: así
 * los textos legales no viajan en el JS de cliente de cada página (trinquete de
 * scripts/presupuesto-rendimiento.json).
 */
export function FormularioBoletin({ aviso }: { aviso: ReactNode }) {
  const [estado, accion, pendiente] = useActionState(
    suscribirBoletinAction,
    ESTADO_INICIAL,
  );

  if (estado.ok) {
    return (
      <p className="text-[13px] text-[#F4ECE0]" role="status">
        ¡Gracias! Te avisaremos de novedades, preventas y ofertas.
      </p>
    );
  }

  return (
    <form action={accion} aria-label="Suscripción al boletín" className="flex flex-col gap-2">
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
          /* WCAG AA (SC 1.4.3): tinta sobre dorado ≈5:1; blanco solo en el
             hover bronce (dorado-osc), donde sí alcanza el contraste. */
          className="shrink-0 rounded-[6px] bg-dorado px-4 py-2 text-[12.5px] font-medium text-tinta transition-colors hover:bg-dorado-osc hover:text-white disabled:opacity-60"
        >
          {pendiente ? "…" : "Suscribirme"}
        </button>
      </div>
      {estado.error ? (
        <p className="text-[12px] text-[#e7a9a9]" role="alert">
          {estado.error}
        </p>
      ) : null}
      {aviso}
    </form>
  );
}
