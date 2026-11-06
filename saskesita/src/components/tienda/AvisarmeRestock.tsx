"use client";

import { useActionState } from "react";
import {
  avisarmeCuandoVuelvaAction,
  type ResultadoEspera,
} from "@/lib/datos/acciones-espera";

const ESTADO_INICIAL: ResultadoEspera = {};

/**
 * "Avísame cuando vuelva": captura interés en una variante AGOTADA.
 *
 * Los productos de contado sin stock se ocultan del catálogo, así que la
 * demanda de lo agotado era invisible. Este formulario la registra para que el
 * panel pueda priorizar reabastecimientos.
 *
 * Mismo patrón que el boletín: `useActionState` (React 19) sobre una Server
 * Action, y al registrarse el formulario se reemplaza por el agradecimiento.
 */
export default function AvisarmeRestock({
  varianteId,
  nombre,
}: {
  varianteId: string;
  nombre: string;
}) {
  const [estado, accion, pendiente] = useActionState(
    avisarmeCuandoVuelvaAction,
    ESTADO_INICIAL,
  );

  if (estado.ok) {
    return (
      <p
        role="status"
        className="mt-3 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave px-4 py-3 text-[13.5px] text-tinta"
      >
        ¡Listo! Te avisaremos en cuanto <b>{nombre}</b> vuelva. 🎀
      </p>
    );
  }

  return (
    <form action={accion} className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="varianteId" value={varianteId} />
      <label
        htmlFor="correo-restock"
        className="text-[13px] font-medium text-tinta"
      >
        ¿Te avisamos cuando vuelva?
      </label>
      <div className="flex gap-2">
        <input
          id="correo-restock"
          type="email"
          name="correo"
          required
          autoComplete="email"
          placeholder="tucorreo@ejemplo.com"
          className="min-w-0 flex-1 rounded-[8px] border border-linea bg-white px-3 py-2 text-[13.5px] text-tinta outline-none placeholder:text-gris focus:border-rosa-vivo"
        />
        <button
          type="submit"
          disabled={pendiente}
          className="shrink-0 rounded-full border border-rosa-vivo bg-rosa-vivo px-5 py-2 text-[12.5px] font-semibold uppercase tracking-[0.06em] text-white transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {pendiente ? "…" : "Avisarme"}
        </button>
      </div>
      {estado.error ? (
        <p role="alert" className="text-[12.5px] text-rojo">
          {estado.error}
        </p>
      ) : null}
    </form>
  );
}
