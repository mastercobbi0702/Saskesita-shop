"use client";

import { useState, useSyncExternalStore } from "react";
import {
  confirmarReembolsoLegadoAction,
  registrarCompensacionManualAction,
  type CausaManual,
} from "@/lib/datos/acciones-compensaciones";
import { ETIQUETA_CAUSA, ETIQUETA_OPCION, type OpcionCompensacion } from "@/lib/reembolsos/presentacion";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";

const RESUMEN = `${CLASES.secundario} inline-block cursor-pointer list-none`;

/** Convierte el valor de un datetime-local (hora de quien mira) a ISO. */
function aIso(valor: string): string | null {
  return valor ? new Date(valor).toISOString() : null;
}

/** Un instante ISO como valor de datetime-local, en la hora de quien mira. */
function aLocal(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const sinSuscripcion = () => () => {};

/**
 * Ahora, como `max` de un datetime-local (fechas que ya pasaron; pendiente 3i n.º 3). En el
 * servidor no hay hora de quien mira: devuelve `undefined` y así la hidratación no se desajusta.
 */
export function useAhoraLocal(): string | undefined {
  return useSyncExternalStore(sinSuscripcion, () => aLocal(new Date().toISOString()), () => undefined);
}

/** «Registrar compensación» para Por atender, el sistema anterior y las reclamaciones (A.2). */
export function RegistrarCompensacion({
  pedidoId,
  causas,
  opciones,
  tope,
  devolucionId,
  reclamadoEnInicial,
}: {
  pedidoId: string;
  causas: CausaManual[];
  opciones: OpcionCompensacion[];
  tope: number;
  devolucionId: string | null;
  reclamadoEnInicial: string | null;
}) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const ahora = useAhoraLocal();
  const [causa, setCausa] = useState<CausaManual>(causas[0]);
  const [monto, setMonto] = useState(tope > 0 ? String(tope) : "");
  const [elegidas, setElegidas] = useState<OpcionCompensacion[]>(opciones);
  const [reclamado, setReclamado] = useState(reclamadoEnInicial ? aLocal(reclamadoEnInicial) : "");
  const [nota, setNota] = useState("");
  const pideReclamo = causa === "defecto" || causa === "paqueteria";

  function alternar(o: OpcionCompensacion) {
    setElegidas((prev) => (prev.includes(o) ? prev.filter((x) => x !== o) : [...prev, o]));
  }

  return (
    <details>
      <summary className={RESUMEN}>Registrar compensación</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() =>
            registrarCompensacionManualAction({
              pedidoId,
              causa,
              monto: Number(monto),
              opciones: elegidas,
              nota,
              reclamadoEn: pideReclamo ? aIso(reclamado) : null,
              devolucionId,
            }),
          );
        }}
        className="mt-3 space-y-3"
      >
        {causas.length > 1 ? (
          <label className="block">
            <span className={CLASES.etiqueta}>Motivo de la compensación</span>
            <select value={causa} onChange={(e) => setCausa(e.target.value as CausaManual)} className={CLASES.campo}>
              {causas.map((c) => (
                <option key={c} value={c}>
                  {ETIQUETA_CAUSA[c]}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="block">
          <span className={CLASES.etiqueta}>Monto a compensar (hasta {tope.toFixed(2)})</span>
          <input
            type="number"
            min="0.01"
            max={tope > 0 ? tope : undefined}
            step="0.01"
            inputMode="decimal"
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
            required
            className={`${CLASES.campo} font-mono`}
          />
        </label>
        <fieldset>
          <legend className={CLASES.etiqueta}>La clienta podrá elegir</legend>
          {opciones.map((o) => (
            <label key={o} className="mr-4 inline-flex items-center gap-2 text-sm text-tinta">
              <input
                type="checkbox"
                checked={elegidas.includes(o)}
                onChange={() => alternar(o)}
                className="h-4 w-4 accent-rosa-vivo"
              />
              {ETIQUETA_OPCION[o]}
            </label>
          ))}
        </fieldset>
        {pideReclamo ? (
          <label className="block">
            <span className={CLASES.etiqueta}>Fecha y hora del reclamo de la clienta</span>
            <input
              type="datetime-local"
              value={reclamado}
              max={ahora}
              onChange={(e) => setReclamado(e.target.value)}
              required
              className={CLASES.campo}
            />
          </label>
        ) : null}
        <label className="block">
          <span className={CLASES.etiqueta}>Nota de la compensación</span>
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
        <button type="submit" disabled={pendiente || elegidas.length === 0} className={CLASES.primario}>
          Ofrecer compensación
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}

/** «Ya lo reembolsé por fuera» (sistema anterior): constancia y se quita la marca. */
export function ReembolsoFuera({ pedidoId }: { pedidoId: string }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [referencia, setReferencia] = useState("");
  const [nota, setNota] = useState("");
  return (
    <details>
      <summary className={RESUMEN}>Ya lo reembolsé por fuera</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(
            () => confirmarReembolsoLegadoAction({ pedidoId, referencia, nota }),
            "¿Confirmas que ya le devolviste ese dinero fuera de la tienda web?",
          );
        }}
        className="mt-3 space-y-3"
      >
        <label className="block">
          <span className={CLASES.etiqueta}>Referencia de la devolución</span>
          <input
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            required
            minLength={3}
            maxLength={120}
            className={CLASES.campo}
          />
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Nota: cuándo y cómo se lo devolviste</span>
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
          Confirmar
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}
