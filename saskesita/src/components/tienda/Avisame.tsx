"use client";

import { useActionState } from "react";
import { AvisoSimplificado } from "@/components/legal/AvisoSimplificado";
import { avisameAction, type ResultadoAvisame } from "@/lib/datos/acciones-avisame";
import { TEXTO_AVISAME, TIPO_AVISAME, type MotivoNoComprable } from "@/lib/tienda/avisame";

const INICIAL: ResultadoAvisame = {};
const CUANDO: Record<MotivoNoComprable, string> = {
  agotado: "cuando vuelva",
  cupo_lleno: "si se libera un lugar",
  preventa_cerrada: "si abren más lugares",
};

/**
 * «Avísame» (Sección 3 §7), sobre `AvisarmeRestock` del PR #68. Pide solo el
 * correo; el aviso sale una vez por la bandeja de la fase 3. Es el CTA de la
 * pantalla cuando no se puede comprar, por eso late (`sk-late`).
 */
export default function Avisame({
  motivo,
  objetivoId,
  nombre,
  avisoActivo,
}: {
  motivo: MotivoNoComprable;
  /** variante_id para «agotado»; producto_id para las preventas (fase 5). */
  objetivoId: string;
  nombre: string;
  /**
   * Bandera de la tienda encendida (3g). Sin ella no hay aviso de privacidad y, por eso,
   * tampoco formulario (S21): el componente no pinta nada y quien lo monta deja su respaldo.
   */
  avisoActivo: boolean;
}) {
  const [estado, accion, pendiente] = useActionState(avisameAction, INICIAL);

  if (!avisoActivo) return null;
  if (estado.ok) {
    return (
      <p
        role="status"
        className="mt-3 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave px-4 py-3 text-[13.5px] text-tinta"
      >
        ¡Listo! Te escribimos una sola vez {CUANDO[motivo]}: <b>{nombre}</b>.
      </p>
    );
  }

  return (
    <form
      action={accion}
      aria-label={TEXTO_AVISAME[motivo]}
      className="mt-3 flex flex-col gap-2 rounded-[12px] border border-linea bg-white p-4"
    >
      <input type="hidden" name="tipo" value={TIPO_AVISAME[motivo]} />
      <input type="hidden" name="objetivo" value={objetivoId} />
      <label htmlFor="correo-avisame" className="text-[13px] font-semibold text-tinta">
        {TEXTO_AVISAME[motivo]}
      </label>
      <div className="flex gap-2">
        <input
          id="correo-avisame"
          type="email"
          name="correo"
          required
          maxLength={254}
          autoComplete="email"
          placeholder="tucorreo@ejemplo.com"
          className="min-w-0 flex-1 rounded-[8px] border border-linea bg-white px-3 py-2 text-[13.5px] text-tinta outline-none placeholder:text-gris focus:border-rosa-vivo"
        />
        <button
          type="submit"
          disabled={pendiente}
          className="sk-late shrink-0 rounded-full border border-rosa-vivo bg-rosa-vivo px-5 py-2 text-[12.5px] font-semibold uppercase tracking-[0.06em] text-white transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {pendiente ? "Enviando…" : "Avísame"}
        </button>
      </div>
      {estado.error ? (
        <p role="alert" className="text-[12.5px] text-rojo">
          {estado.error}
        </p>
      ) : null}
      <AvisoSimplificado contexto="avisame" activo={avisoActivo} className="text-[12px] text-gris" />
    </form>
  );
}
