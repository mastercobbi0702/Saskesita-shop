import Link from "next/link";
import type { ReactNode } from "react";
import { fechaHoraPanel, whatsappDe } from "@/lib/comprobantes/revision";
import type { FilaDevolucion } from "@/lib/datos/reembolsos-admin";
import { pesos } from "@/lib/formato";
import { nombrePaqueteria } from "@/lib/rastreo";
import type { Inhabiles } from "@/lib/plazos/dias-habiles";
import {
  devolucionSinGuia,
  ETIQUETA_TIPO_DEVOLUCION,
  semaforoReclamacion,
} from "@/lib/reembolsos/presentacion";
import { SEMAFORO, TEXTO_SEMAFORO } from "./tarjeta-compensacion";

const ORIGEN: Record<FilaDevolucion["origen_aviso"], string> = {
  mi_pedido: "«Mi pedido»",
  correo: "correo",
  whatsapp: "WhatsApp",
  chat: "mensaje en la tienda web",
};

/**
 * Por dónde avisó la clienta (P6, diseño 17.6). Con un mensaje lleva su número; si el mensaje ya se borró (12
 * meses), la copia de su texto sigue en la nota de la devolución y aquí no se enlaza a la conversación.
 */
export function origenDeAviso(fila: Pick<FilaDevolucion, "origen_aviso" | "mensaje_id">): string {
  const origen = ORIGEN[fila.origen_aviso] ?? fila.origen_aviso;
  return fila.origen_aviso === "chat" && fila.mensaje_id ? `${origen} (n.º ${fila.mensaje_id})` : origen;
}

const ETIQUETA = "text-xs uppercase tracking-wider text-gris";

/** Una devolución o reclamación abierta (spec §8.2, A.2). */
export function TarjetaDevolucion({
  fila,
  inhabiles,
  diasEnvio,
  children,
}: {
  fila: FilaDevolucion;
  inhabiles: Inhabiles;
  diasEnvio: number;
  children?: ReactNode;
}) {
  const reclamacion = fila.tipo !== "revocacion";
  // B4-bis T18: ya repuesta, la reclamación está resuelta (solo falta la guía de la pieza nueva).
  const repuesta = fila.estado === "repuesta";
  const plazo = reclamacion && !repuesta
    ? semaforoReclamacion({ desde: fila.solicitada_en, responderAntesDe: fila.responder_antes_de })
    : "normal";
  const sinGuia = devolucionSinGuia(fila, diasEnvio, inhabiles);
  // Sin guía de regreso solo avisa (ámbar); un plazo legal vencido manda sobre eso.
  const semaforo = sinGuia && plazo === "normal" ? "ambar" : plazo;
  const piezas = fila.pedido_item_ids
    ? fila.renglones.filter((r) => fila.pedido_item_ids?.includes(r.id))
    : fila.renglones;
  const wa = whatsappDe(fila.pedido.telefono);
  return (
    <article
      aria-labelledby={`dev-${fila.id}`}
      data-semaforo={semaforo}
      className={`rounded-md border bg-white p-5 ${SEMAFORO[semaforo].borde}`}
    >
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`dev-${fila.id}`} className="font-serif text-lg text-tinta">
          <Link href={`/panel/pedidos/${fila.pedido.id}`} className="hover:text-rosa-vivo">
            Pedido #{fila.pedido.numero}
          </Link>
        </h3>
        <span className="text-xs text-gris">
          {ETIQUETA_TIPO_DEVOLUCION[fila.tipo]} ·{" "}
          {repuesta ? "Repuesta, falta la guía" : fila.estado === "recibida" ? "Recibida" : "Solicitada"}
        </span>
      </header>
      {sinGuia ? (
        <p className="mb-2 text-xs text-dorado-osc">
          Sin guía de regreso después de {diasEnvio} días hábiles: escríbele. La solicitud sigue vigente.
        </p>
      ) : null}
      {reclamacion && plazo !== "normal" ? (
        <p className={`mb-2 text-xs ${TEXTO_SEMAFORO[plazo]}`}>
          {plazo === "rojo" ? "Pasó el plazo legal de 15 días para responder." : "Ya lleva 10 días: responde antes de los 15."}
        </p>
      ) : null}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className={ETIQUETA}>Clienta</dt>
        <dd>
          {fila.pedido.nombre ?? "Sin nombre"} · {fila.pedido.email}
          {wa ? (
            <>
              {" · "}
              <a href={wa} target="_blank" rel="noopener noreferrer" className="text-rosa-osc underline">
                WhatsApp
              </a>
            </>
          ) : null}
        </dd>
        <dt className={ETIQUETA}>Avisó</dt>
        <dd>
          {fechaHoraPanel(fila.avisado_en)} por {origenDeAviso(fila)}
        </dd>
        <dt className={ETIQUETA}>Piezas</dt>
        <dd>
          {piezas.map((r) => `${r.cantidad} × ${r.producto_nombre}${r.variante_desc ? ` (${r.variante_desc})` : ""}`).join(" · ")}
          {fila.pedido_item_ids ? "" : " (todo el pedido)"}
        </dd>
        {fila.responder_antes_de ? (
          <>
            <dt className={ETIQUETA}>Responder antes del</dt>
            <dd>{fechaHoraPanel(fila.responder_antes_de)}</dd>
          </>
        ) : null}
        {fila.enviado_en ? (
          <>
            <dt className={ETIQUETA}>La mandó</dt>
            <dd>
              {fechaHoraPanel(fila.enviado_en)}
              {fila.guia_regreso ? ` · guía ${fila.guia_regreso}` : ""}
            </dd>
          </>
        ) : null}
        {fila.recibida_en ? (
          <>
            <dt className={ETIQUETA}>Recibida</dt>
            <dd>
              {fechaHoraPanel(fila.recibida_en)}
              {fila.medio_regreso === "en_persona" && fila.punto_entrega ? ` · en persona en ${fila.punto_entrega}` : ""}
            </dd>
          </>
        ) : null}
        {fila.repuesta_en ? (
          <>
            <dt className={ETIQUETA}>Repuesta</dt>
            <dd>
              {fechaHoraPanel(fila.repuesta_en)}
              {" · "}
              {(fila.reposicion_piezas ?? [])
                .map((x) => {
                  const r = fila.renglones.find((y) => y.id === x.item_id);
                  return `${x.cantidad} × ${r?.producto_nombre ?? "pieza"}${r?.variante_desc ? ` (${r.variante_desc})` : ""}`;
                })
                .join(" · ")}
              {fila.reposicion_guia
                ? ` · guía ${fila.reposicion_guia}${fila.reposicion_paqueteria ? ` (${nombrePaqueteria(fila.reposicion_paqueteria)})` : ""}`
                : " · sin guía todavía"}
            </dd>
          </>
        ) : null}
        <dt className={ETIQUETA}>Pagado sin compensar</dt>
        <dd>{pesos(fila.bp)}</dd>
        {fila.evidencias ? (
          <>
            <dt className={ETIQUETA}>Evidencias</dt>
            <dd>{fila.evidencias}</dd>
          </>
        ) : null}
        {fila.nota ? (
          <>
            <dt className={ETIQUETA}>Nota</dt>
            <dd>{fila.nota}</dd>
          </>
        ) : null}
      </dl>
      {children ? <div className="mt-4 border-t border-linea pt-4">{children}</div> : null}
    </article>
  );
}
