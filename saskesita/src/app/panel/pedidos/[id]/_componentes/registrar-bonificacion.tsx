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

/** Un id por pieza, en el orden de los renglones (así lo espera registrar_bonificacion_pedido). */
function idsDePiezas(renglones: readonly Renglon[], piezas: Record<string, number>): string[] {
  return renglones.flatMap((r) => Array.from({ length: piezas[r.id] ?? 0 }, () => r.id));
}

/** Cuántas de un renglón, de 1 a su cantidad (vacío o inválido: 1). */
function topar(r: Renglon, valor: string): number {
  return Math.min(Math.max(Math.trunc(Number(valor)) || 1, 1), Number(r.cantidad));
}

/**
 * «Registrar bonificación» (B4 T9; C/H5, T&C 9.4 y 13.2, LFPC 92 y 92 Ter, D8): la que la clienta
 * pidió por correo o WhatsApp, como un pago aparte de lo que se le devuelve (0048 §5.3). El monto
 * llega prellenado con el 20 % de lo pagado (o de las piezas marcadas); la BD decide el rango, el rol
 * y la fecha. Desde «Reembolsos y créditos» se llega con el supuesto ya elegido (`?supuesto=`).
 * B4-bis T16: en un renglón de varias piezas se elige cuántas (a la BD va un id por pieza); la fecha
 * del reclamo lleva segundos; y si ese reclamo ya estaba registrado lo dice con su monto.
 * B4-bis T17: al registrarla, la recarga anuncia lo que se hizo (AvisoTrasRecarga del detalle) y
 * vuelve al pedido sin `?supuesto=…#bonificacion`, para que el formulario no se abra otra vez.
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
  /** Cuántas piezas de cada renglón (sin la clave: el renglón no está marcado). */
  const [piezas, setPiezas] = useState<Record<string, number>>({});
  /** B4-bis T18b: lo que se está escribiendo en «¿Cuántas?», sin topar hasta salir del campo. */
  const [crudo, setCrudo] = useState<Record<string, string>>({});
  const [monto, setMonto] = useState(() => minimoBonificacion(baseBonificacion(datos, null)).toFixed(2));
  const [reclamado, setReclamado] = useState("");
  const [nota, setNota] = useState("");
  const ids = idsDePiezas(datos.renglones, piezas);
  const base = baseBonificacion(datos, ids);
  const minimo = minimoBonificacion(base);

  /** Cambiar las piezas cambia la base: el monto vuelve al nuevo 20 %. */
  function elegir(nuevas: Record<string, number>) {
    setPiezas(nuevas);
    setMonto(minimoBonificacion(baseBonificacion(datos, idsDePiezas(datos.renglones, nuevas))).toFixed(2));
  }

  /** Marcar un renglón elige todas sus piezas; desmarcarlo, ninguna. */
  function alternar(r: Renglon) {
    const { [r.id]: marcado, ...resto } = piezas;
    const { [r.id]: _escrito, ...sinEscrito } = crudo;
    setCrudo(sinEscrito);
    elegir(marcado ? resto : { ...resto, [r.id]: Number(r.cantidad) });
  }

  /** Cuántas de un renglón ya marcado, al salir del campo: de 1 a su cantidad. */
  function cuantas(r: Renglon) {
    if (!(r.id in crudo)) return;
    const { [r.id]: valor, ...resto } = crudo;
    setCrudo(resto);
    elegir({ ...piezas, [r.id]: topar(r, valor) });
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!supuesto) {
      avisar("Elige el supuesto de la bonificación.");
      return;
    }
    let cantidad = Number(monto);
    // B4-bis T18b: lo que siga escrito sin salir del campo (enviar con Enter) va ya topado.
    // B5 T13 (4): y, como al salir del campo, si cambia las piezas el monto vuelve al 20 % de la base
    // nueva (antes se mandaba el de las piezas de antes y la BD respondía BONIFICACION_FUERA_DE_RANGO).
    const escritos = datos.renglones.filter((r) => r.id in crudo);
    const nuevas = { ...piezas, ...Object.fromEntries(escritos.map((r) => [r.id, topar(r, crudo[r.id])])) };
    if (escritos.length > 0) {
      setCrudo({});
      if (escritos.some((r) => nuevas[r.id] !== piezas[r.id])) {
        elegir(nuevas);
        cantidad = Number(minimoBonificacion(baseBonificacion(datos, idsDePiezas(datos.renglones, nuevas))).toFixed(2));
      }
    }
    const itemIds = idsDePiezas(datos.renglones, nuevas);
    ejecutar(
      async () => {
        const r = await registrarBonificacionPedidoAction({
          pedidoId,
          supuesto,
          monto: cantidad,
          reclamadoEn: reclamado ? new Date(reclamado).toISOString() : "",
          nota,
          itemIds,
        });
        // B4-bis T16 (n.º 5): ese reclamo (supuesto, fecha y hora) ya estaba: no nació otra; se dice cuál.
        if (r.ok && r.datos.ya_registrada)
          return {
            ok: false,
            error: `Ya estaba registrada una bonificación de ${pesos(Number(r.datos.monto ?? 0))} por ese reclamo (mismo supuesto, fecha y hora): no se registró otra.`,
          };
        // B4-bis T17: la recarga que sigue (useAccionPanel) vuelve al pedido sin el supuesto ni el ancla.
        if (r.ok) window.history.replaceState(null, "", window.location.pathname);
        return r;
      },
      {
        texto: `Se registra una bonificación de ${pesos(cantidad)} en el pedido ${numero} y a la clienta le llega un correo para que elija cómo recibirla. No se descuenta de lo que se le devuelve.`,
        boton: "Sí, registrar",
      },
      `Se registró una bonificación de ${pesos(cantidad)} en el pedido ${numero}. A la clienta le llega un correo para que elija cómo recibirla.`,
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
            <div key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <label className="flex items-center gap-2 text-sm text-tinta">
                <input
                  type="checkbox"
                  value={r.id}
                  checked={r.id in piezas}
                  onChange={() => alternar(r)}
                  className="h-4 w-4 accent-rosa-vivo"
                />
                {r.nombre} ×{r.cantidad}
                {r.cancelado_en ? " (cancelada)" : ""}
              </label>
              {r.id in piezas && Number(r.cantidad) > 1 ? (
                <label className="flex items-center gap-2 text-xs text-gris">
                  ¿Cuántas?
                  <input
                    type="number"
                    name={`piezas-${r.id}`}
                    aria-label={`¿Cuántas de ${r.nombre}?`}
                    min={1}
                    max={Number(r.cantidad)}
                    step={1}
                    inputMode="numeric"
                    value={r.id in crudo ? crudo[r.id] : piezas[r.id]}
                    onChange={(e) => setCrudo({ ...crudo, [r.id]: e.target.value })}
                    onBlur={() => cuantas(r)}
                    className={`${CLASES.campo} w-20 font-mono`}
                  />
                </label>
              ) : null}
            </div>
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
          De {pesos(minimo)} (el 20 %) a {pesos(base)} (lo pagado{ids.length > 0 ? " por esas piezas" : ""}).
        </p>
        <label className="block">
          <span className={CLASES.etiqueta}>Fecha y hora en que la pidió</span>
          <input
            type="datetime-local"
            step={1}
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
