"use client";

import { useState } from "react";
import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
import { useAhoraLocal } from "@/app/panel/_componentes/ahora-local";
import { registrarBonificacionPedidoAction } from "@/lib/datos/acciones-compensaciones";
import { pesos } from "@/lib/formato";
import {
  baseBonificacion,
  minimoBonificacion,
  SUPUESTOS_BONIFICACION,
  type DatosBonificacion,
  type SupuestoBonificacion,
} from "@/lib/reembolsos/presentacion";

const RESUMEN = `${CLASES.secundario} inline-block cursor-pointer list-none`;

type Renglon = DatosBonificacion["renglones"][number] & { nombre: string; cancelado_en: string | null };

/**
 * «Registrar bonificación» (B4 T9; C/H5, T&C 9.4 y 13.2, LFPC 92 y 92 Ter, D8): la que la clienta
 * pidió por correo o WhatsApp, como un pago aparte de lo que se le devuelve (0048 §5.3). El monto
 * llega prellenado con el 20 % de lo pagado (o de las piezas marcadas); la BD decide el rango, el rol
 * y la fecha. Desde «Reembolsos y créditos» se llega con el supuesto ya elegido (`?supuesto=`).
 */
export function RegistrarBonificacion({
  pedidoId,
  numero,
  datos,
  supuestoInicial,
}: {
  pedidoId: string;
  numero: string;
  datos: Omit<DatosBonificacion, "renglones"> & { renglones: readonly Renglon[] };
  supuestoInicial: SupuestoBonificacion | null;
}) {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const ahora = useAhoraLocal();
  const [supuesto, setSupuesto] = useState<SupuestoBonificacion | "">(supuestoInicial ?? "");
  const [piezas, setPiezas] = useState<string[]>([]);
  const [monto, setMonto] = useState(() => minimoBonificacion(baseBonificacion(datos, null)).toFixed(2));
  const [reclamado, setReclamado] = useState("");
  const [nota, setNota] = useState("");
  const base = baseBonificacion(datos, piezas);
  const minimo = minimoBonificacion(base);

  /** Marcar o desmarcar una pieza cambia la base: el monto vuelve al nuevo 20 %. */
  function alternar(id: string) {
    const nuevas = piezas.includes(id) ? piezas.filter((p) => p !== id) : [...piezas, id];
    setPiezas(nuevas);
    setMonto(minimoBonificacion(baseBonificacion(datos, nuevas)).toFixed(2));
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!supuesto) {
      avisar("Elige el supuesto de la bonificación.");
      return;
    }
    const cantidad = Number(monto);
    ejecutar(
      () =>
        registrarBonificacionPedidoAction({
          pedidoId,
          supuesto,
          monto: cantidad,
          reclamadoEn: reclamado ? new Date(reclamado).toISOString() : "",
          nota,
          itemIds: piezas,
        }),
      {
        texto: `Se registra una bonificación de ${pesos(cantidad)} en el pedido ${numero} y a la clienta le llega un correo para que elija cómo recibirla. No se descuenta de lo que se le devuelve.`,
        boton: "Sí, registrar",
      },
    );
  }

  return (
    <details open={supuestoInicial !== null}>
      <summary className={RESUMEN}>Registrar bonificación</summary>
      <form onSubmit={enviar} className="mt-3 space-y-3">
        <p className="text-xs text-gris">
          Solo si la clienta la pide (Términos, cláusula 9.4). Es aparte de lo que se le devuelve: no se descuenta.
          Va en dinero; saldo a favor solo si ella lo elige. Respóndele en 3 días hábiles y resuélvela en un máximo
          de 15 días desde que la pidió.
        </p>
        <label className="block">
          <span className={CLASES.etiqueta}>Supuesto</span>
          <select
            value={supuesto}
            onChange={(e) => setSupuesto(e.target.value as SupuestoBonificacion | "")}
            required
            className={CLASES.campo}
          >
            <option value="">Elige el supuesto</option>
            {SUPUESTOS_BONIFICACION.map((s) => (
              <option key={s.valor} value={s.valor}>
                {s.etiqueta}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend className={CLASES.etiqueta}>Solo por algunas piezas (opcional; sin marcar, todo el pedido)</legend>
          {datos.renglones.map((r) => (
            <label key={r.id} className="flex items-center gap-2 text-sm text-tinta">
              <input
                type="checkbox"
                value={r.id}
                checked={piezas.includes(r.id)}
                onChange={() => alternar(r.id)}
                className="h-4 w-4 accent-rosa-vivo"
              />
              {r.nombre} ×{r.cantidad}
              {r.cancelado_en ? " (cancelada)" : ""}
            </label>
          ))}
        </fieldset>
        <label className="block">
          <span className={CLASES.etiqueta}>Monto de la bonificación</span>
          <input
            type="number"
            min="0.01"
            step="0.01"
            inputMode="decimal"
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
            required
            className={`${CLASES.campo} font-mono`}
          />
        </label>
        <p className="text-xs text-gris">
          De {pesos(minimo)} (el 20 %) a {pesos(base)} (lo pagado{piezas.length > 0 ? " por esas piezas" : ""}).
        </p>
        <label className="block">
          <span className={CLASES.etiqueta}>Fecha y hora en que la pidió</span>
          <input
            type="datetime-local"
            value={reclamado}
            max={ahora}
            onChange={(e) => setReclamado(e.target.value)}
            required
            className={CLASES.campo}
          />
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Nota: qué pasó y cómo la pidió</span>
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={2}
            required
            minLength={5}
            maxLength={500}
            className={CLASES.campo}
          />
        </label>
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Registrar bonificación
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}
