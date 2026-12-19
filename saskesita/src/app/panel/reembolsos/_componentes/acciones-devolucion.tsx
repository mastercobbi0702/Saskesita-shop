"use client";

import { useRef, useState } from "react";
import { PUNTOS_ENTREGA_ACAPULCO } from "@/lib/constantes";
import {
  marcarDevolucionEnviadaAction,
  marcarDevolucionRecibidaAction,
  prepararFotoDevolucionAction,
  recibirConDescuentoAction,
  rechazarDevolucionAction,
  reponerPiezaAction,
} from "@/lib/datos/acciones-devoluciones";
import { PAQUETERIAS } from "@/lib/envios";
import { mensajeDeError } from "@/lib/errores/codigos";
import { pesos } from "@/lib/formato";
import {
  MOTIVOS_RECHAZO_DEVOLUCION,
  topeDescuentoDano,
  type MotivoRechazoDevolucion,
} from "@/lib/reembolsos/presentacion";
import { nombrePaqueteria } from "@/lib/rastreo";
import { createClient } from "@/lib/supabase/client";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";
import { useAhoraLocal } from "../../_componentes/ahora-local";

type Ids = { devolucionId: string; pedidoId: string };

const RESUMEN = `${CLASES.secundario} inline-block cursor-pointer list-none`;

export function MarcarEnviada({ devolucionId, pedidoId }: Ids) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const ahora = useAhoraLocal();
  const [guia, setGuia] = useState("");
  const [enviadoEn, setEnviadoEn] = useState("");
  return (
    <details>
      <summary className={RESUMEN}>Registrar que la mandó</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() =>
            marcarDevolucionEnviadaAction({
              devolucionId,
              pedidoId,
              guia,
              enviadoEn: new Date(enviadoEn).toISOString(),
            }),
          );
        }}
        className="mt-3 space-y-3"
      >
        <label className="block">
          <span className={CLASES.etiqueta}>Guía de regreso (opcional)</span>
          <input
            value={guia}
            onChange={(e) => setGuia(e.target.value)}
            maxLength={120}
            className={`${CLASES.campo} font-mono`}
          />
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Fecha y hora en que la entregó a la paquetería</span>
          <input
            type="datetime-local"
            value={enviadoEn}
            max={ahora}
            onChange={(e) => setEnviadoEn(e.target.value)}
            required
            className={CLASES.campo}
          />
        </label>
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Guardar envío
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}

/** `cancela`: «Marcar recibida» cancela el pedido (la regla de marcar_devolucion_recibida, calculada en el servidor). */
export function MarcarRecibida({
  devolucionId,
  pedidoId,
  esRevocacion,
  cancela,
}: Ids & { esRevocacion: boolean; cancela: boolean }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [punto, setPunto] = useState("");
  const [nota, setNota] = useState("");
  return (
    <details>
      <summary className={RESUMEN}>Devolución recibida</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(
            () => marcarDevolucionRecibidaAction({ devolucionId, pedidoId, nota, puntoEntrega: punto || null }),
            !esRevocacion
              ? undefined
              : cancela
                ? "Las piezas regresan al inventario, se cancela el pedido y nace el reembolso de lo pagado, menos lo que no se devuelve (el envío extra ya usado y, si las reglas legales lo piden, el envío). ¿Seguir?"
                : "Esas piezas regresan al inventario y nace el reembolso por el valor de esas piezas, sin envío. ¿Seguir?",
          );
        }}
        className="mt-3 space-y-3"
      >
        <label className="block">
          <span className={CLASES.etiqueta}>¿Cómo llegó?</span>
          <select value={punto} onChange={(e) => setPunto(e.target.value)} className={CLASES.campo}>
            <option value="">Por paquetería</option>
            {PUNTOS_ENTREGA_ACAPULCO.map((p) => (
              <option key={p} value={p}>
                En persona en {p}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Nota de la recepción</span>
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
        <button type="submit" disabled={pendiente} className={CLASES.aprobar}>
          Marcar recibida
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}

/** Lo que se anuncia tras la recarga: cuánto queda por devolver (la RPC lo responde). */
function avisoCompensacion(r: { ok: boolean; datos?: unknown }): string {
  const monto = Number((r.datos as { monto_compensacion?: unknown } | undefined)?.monto_compensacion);
  return monto > 0
    ? `Devolución recibida con el descuento. Compensación por ${pesos(monto)}.`
    : "Devolución recibida con el descuento; no queda nada por devolver.";
}

/**
 * B4 T5 (C/H3; T&C 8.4 y 8.5): «Recibir con descuento por daño». Solo la administradora (la
 * página ya lo exige) y solo en una revocación. De 1 a 4 fotos (D4), el monto con su tope a la
 * vista (D1: el % de la configuración sobre lo pagado por esas piezas), el motivo que lee la
 * clienta y si la pieza se puede volver a vender (D6). La BD tiene la última palabra del tope.
 */
export function RecibirConDescuento({
  devolucionId,
  pedidoId,
  valor,
  pct,
}: Ids & { valor: number; pct: number }) {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const archivo = useRef<HTMLInputElement>(null);
  const [monto, setMonto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [reingresar, setReingresar] = useState(false);
  const [punto, setPunto] = useState("");
  const tope = topeDescuentoDano(valor, pct);
  const ayuda = `tope-${devolucionId}`;

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    const fotos = Array.from(archivo.current?.files ?? []);
    if (fotos.length < 1 || fotos.length > 4) return avisar(mensajeDeError("FOTOS_REQUERIDAS"));
    const descuento = Number(monto);
    ejecutar(
      async () => {
        const rutas: string[] = [];
        // shortcut: si falla una subida a media lista, las fotos ya subidas quedan en el bucket privado
        // (sin devolución que las use); la purga de evidencias va con B6.
        for (const f of fotos) {
          const prep = await prepararFotoDevolucionAction({ devolucionId, mime: f.type, tamano: f.size });
          if (!prep.ok) return prep;
          const subida = await createClient()
            .storage.from("devoluciones")
            .uploadToSignedUrl(prep.datos.ruta, prep.datos.token, f, { contentType: f.type });
          if (subida.error) return { ok: false, error: "No se pudo subir una foto. Inténtalo de nuevo." };
          rutas.push(prep.datos.ruta);
        }
        return recibirConDescuentoAction({
          devolucionId,
          pedidoId,
          descuento,
          motivo,
          fotos: rutas,
          puntoEntrega: punto || null,
          reingresar,
        });
      },
      {
        titulo: "¿Recibir con descuento por daño?",
        texto:
          `Se descuentan ${pesos(descuento)} por daño y nace el reembolso del resto. A la clienta le llega un correo ` +
          `con el motivo y las fotos. ${reingresar ? "La pieza vuelve al inventario." : "La pieza no vuelve al inventario: queda como merma."}`,
        boton: "Sí, recibir con descuento",
      },
      avisoCompensacion,
    );
  }

  return (
    <details>
      <summary className={RESUMEN}>Recibir con descuento por daño</summary>
      <form onSubmit={enviar} className="mt-3 space-y-3">
        <p className="text-xs text-gris">
          Solo se descuenta el daño que se puede demostrar con fotos; la clienta las recibe por correo.
        </p>
        <label className="block">
          <span className={CLASES.etiqueta}>Fotos del daño (de 1 a 4; PNG, JPG o WEBP de hasta 4 MB)</span>
          <input
            ref={archivo}
            type="file"
            multiple
            required
            accept="image/png,image/jpeg,image/webp"
            className="block w-full text-xs text-gris"
          />
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Descuento por el daño (pesos)</span>
          <input
            type="number"
            min="0.01"
            step="0.01"
            inputMode="decimal"
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
            required
            aria-describedby={ayuda}
            className={`${CLASES.campo} font-mono`}
          />
          <span id={ayuda} className="mt-1 block text-xs text-gris">
            Tope: {pesos(tope)} ({pct} % de {pesos(valor)}, lo pagado por esas piezas).
          </span>
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Motivo del descuento (lo lee la clienta)</span>
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={2}
            required
            minLength={10}
            maxLength={300}
            className={CLASES.campo}
          />
        </label>
        <label className="flex items-start gap-2 text-sm text-tinta">
          <input
            type="checkbox"
            checked={reingresar}
            onChange={(e) => setReingresar(e.target.checked)}
            className="mt-1 h-4 w-4 accent-rosa-vivo"
          />
          <span>La pieza se puede volver a vender</span>
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>¿Cómo llegó?</span>
          <select value={punto} onChange={(e) => setPunto(e.target.value)} className={CLASES.campo}>
            <option value="">Por paquetería</option>
            {PUNTOS_ENTREGA_ACAPULCO.map((p) => (
              <option key={p} value={p}>
                En persona en {p}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={pendiente} className={CLASES.aprobar}>
          Recibir con descuento
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}

/**
 * B4 T6 (C/H3; T&C 8.4, D2, D3): una revocación se rechaza solo si llegó incompleta o sin su
 * empaque (la pieza usada va por «Recibir con descuento por daño»); una reclamación, solo «no
 * procede», con la explicación que la clienta lee en el correo. Regresar las piezas lo paga la tienda.
 */
export function RechazarDevolucion({ devolucionId, pedidoId, esRevocacion }: Ids & { esRevocacion: boolean }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const motivos = MOTIVOS_RECHAZO_DEVOLUCION[esRevocacion ? "revocacion" : "reclamacion"];
  const [motivo, setMotivo] = useState<MotivoRechazoDevolucion>(motivos[0].valor);
  const [nota, setNota] = useState("");
  return (
    <details>
      <summary className={RESUMEN}>Rechazar</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(
            () => rechazarDevolucionAction({ devolucionId, pedidoId, motivo, nota }),
            esRevocacion
              ? "A la clienta le llega un correo con el motivo. Le escribes por WhatsApp para regresarle sus piezas; la tienda paga ese envío. ¿Rechazar la devolución?"
              : "A la clienta le llega un correo con tu explicación. Si ya mandó sus piezas, le escribes por WhatsApp para regresárselas; la tienda paga ese envío. ¿Rechazar la reclamación?",
          );
        }}
        className="mt-3 space-y-3"
      >
        <label className="block">
          <span className={CLASES.etiqueta}>Motivo del rechazo</span>
          <select
            value={motivo}
            onChange={(e) => setMotivo(e.target.value as MotivoRechazoDevolucion)}
            className={CLASES.campo}
          >
            {motivos.map((m) => (
              <option key={m.valor} value={m.valor}>
                {m.etiqueta}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>
            {/* B4 T6: en una revocación el correo lleva solo el motivo de la lista, no esta nota. */}
            {esRevocacion ? "Nota interna (la clienta no la ve)" : "Por qué no procede (la lee la clienta en el correo)"}
          </span>
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={2}
            required
            minLength={esRevocacion ? 5 : 10}
            maxLength={esRevocacion ? 500 : 300}
            className={CLASES.campo}
          />
        </label>
        <button type="submit" disabled={pendiente} className={CLASES.peligro}>
          {/* B4-bis T17: una reclamación no es una devolución. */}
          {esRevocacion ? "Rechazar devolución" : "Rechazar reclamación"}
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}

/** Paquetería y guía de la pieza nueva: opcionales al reponer, obligatorias al agregarlas después. */
function CamposGuia({
  paqueteria,
  setPaqueteria,
  guia,
  setGuia,
  requerida,
}: {
  paqueteria: string;
  setPaqueteria: (v: string) => void;
  guia: string;
  setGuia: (v: string) => void;
  requerida: boolean;
}) {
  return (
    <>
      <label className="block">
        <span className={CLASES.etiqueta}>Paquetería{requerida ? "" : " (opcional)"}</span>
        <select
          value={paqueteria}
          onChange={(e) => setPaqueteria(e.target.value)}
          required={requerida}
          className={CLASES.campo}
        >
          <option value="">{requerida ? "Elige la paquetería" : "Todavía no sale"}</option>
          {PAQUETERIAS.map((p) => (
            <option key={p} value={p}>
              {nombrePaqueteria(p)}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={CLASES.etiqueta}>Guía de la pieza nueva{requerida ? "" : " (opcional; puedes agregarla después)"}</span>
        <input
          value={guia}
          onChange={(e) => setGuia(e.target.value)}
          required={requerida}
          minLength={3}
          maxLength={60}
          className={`${CLASES.campo} font-mono`}
        />
      </label>
    </>
  );
}

/**
 * B4-bis T18 (T&C 7.3, Política 5.1 y la Ayuda): en vez del reembolso, la tienda le manda otra
 * pieza. Sale del inventario (la misma variante de cada renglón), no se mueve dinero, el envío lo
 * paga la tienda y a la clienta le llega «Te enviamos otra pieza». La bonificación de la 9.4 sigue
 * aparte. Sin pieza disponible, el panel lo dice: hay que ofrecer el reembolso.
 */
export function ReponerPieza({
  devolucionId,
  pedidoId,
  renglones,
}: Ids & { renglones: { id: string; descripcion: string; cantidad: number; inicial: number }[] }) {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  // B4-bis T18b: cada renglón arranca en lo que dice piezasAReponer (1, o 0 si nombra varias), no en todas.
  const [cantidades, setCantidades] = useState<Record<string, number>>(() =>
    Object.fromEntries(renglones.map((r) => [r.id, r.inicial])),
  );
  const [paqueteria, setPaqueteria] = useState("");
  const [guia, setGuia] = useState("");
  const piezas = renglones
    .map((r) => ({ itemId: r.id, cantidad: cantidades[r.id] ?? 0 }))
    .filter((p) => p.cantidad > 0);
  const total = piezas.reduce((s, p) => s + p.cantidad, 0);
  return (
    <details>
      <summary className={RESUMEN}>Reponer la pieza</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (total === 0) {
            avisar(mensajeDeError("PIEZAS_REPOSICION_INVALIDAS"));
            return;
          }
          ejecutar(
            () => reponerPiezaAction({ devolucionId, pedidoId, piezas, guia, paqueteria: paqueteria || null }),
            `Sale${total === 1 ? "" : "n"} del inventario ${total} pieza${total === 1 ? "" : "s"} para mandársela${total === 1 ? "" : "s"} a la clienta. No se mueve dinero y el envío lo paga la tienda. Le llega el correo «Te enviamos otra pieza». ¿Seguir?`,
            "Registramos la reposición: la pieza salió del inventario y la clienta recibe el aviso.",
          );
        }}
        className="mt-3 space-y-3"
      >
        <fieldset className="space-y-2">
          <legend className={CLASES.etiqueta}>Piezas que le mandas</legend>
          {renglones.map((r) => (
            <label key={r.id} className="flex items-center justify-between gap-3 text-sm text-tinta">
              <span>
                {r.descripcion} <span className="text-gris">(compró {r.cantidad})</span>
              </span>
              <input
                type="number"
                min={0}
                max={r.cantidad}
                step={1}
                value={cantidades[r.id] ?? 0}
                onChange={(e) => setCantidades((c) => ({ ...c, [r.id]: Number(e.target.value) }))}
                aria-label={`Piezas de ${r.descripcion}`}
                className={`${CLASES.campo} w-20`}
              />
            </label>
          ))}
        </fieldset>
        <CamposGuia
          paqueteria={paqueteria}
          setPaqueteria={setPaqueteria}
          guia={guia}
          setGuia={setGuia}
          requerida={false}
        />
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Registrar la reposición
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}

/** B4-bis T18: la guía de una reposición que salió sin ella; a la clienta le llega con la guía. */
export function GuiaReposicion({ devolucionId, pedidoId }: Ids) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [paqueteria, setPaqueteria] = useState("");
  const [guia, setGuia] = useState("");
  return (
    <details>
      <summary className={RESUMEN}>Agregar la guía de la reposición</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(
            () => reponerPiezaAction({ devolucionId, pedidoId, piezas: [], guia, paqueteria: paqueteria || null }),
            undefined,
            "Guardamos la guía: a la clienta le llega con su rastreo.",
          );
        }}
        className="mt-3 space-y-3"
      >
        <CamposGuia paqueteria={paqueteria} setPaqueteria={setPaqueteria} guia={guia} setGuia={setGuia} requerida />
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Guardar la guía
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}
