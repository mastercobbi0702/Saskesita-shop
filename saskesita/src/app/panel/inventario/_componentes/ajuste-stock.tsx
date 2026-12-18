"use client";

import { useState, useTransition } from "react";
import {
  ajustarInventarioAction,
  type MotivoAjuste,
} from "@/lib/datos/acciones-admin";
import { conFallo, mensajeDeError } from "@/lib/errores/codigos";
import { pedirConfirmacion } from "../../_componentes/confirmacion";

/**
 * Ajuste rápido de stock de una variante: stepper +/- (delta acumulado), motivo
 * y nota. Al guardar llama a `ajustarInventarioAction` y actualiza el stock
 * mostrado con el valor devuelto por el servidor.
 *
 * Sin recorte (0048 §2): si el resultado quedaría por debajo de 0 o de lo
 * apartado, o el signo no va con el motivo, Guardar se deshabilita y se dice
 * por qué; si aun así el servidor lo rechaza (otra venta en medio), se muestra
 * su mensaje.
 */

const MOTIVOS: { valor: MotivoAjuste; etiqueta: string }[] = [
  { valor: "ajuste", etiqueta: "Ajuste" },
  { valor: "reabasto", etiqueta: "Reabasto" },
  { valor: "merma", etiqueta: "Merma" },
  { valor: "venta_bazar", etiqueta: "Venta en bazar" },
];

const UMBRAL_BAJO = 3;

/** Lo mismo que revisa `ajustar_inventario` antes de tocar nada; null si se puede guardar. */
function problemaDelAjuste(
  delta: number,
  motivo: MotivoAjuste,
  previa: number,
  apartadas: number,
): string | null {
  if (delta === 0) return null;
  if (
    (motivo === "reabasto" && delta < 0) ||
    ((motivo === "merma" || motivo === "venta_bazar") && delta > 0)
  ) {
    return mensajeDeError("DELTA_INVALIDO");
  }
  if (previa < 0) return mensajeDeError("STOCK_INSUFICIENTE");
  if (previa < apartadas) return mensajeDeError("STOCK_APARTADO");
  return null;
}

export function AjusteStock({
  varianteId,
  stockInicial,
  apartadas,
}: {
  varianteId: string;
  stockInicial: number;
  /** Piezas apartadas en pedidos abiertos: el ajuste no puede dejar menos. */
  apartadas: number;
}) {
  const [stock, setStock] = useState(stockInicial);
  const [delta, setDelta] = useState(0);
  const [motivo, setMotivo] = useState<MotivoAjuste>("ajuste");
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pendiente, startTransition] = useTransition();

  // Vista previa del stock resultante, sin recortar.
  const previa = stock + delta;
  const bajo = previa <= UMBRAL_BAJO;
  const problema = problemaDelAjuste(delta, motivo, previa, apartadas);
  const aviso = problema ?? error;

  function cambiar(accion: () => void) {
    accion();
    setError(null);
    setOk(false);
  }

  async function guardar() {
    if (delta === 0 || problema) return;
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
      const res = await conFallo(
        ajustarInventarioAction(varianteId, delta, motivo, nota.trim() || undefined),
      );
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setStock(res.stock);
      setDelta(0);
      setNota("");
      setOk(true);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => cambiar(() => setDelta((d) => d - 1))}
          disabled={pendiente}
          className="h-8 w-8 rounded-sm border border-linea bg-white text-tinta hover:border-dorado disabled:opacity-60"
          aria-label="Restar uno"
        >
          −
        </button>
        <output
          aria-label="Stock resultante"
          className={`min-w-10 text-center font-serif text-lg ${
            bajo ? "text-rojo" : "text-tinta"
          }`}
        >
          {previa}
        </output>
        <button
          type="button"
          onClick={() => cambiar(() => setDelta((d) => d + 1))}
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
          onChange={(e) => cambiar(() => setMotivo(e.target.value as MotivoAjuste))}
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

      <label className="flex items-center gap-2 text-xs text-gris">
        Nota:
        <input
          type="text"
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          disabled={pendiente}
          maxLength={300}
          placeholder="Opcional"
          className="w-44 rounded-sm border border-linea bg-white px-2 py-1 text-xs text-tinta"
        />
      </label>

      <button
        type="button"
        onClick={guardar}
        disabled={pendiente || delta === 0 || problema !== null}
        className="rounded-sm border border-rosa-vivo bg-rosa-vivo px-4 py-1.5 text-xs text-white transition-colors hover:bg-rosa-vivo/90 disabled:opacity-50"
      >
        {pendiente ? "Guardando…" : "Guardar"}
      </button>

      {ok ? (
        <span role="status" className="text-xs text-verde">
          ✓ Guardado
        </span>
      ) : null}
      {aviso ? (
        <span role="alert" className="text-xs text-rojo">
          {aviso}
        </span>
      ) : null}
    </div>
  );
}
