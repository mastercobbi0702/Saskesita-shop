"use client";

import { confirmarOfertasRetrasoAction } from "@/lib/datos/acciones-compensaciones";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";

/**
 * Confirmar propuestas de retraso en bloque (COH-15). Las casillas viven en cada
 * tarjeta (Server Component) y se asocian a este formulario con `form={formId}`.
 */
export function ConfirmarPropuestas({ formId }: { formId: string }) {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ids = new FormData(e.currentTarget).getAll("ids").map(String);
    if (ids.length === 0) return avisar("Marca al menos una propuesta.");
    ejecutar(
      () => confirmarOfertasRetrasoAction(ids),
      `¿Ofrecer ya ${ids.length} propuesta(s) a las clientas? Les llegará un correo para que elijan.`,
    );
  }

  return (
    <form
      id={formId}
      onSubmit={enviar}
      className="mb-5 flex flex-wrap items-center gap-3 rounded-md border border-linea bg-white px-5 py-4"
    >
      <p className="flex-1 text-sm text-gris">
        Marca las propuestas que quieres ofrecer ya. Las demás salen solas a los 3 días hábiles, salvo que antes
        registres la llegada de la pieza.
      </p>
      <button type="submit" disabled={pendiente} className={CLASES.primario}>
        Confirmar las seleccionadas
      </button>
      <MensajesAccion pendiente={pendiente} error={error} />
    </form>
  );
}
