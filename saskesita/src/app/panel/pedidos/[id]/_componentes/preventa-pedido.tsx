"use client";

import { useId, useState } from "react";
import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
import { useAhoraLocal } from "@/app/panel/_componentes/ahora-local";
import { ElegirMensaje } from "@/app/panel/_componentes/elegir-mensaje";
import { ETIQUETA_CANCELACION_PREVENTA } from "@/lib/avisos/cancelacion-panel";
import { notaDeMensaje } from "@/lib/chat/reglas";
import type { MensajeConstancia } from "@/lib/chat/tipos";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import type { MedioConstancia } from "@/lib/datos/acciones-cancelacion";
import {
  cancelarPreventaAction,
  enviarLoDeExistenciaAction,
  marcarExistenciaEntregadaAction,
  registrarLlegadaAction,
  registrarPedidoExistenciaAction,
} from "@/lib/datos/acciones-preventa";
import type { RenglonDetalle, ResumenPreventa } from "@/lib/datos/pedido-detalle-admin";
import { PAQUETERIAS } from "@/lib/envios";
import type { EstadoPedido, Paqueteria } from "@/types/database";

// Los cuatro valores de pedido_items.cancelacion_causa (mapa §3.1.1).
const CAUSA: Record<string, string> = {
  proveedor: "el proveedor la canceló",
  retraso: "retraso de más de 90 días",
  no_liquidado: "no se liquidó el saldo a tiempo",
  revocacion: "la clienta la canceló",
};

const PAQUETERIA: Record<Paqueteria, string> = { estafeta: "Estafeta", fedex: "FedEx", correos: "Correos de México" };

/** Fecha «AAAA-MM-DD» legible; zona fija para que el servidor y el navegador pinten lo mismo. */
function fechaCorta(d: string): string {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function estadoRenglon(r: RenglonDetalle): string {
  if (r.cancelado_en) return `Cancelado · ${CAUSA[r.cancelacion_causa ?? ""] ?? r.cancelacion_causa ?? "sin causa"}`;
  if (r.llegada_registrada_en) return `Llegó el ${fechaHoraPanel(r.llegada_registrada_en)}`;
  return r.llegada_prometida ? `Llega aprox. el ${fechaCorta(r.llegada_prometida)}` : "Sin fecha de llegada";
}

/**
 * Preventa del pedido (spec §8.4, §9; A.1.1): llegada por renglón (también con
 * saldo 0, solo en preventa_anticipo), «Cancelar preventa (proveedor / retraso)»
 * (solo administradora) y lo de existencia de un carrito mixto atrasado: la
 * clienta lo pide, paga el envío extra (decisión 7) y sale con su guía.
 * B4 T10 (C/H8; D12): ya enviado y con el pedido esperando la preventa, «Lo de
 * existencia ya se entregó» fija desde cuándo corren sus 5 días hábiles para
 * devolver esas piezas (si ella no tocó «Ya las recibí» en «Mi pedido»).
 */
export function PreventaPedido({
  pedidoId,
  estado,
  esAdministradora,
  resumen,
  existencia,
  paqueteria,
  paraConstancia = [],
}: {
  pedidoId: string;
  estado: EstadoPedido;
  esAdministradora: boolean;
  resumen: ResumenPreventa;
  existencia: {
    listaEn: string | null;
    enviadaEn: string | null;
    guia: string | null;
    cargoPendiente: boolean;
    /** B4 T10: cuándo la recibió la clienta («Ya las recibí» o la marca del panel). */
    entregadaEn?: string | null;
  };
  paqueteria: Paqueteria | null;
  /** P6 (diseño 17.6): los mensajes de la clienta que sirven de constancia; con alguno, «Por mensaje» va primero. */
  paraConstancia?: MensajeConstancia[];
}) {
  const id = useId();
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [marcados, setMarcados] = useState<string[]>([]);
  const [cancelando, setCancelando] = useState(false);
  const [causa, setCausa] = useState<"proveedor" | "retraso">("proveedor");
  const [notaInterna, setNotaInterna] = useState("");
  const [medio, setMedio] = useState<"chat" | "whatsapp" | "correo">(paraConstancia.length > 0 ? "chat" : "whatsapp");
  const [elegido, setElegido] = useState<MensajeConstancia | null>(null);
  const [cuando, setCuando] = useState("");
  const [nota, setNota] = useState("");
  const [paq, setPaq] = useState<Paqueteria>(paqueteria ?? "estafeta");
  const [guia, setGuia] = useState("");
  const ahora = useAhoraLocal();

  const abierto = estado !== "cancelado" && estado !== "entregado";
  // B4 T10: el pedido sigue esperando la preventa (el criterio de la BD, 0048 §4.5).
  const esperaPreventa = ["preventa_anticipo", "por_validar", "pagado", "en_preparacion"].includes(estado);
  const porLlegar = new Set(resumen.porLlegar.map((r) => r.id));
  const campo = (sufijo: string) => `${id}-${sufijo}`;

  function marcar(renglon: string, si: boolean) {
    // Con `checked` (no un toggle): si la casilla se marcó antes de hidratar, el estado se alinea.
    setMarcados((m) => (si ? [...m.filter((x) => x !== renglon), renglon] : m.filter((x) => x !== renglon)));
  }

  function conMarcados(accion: () => void) {
    if (marcados.length === 0) {
      avisar("Marca al menos un renglón.");
      return;
    }
    accion();
  }

  return (
    // id="preventa": «Cancelar pedido» enlaza aquí cuando el proveedor canceló (B4 T3).
    <section id="preventa" aria-labelledby={campo("titulo")} className="rounded-md border border-linea bg-white p-6">
      <h2 id={campo("titulo")} className="mb-4 font-serif text-lg text-tinta">
        Preventa
      </h2>

      <ul className="divide-y divide-linea text-sm">
        {resumen.preventa.map((r) => {
          const marcable = abierto && porLlegar.has(r.id);
          const nombre = `${r.producto_nombre}${r.variante_desc ? ` · ${r.variante_desc}` : ""} ×${r.cantidad}`;
          return (
            <li key={r.id} className="flex items-start gap-3 py-2">
              {marcable ? (
                <input
                  id={campo(r.id)}
                  type="checkbox"
                  value={r.id}
                  checked={marcados.includes(r.id)}
                  onChange={(e) => marcar(r.id, e.target.checked)}
                  className="mt-1"
                />
              ) : null}
              <div className="flex-1">
                {/* Sin casilla (pedido cerrado o renglón ya resuelto) no hay control al que apunte un label. */}
                {marcable ? (
                  <label htmlFor={campo(r.id)} className="text-tinta">
                    {nombre}
                  </label>
                ) : (
                  <span className="text-tinta">{nombre}</span>
                )}
                <p className="text-xs text-gris">
                  {estadoRenglon(r)}
                  {r.saldo_monto === 0 ? " · pagado al 100 %" : ""}
                </p>
              </div>
            </li>
          );
        })}
      </ul>

      {abierto && resumen.porLlegar.length > 0 ? (
        <div className="mt-4 space-y-3 border-t border-linea pt-4">
          <div className="flex flex-wrap gap-2">
            {estado === "preventa_anticipo" ? (
              <button
                type="button"
                disabled={pendiente}
                className={CLASES.primario}
                onClick={() =>
                  conMarcados(() =>
                    ejecutar(() => registrarLlegadaAction(pedidoId, marcados), {
                      texto:
                        `Se aparta del inventario lo que llegó de ${marcados.length} renglón(es) de este pedido. ` +
                        "Todavía no arranca el plazo de la clienta: eso es «Ya le avisé».",
                      boton: "Sí, registrar llegada",
                    }),
                  )
                }
              >
                Registrar llegada de lo marcado
              </button>
            ) : null}
            {esAdministradora && !cancelando ? (
              <button type="button" className={CLASES.peligro} onClick={() => setCancelando(true)}>
                Cancelar lo marcado…
              </button>
            ) : null}
          </div>
          {estado === "preventa_anticipo" ? (
            <p className="text-xs text-gris">
              Se apartan las piezas. Cuando llegue todo, el saldo espera tu aviso («Ya le avisé» en Comprobantes).
            </p>
          ) : null}
          {esAdministradora && cancelando ? (
            <div className="space-y-2">
              <div>
                <label htmlFor={campo("causa")} className={CLASES.etiqueta}>
                  Por qué se cancela
                </label>
                <select
                  id={campo("causa")}
                  className={CLASES.campo}
                  value={causa}
                  onChange={(e) => setCausa(e.target.value as "proveedor" | "retraso")}
                >
                  <option value="proveedor">El proveedor la canceló</option>
                  <option value="retraso">Retraso de más de 90 días</option>
                </select>
              </div>
              {/* B4 T13: la clienta lee la etiqueta fija de la causa (T&C 6.10 y 6.11), no esta nota. */}
              <p className="text-xs text-gris">
                Si se cae todo el pedido, la clienta lee: «{ETIQUETA_CANCELACION_PREVENTA[causa]}»
              </p>
              <div>
                <label htmlFor={campo("nota-interna")} className={CLASES.etiqueta}>
                  Nota interna (no le llega a la clienta)
                </label>
                <textarea
                  id={campo("nota-interna")}
                  rows={2}
                  maxLength={500}
                  className={CLASES.campo}
                  value={notaInterna}
                  onChange={(e) => setNotaInterna(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pendiente}
                  className={CLASES.peligro}
                  onClick={() =>
                    conMarcados(() =>
                      ejecutar(
                        () => cancelarPreventaAction({ pedidoId, itemIds: marcados, causa, notaInterna }),
                        "¿Cancelar los renglones marcados? Se le compensa lo que pagó por ellos.",
                      ),
                    )
                  }
                >
                  Confirmar cancelación de preventa
                </button>
                <button type="button" disabled={pendiente} className={CLASES.secundario} onClick={() => setCancelando(false)}>
                  Volver
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* También con lo de existencia ya salido: el pedido pudo llegar a enviado por T14 o volver por T21. */}
      {(resumen.mixto && estado === "preventa_anticipo") || existencia.enviadaEn ? (
        <div className="mt-4 space-y-2 border-t border-linea pt-4 text-sm">
          <p className={CLASES.titulo}>Lo de existencia</p>
          {existencia.enviadaEn ? (
            <>
              <p className="text-tinta">
                Lo de existencia salió el {fechaHoraPanel(existencia.enviadaEn)} · guía {existencia.guia}
              </p>
              {existencia.entregadaEn ? (
                <p className="text-tinta">
                  Se entregó el {fechaHoraPanel(existencia.entregadaEn)}. Tiene 5 días hábiles desde ahí para devolver
                  esas piezas.
                </p>
              ) : esperaPreventa ? (
                <>
                  <p className="text-xs text-gris">
                    Cuando la clienta las reciba, márcalo (si ella no tocó «Ya las recibí» en «Mi pedido»): desde ese
                    día cuentan sus 5 días hábiles para devolverlas.
                  </p>
                  <button
                    type="button"
                    disabled={pendiente}
                    className={CLASES.secundario}
                    onClick={() =>
                      ejecutar(() => marcarExistenciaEntregadaAction(pedidoId), {
                        texto:
                          "Se registra que la clienta ya recibió lo de existencia. Desde hoy cuentan sus 5 días hábiles para devolver esas piezas; la preventa sigue igual.",
                        boton: "Sí, ya se entregó",
                      })
                    }
                  >
                    Lo de existencia ya se entregó
                  </button>
                </>
              ) : null}
            </>
          ) : existencia.listaEn ? (
            <>
              <div>
                <label htmlFor={campo("paq")} className={CLASES.etiqueta}>
                  Paquetería de lo de existencia
                </label>
                <select
                  id={campo("paq")}
                  className={CLASES.campo}
                  value={paq}
                  onChange={(e) => setPaq(e.target.value as Paqueteria)}
                >
                  {PAQUETERIAS.map((p) => (
                    <option key={p} value={p}>
                      {PAQUETERIA[p]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={campo("guia")} className={CLASES.etiqueta}>
                  Guía de lo de existencia
                </label>
                <input id={campo("guia")} className={CLASES.campo} value={guia} onChange={(e) => setGuia(e.target.value)} />
              </div>
              <button
                type="button"
                disabled={pendiente}
                className={CLASES.primario}
                onClick={() => {
                  if (guia.trim().length < 5) {
                    avisar("Captura la guía (mínimo 5 caracteres).");
                    return;
                  }
                  ejecutar(() => enviarLoDeExistenciaAction({ pedidoId, paqueteria: paq, guia }), {
                    texto: `Se manda lo de existencia por ${paq} con la guía ${guia.trim()} y a la clienta le llega el correo con ella. Lo de preventa sigue esperando.`,
                    boton: "Sí, enviar",
                  });
                }}
              >
                Enviar lo de existencia
              </button>
            </>
          ) : existencia.cargoPendiente ? (
            <p className="text-gris">
              La clienta pidió que le mandemos lo de existencia. Falta que pague el envío extra: lo revisas en
              Comprobantes.
            </p>
          ) : resumen.atrasado ? (
            <>
              <p className="text-xs text-gris">
                Si la clienta pidió que le mandemos ya lo de existencia, regístralo: ella paga el envío extra y sale
                cuando se apruebe ese pago.
              </p>
              <div>
                <label htmlFor={campo("medio")} className={CLASES.etiqueta}>
                  ¿Por dónde lo pidió?
                </label>
                <select
                  id={campo("medio")}
                  className={CLASES.campo}
                  value={medio}
                  onChange={(e) => setMedio(e.target.value as "chat" | "whatsapp" | "correo")}
                >
                  {paraConstancia.length > 0 ? <option value="chat">Por mensaje en la tienda web</option> : null}
                  <option value="whatsapp">Por WhatsApp</option>
                  <option value="correo">Por correo</option>
                </select>
              </div>
              {medio === "chat" ? (
                <ElegirMensaje
                  nombre={campo("mensaje")}
                  mensajes={paraConstancia}
                  elegido={elegido?.id ?? null}
                  onElegir={(m) => {
                    setElegido(m);
                    setNota(notaDeMensaje(m.id, m.texto));
                  }}
                />
              ) : (
                <div>
                  <label htmlFor={campo("cuando")} className={CLASES.etiqueta}>
                    Cuándo lo pidió (vacío = ahora)
                  </label>
                  <input
                    id={campo("cuando")}
                    type="datetime-local"
                    max={ahora}
                    className={CLASES.campo}
                    value={cuando}
                    onChange={(e) => setCuando(e.target.value)}
                  />
                </div>
              )}
              <div>
                <label htmlFor={campo("nota")} className={CLASES.etiqueta}>
                  Qué dijo (copia su mensaje)
                </label>
                <input id={campo("nota")} className={CLASES.campo} value={nota} onChange={(e) => setNota(e.target.value)} />
              </div>
              <button
                type="button"
                disabled={pendiente}
                className={CLASES.secundario}
                onClick={() => {
                  let origen: MedioConstancia;
                  if (medio !== "chat") origen = medio;
                  else if (elegido) origen = `chat:${elegido.id}` as const;
                  else {
                    avisar("Elige el mensaje de la clienta.");
                    return;
                  }
                  if (nota.trim().length < 5) {
                    avisar("Copia lo que dijo la clienta (mínimo 5 letras).");
                    return;
                  }
                  ejecutar(() =>
                    registrarPedidoExistenciaAction({
                      pedidoId,
                      origen,
                      // B7-quater T1 ([7]): vacío = ahora lo pone la base (now()); P6: con un mensaje, su hora.
                      avisadoEn: medio !== "chat" && cuando ? new Date(cuando).toISOString() : null,
                      nota,
                    }),
                  );
                }}
              >
                Registrar lo que pidió
              </button>
            </>
          ) : (
            <p className="text-xs text-gris">
              Si la preventa se atrasa, aquí registras que la clienta pidió que le mandemos ya lo de existencia.
            </p>
          )}
        </div>
      ) : null}

      <MensajesAccion pendiente={pendiente} error={error} />
    </section>
  );
}
