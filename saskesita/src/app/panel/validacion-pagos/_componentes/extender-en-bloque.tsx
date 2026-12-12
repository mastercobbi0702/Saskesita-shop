"use client";

import { useState } from "react";
import { textoResumenMasivo } from "@/lib/comprobantes/revision";
import { extenderPlazosMasivoAction } from "@/lib/datos/acciones-revision";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";

/**
 * Extender en bloque (solo administradora; spec §3.6): todos los pagos por
 * transferencia que vencen en las próximas 24 h. Para cuando se pausa la subida
 * o falla el correo. La BD salta los que tienen un comprobante en revisión o ya
 * llegaron al tope de 168 h (D-A y D-C, 2026-11-30); el resultado se muestra
 * antes de la recarga dura.
 */
export function ExtenderEnBloque() {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [abierto, setAbierto] = useState(false);
  const [horas, setHoras] = useState("24");
  const [motivo, setMotivo] = useState("");

  function confirmar() {
    const h = Number(horas);
    if (!Number.isInteger(h) || h < 1 || h > 48) return avisar("Elige entre 1 y 48 horas.");
    if (motivo.trim().length < 5) return avisar("Escribe el motivo (5 caracteres o más).");
    ejecutar(
      async () => {
        const r = await extenderPlazosMasivoAction({ horas: h, motivo });
        if (r.ok) window.alert(textoResumenMasivo(r.datos));
        return r;
      },
      `¿Extender ${h} h todos los pagos por transferencia que vencen en las próximas 24 h? Se saltan los que tienen un comprobante en revisión o ya llegaron al tope de 7 días.`,
    );
  }

  if (!abierto) {
    return (
      <button type="button" className={`${CLASES.secundario} mb-5`} onClick={() => setAbierto(true)}>
        Extender en bloque
      </button>
    );
  }
  return (
    <div className="mb-5 space-y-2 rounded-md border border-linea bg-white p-4">
      <p className={CLASES.titulo}>Extender en bloque</p>
      <label className="block">
        <span className={CLASES.etiqueta}>Horas (1 a 48)</span>
        <input
          type="number"
          min={1}
          max={48}
          value={horas}
          onChange={(e) => setHoras(e.target.value)}
          className={CLASES.campo}
        />
      </label>
      <label className="block">
        <span className={CLASES.etiqueta}>Motivo</span>
        <input value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} className={CLASES.campo} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pendiente} className={CLASES.primario} onClick={confirmar}>
          Confirmar
        </button>
        <button type="button" disabled={pendiente} className={CLASES.secundario} onClick={() => setAbierto(false)}>
          Volver
        </button>
      </div>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}
