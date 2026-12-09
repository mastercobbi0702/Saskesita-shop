"use client";

import { useState, useTransition } from "react";
import {
  ajustarInventarioAction,
  type MotivoAjuste,
} from "@/lib/datos/acciones-admin";
import { pedirConfirmacion } from "../../_componentes/confirmacion";

/**
 * Ajuste rápido de stock de una variante: stepper +/- (delta acumulado) y
 * un selector de motivo. Al guardar llama a `ajustarInventarioAction` y
 * actualiza el stock mostrado con el valor devuelto por el servidor.
 */

const MOTIVOS: { valor: MotivoAjuste; etiqueta: string }[] = [
  { valor: "ajuste", etiqueta: "Ajuste" },
  { valor: "reabasto", etiqueta: "Reabasto" },
  { valor: "merma", etiqueta: "Merma" },
];

const UMBRAL_BAJO = 3;

export function AjusteStock({
  varianteId,
  stockInicial,
}: {
  varianteId: string;
  stockInicial: number;
}) {
  const [stock, setStock] = useState(stockInicial);
  const [delta, setDelta] = useState(0);
  const [motivo, setMotivo] = useState<MotivoAjuste>("ajuste");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pendiente, startTransition] = useTransition();

  // Vista previa del stock resultante (no baja de 0).
  const previa = Math.max(0, stock + delta);
  const bajo = previa <= UMBRAL_BAJO;

  async function guardar() {
    if (delta === 0) return;
    const etiqueta = MOTIVOS.find((m) => m.valor === motivo)?.etiqueta ?? motivo;
    // Spec panel-hoy §4: mover inventario dice qué va a pasar antes de hacerlo.
    const seguir = await pedirConfirmacion({
      texto:
        `El inventario de esta variante pasa de ${stock} a ${previa} pieza(s) (${delta > 0 ? `+${delta}` : delta}, motivo: ${etiqueta.toLowerCase()}). ` +
        "Queda registrado como movimiento.",
      boton: "Sí, ajustar",
    });
    if (!seguir) return;
    setError(null);
    setOk(false);
    startTransition(async () => {
      const res = await ajustarInventarioAction(varianteId, delta, motivo);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setStock(res.stock);
      setDelta(0);
      setOk(true);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setDelta((d) => d - 1)}
          disabled={pendiente}
          className="h-8 w-8 rounded-sm border border-linea bg-white text-tinta hover:border-dorado disabled:opacity-60"
          aria-label="Restar uno"
        >
          −
        </button>
        <span
          className={`min-w-10 text-center font-serif text-lg ${
            bajo ? "text-rojo" : "text-tinta"
          }`}
        >
          {previa}
        </span>
        <button
          type="button"
          onClick={() => setDelta((d) => d + 1)}
          disabled={pendiente}
          className="h-8 w-8 rounded-sm border border-linea bg-white text-tinta hover:border-dorado disabled:opacity-60"
          aria-label="Sumar uno"
        >
          +
        </button>
        {delta !== 0 ? (
          <span className="text-xs text-gris">
            ({delta > 0 ? `+${delta}` : delta})
          </span>
        ) : null}
      </div>

      <label className="flex items-center gap-2 text-xs text-gris">
        Motivo:
        <select
          value={motivo}
          onChange={(e) => setMotivo(e.target.value as MotivoAjuste)}
          disabled={pendiente}
          className="rounded-sm border border-linea bg-white px-2 py-1 text-xs text-tinta"
        >
          {MOTIVOS.map((m) => (
            <option key={m.valor} value={m.valor}>
              {m.etiqueta}
            </option>
          ))}
        </select>
      </label>

      <button
        type="button"
        onClick={guardar}
        disabled={pendiente || delta === 0}
        className="rounded-sm border border-rosa-vivo bg-rosa-vivo px-4 py-1.5 text-xs text-white transition-colors hover:bg-rosa-vivo/90 disabled:opacity-50"
      >
        {pendiente ? "Guardando…" : "Guardar"}
      </button>

      {ok ? (
        <span role="status" className="text-xs text-verde">
          ✓ Guardado
        </span>
      ) : null}
      {error ? (
        <span role="alert" className="text-xs text-rojo">
          {error}
        </span>
      ) : null}
    </div>
  );
}
