"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { hrefConBorrador } from "@/lib/chat/reglas";
import { enlaceWhatsApp } from "@/lib/contacto";
import {
  cancelarCompraAction,
  confirmarRecibidoAction,
  solicitarCodigoCancelacionAction,
  solicitarDevolucionAction,
} from "@/lib/datos/acciones-mi-pedido";
import { conFallo } from "@/lib/errores/codigos";
import { cerrarFrase, pesos } from "@/lib/formato";
import {
  NADA_POR_DEVOLVER,
  NADA_POR_DEVOLVER_CON_DESCUENTO,
  PROFECO_DESACUERDO,
  RECHAZO_DEVOLUCION,
  REGRESO_SIN_COSTO,
} from "@/lib/legales/textos-checkout";
import type { CancelarMiPedido, EstadoCompensacion, EstadoPedido } from "@/lib/mi-pedido/tipos";
import { fechaHoraCentro } from "@/lib/plazos/formato";
import { ConfirmarConCodigo } from "./ConfirmarConCodigo";
import { DevolverExistencia } from "./DevolverExistencia";

/**
 * «Cancelar mi compra» (A.2 · L1), visible en «Lo que sigue», no escondida: en
 * pendiente, revisión, apartado, pagado o preparando cancela en el acto (todo
 * el pedido o solo la preventa, decisión 3); ya enviado es «Quiero devolverlo».
 * «Ya lo recibí» fija la entrega si la dueña no la marcó (COH-08).
 *
 * Con lo de existencia ya enviado (decisión 7) solo se cancela la preventa, y
 * en `por_validar` (o fuera de plazo) la BD no deja cancelar en línea; ahí no
 * hay botón pero sí una explicación y WhatsApp, no silencio (residuales 1 y 5).
 *
 * B4 T10 (C/H8; T&C 8.1 y 8.2): mientras el pedido espera la preventa, sus piezas de
 * existencia se devuelven aquí mismo («Tus piezas de existencia», `DevolverExistencia`), y
 * una devolución abierta ya no esconde la cancelación de la preventa: salen las dos cajas.
 * Tampoco esconde, cuando la preventa ya salió, «Ya lo recibí» ni «Quiero devolverlo» (D12):
 * la caja de la devolución sale sola solo si no queda nada más que ofrecer.
 *
 * B5-bis T14 (T&C 8.2 y 8.3): con lo de existencia ya enviado, «Cancelar solo mi preventa»
 * también con el saldo ya aprobado (la BD lo deja en `pagado` y `en_preparacion`); con un
 * comprobante en revisión (`por_validar`) no hay botón y se dice lo mismo que la 8.2.
 */
const DEVOLUCION = {
  solicitada: "Recibimos tu solicitud de devolución.",
  // B4 T6 (C/H3): en una revocación «recibida» no hay compensación (_recibir_devolucion solo la
  // deja así sin nada que devolver): lo mismo que el correo devolucion_recibida, sin prometer un
  // reembolso. Con el descuento por daño que se comió lo que quedaba, NADA_POR_DEVOLVER_CON_DESCUENTO.
  recibida: `Recibimos tu pieza. ${NADA_POR_DEVOLVER}`,
  // «compensada» ya no cambia: «elige arriba» solo mientras SU compensación esté por elegir.
  compensada: "Recibimos tu pieza. Tu reembolso está en proceso.",
  // B4 T6 (C/H3): con un motivo de la lista se dice por qué (RECHAZO_DEVOLUCION); sin él, solo esto.
  rechazada: "No pudimos aceptar tu devolución.",
} as const;
/**
 * B7-bis T1 (3): ya compensada, lo que pasó con el dinero según su compensación. Antes decía «Tu
 * reembolso está en proceso» con el saldo a favor ya emitido (o la transferencia ya hecha); el monto
 * y el día los dice la línea de arriba («Pasamos $… a tu saldo a favor.», «Te devolvimos $… el …»).
 */
const COMPENSADA: Partial<Record<EstadoCompensacion, string>> = {
  credito_emitido: "Recibimos tu pieza. Te devolvimos tu dinero como saldo a favor.",
  credito_pendiente_cuenta: "Recibimos tu pieza. Te devolvimos tu dinero como saldo a favor.",
  transferido: "Recibimos tu pieza. Ya te devolvimos tu dinero.",
};
const ANTES_DEL_ENVIO: EstadoPedido[] = ["pendiente_pago", "por_validar", "preventa_anticipo", "pagado", "en_preparacion"];
const CAJA = "mt-4 rounded-[12px] border border-linea bg-crema p-5";

type Props = {
  numero: string;
  estado: EstadoPedido;
  cancelar: CancelarMiPedido;
  preventaIds: string[];
  porSesion: boolean;
  activo: boolean;
  whatsapp?: string | null;
  /** Diseño 17.7: con el chat, «escríbenos un mensaje» con el borrador de cancelar; nulo, WhatsApp como hoy. */
  chat?: { href: string } | null;
  /**
   * Hay una compensación esperando la elección de la clienta (su tarjeta va arriba). Solo decide
   * «elige arriba» en «Tu devolución» si la devolución no trae su `compensacion_id` (B7-ter T2, [4]).
   */
  porElegir?: boolean;
  /** B7-bis T1 (3): en qué va la compensación de la devolución (`devolucion.compensacion_id`). */
  compensacionDevolucion?: EstadoCompensacion | null;
};

export function CancelarCompra(p: Props) {
  const { cancelar, estado } = p;
  // B4 T10 (C/H8): lo de existencia ya salió y el pedido sigue esperando la preventa.
  const esperaPreventa = cancelar.existencia_enviada === true && ANTES_DEL_ENVIO.includes(estado);
  const caja = cancelar.devolucion ? (
    <CajaDevolucion d={cancelar.devolucion} porElegir={p.porElegir ?? false} comp={p.compensacionDevolucion ?? null} />
  ) : null;
  // La devolución es lo único que queda por decir solo sin nada más que ofrecer: ni la espera
  // de la preventa, ni «Ya lo recibí» (en camino), ni lo que la BD deja (`puede_cancelar`, que
  // ya excluye una revocación solicitada o recibida). Una devolución cerrada de lo de existencia
  // no esconde lo de la preventa que salió después.
  const enCamino = estado === "enviado" || estado === "en_reparto";
  if (caja && !esperaPreventa && !cancelar.puede_cancelar && !enCamino) return caja;
  const estadoDevolucion = cancelar.devolucion?.estado;
  return (
    <>
      {cancelar.devolver_existencia ? (
        <DevolverExistencia
          numero={p.numero}
          d={cancelar.devolver_existencia}
          porSesion={p.porSesion}
          activo={p.activo}
          abierta={estadoDevolucion === "solicitada" || estadoDevolucion === "recibida"}
        />
      ) : null}
      {caja}
      <CancelarODevolver {...p} />
    </>
  );
}

/** «Tu devolución»: en qué va, el motivo de un rechazo y el descuento por daño. */
function CajaDevolucion({
  d,
  porElegir,
  comp,
}: {
  d: NonNullable<CancelarMiPedido["devolucion"]>;
  porElegir: boolean;
  comp: EstadoCompensacion | null;
}) {
  const rechazada = d.estado === "rechazada";
  // B7-ter T2 ([4]): «elige arriba» solo si lo que está por elegir es SU compensación (la de la
  // devolución). Otra por elegir (una reclamación, el envío…) no es este dinero. Sin `compensacion_id`
  // (un renglón de antes) se queda con lo de antes: cualquier compensación por elegir.
  const eligeArriba = d.compensacion_id ? comp === "esperando_eleccion" : porElegir;
  // B4 T6 (C/H3; T&C 8.4, D3): por qué no se aceptó y que la tienda le regresa sus piezas.
  const razon =
    rechazada && d.motivo_rechazo && Object.hasOwn(RECHAZO_DEVOLUCION, d.motivo_rechazo)
      ? RECHAZO_DEVOLUCION[d.motivo_rechazo]
      : null;
  return (
    <div className={CAJA}>
      <h3 className="mb-2 font-serif text-[16px] text-tinta">Tu devolución</h3>
      <p className="text-[13.5px] text-tinta">
        {d.estado === "compensada" && eligeArriba
          ? "Tu devolución está lista: elige arriba cómo recibir tu dinero."
          : d.estado === "recibida" && d.descuento_dano
            ? `Recibimos tu pieza. ${NADA_POR_DEVOLVER_CON_DESCUENTO}`
            : (razon ?? (d.estado === "compensada" && comp ? COMPENSADA[comp] : null) ?? DEVOLUCION[d.estado])}
        {d.estado === "solicitada" && d.enviar_antes_de
          ? ` Envía o entrega la pieza antes del ${fechaHoraCentro(d.enviar_antes_de)}.`
          : ""}
        {rechazada ? ` ${REGRESO_SIN_COSTO}` : ""}
      </p>
      {rechazada ? <p className="mt-2 text-[13px] text-gris">{PROFECO_DESACUERDO}</p> : null}
      {d.descuento_dano ? (
        // B4 T5 (C/H3; T&C 8.5): el descuento por daño, su motivo y a dónde acudir si no está de acuerdo.
        <>
          <p className="mt-2 text-[13.5px] text-tinta">
            {`Descontamos ${pesos(d.descuento_dano)} por daño: ${cerrarFrase(d.descuento_motivo ?? "")} Te mandamos las fotos por correo.`}
          </p>
          <p className="mt-2 text-[13px] text-gris">{PROFECO_DESACUERDO}</p>
        </>
      ) : null}
    </div>
  );
}

/** Cancelar (todo o solo la preventa), «Quiero devolverlo» y «Ya lo recibí». */
function CancelarODevolver({
  numero,
  estado,
  cancelar,
  preventaIds,
  porSesion,
  activo,
  whatsapp = null,
  chat = null,
}: Props) {
  const router = useRouter();
  const [soloPreventa, setSoloPreventa] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const enCamino = estado === "enviado" || estado === "en_reparto";
  const enviado = enCamino || estado === "entregado";
  const existenciaEnviada = cancelar.existencia_enviada === true;
  // Diseño 17.7: con el chat no se arma el enlace de WhatsApp; la caja empieza con «Quiero cancelar mi pedido …».
  const wa = chat ? null : enlaceWhatsApp(whatsapp, `Hola, necesito cancelar mi pedido ${numero}.`);
  const escribenos = chat ? (
    <a href={hrefConBorrador(chat.href, "cancelar")} className="underline">
      escríbenos un mensaje
    </a>
  ) : wa ? (
    <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
      escríbenos por WhatsApp
    </a>
  ) : (
    "escríbenos"
  );

  if (!cancelar.puede_cancelar && !enCamino) {
    if (!existenciaEnviada || !ANTES_DEL_ENVIO.includes(estado)) return null;
    return (
      <div className={CAJA}>
        <h3 className="mb-2 font-serif text-[16px] text-tinta">¿Necesitas cancelar?</h3>
        {estado === "por_validar" ? (
          // B5-bis T14: lo mismo que dice la 8.2 de los T&C.
          chat ? (
            // Diseño 17.7 (va al abogado, T&C 8.2).
            <p className="text-[13.5px] text-tinta">
              Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un
              comprobante, {escribenos}.
            </p>
          ) : (
            <p className="text-[13.5px] text-tinta">
              Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un
              comprobante, escríbenos por{" "}
              {wa ? (
                <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
                  WhatsApp
                </a>
              ) : (
                "WhatsApp"
              )}{" "}
              o correo.
            </p>
          )
        ) : cancelar.cancelar_hasta ? (
          // B6 T10 (6; T&C 8.1 y 6.9): aquí la BD solo da cancelar_hasta con el saldo por pagar, y sin poder
          // cancelar es que ya pasó (terminó la gracia): no es por lo de existencia.
          <p className="text-[13.5px] text-tinta">
            Tu plazo para cancelar terminó el {fechaHoraCentro(cancelar.cancelar_hasta)}, al acabar tus días de gracia
            para pagar el saldo (cláusulas 8.1 y 6.9 de los términos). Si tienes dudas, {escribenos}.
          </p>
        ) : (
          <p className="text-[13.5px] text-tinta">
            Lo de existencia ya salió, así que por ahora no se puede cancelar en línea. Para resolverlo, {escribenos}.
          </p>
        )}
      </div>
    );
  }

  const recibido = () =>
    iniciar(async () => {
      setError(null);
      const r = await conFallo(confirmarRecibidoAction(numero));
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  const hasta = cancelar.cancelar_hasta ? ` hasta el ${fechaHoraCentro(cancelar.cancelar_hasta)}` : "";
  // B4 T10: con lo de existencia ya enviado aquí solo se cancela la preventa (decisión 7).
  const soloLaPreventa = !enviado && existenciaEnviada && preventaIds.length > 0;
  // B5-bis T14, revisión (8.3): o la eligió en «¿Qué quieres cancelar?»; lo que se promete sigue a la elección.
  const soloEsto = soloLaPreventa || (!enviado && soloPreventa && preventaIds.length > 0);
  const accion = enviado ? "Quiero devolverlo" : soloEsto ? "Cancelar solo mi preventa" : "Cancelar mi compra";

  return (
    <div className={CAJA}>
      {enCamino ? (
        <button
          type="button"
          onClick={recibido}
          disabled={pendiente}
          className="mb-3 inline-flex rounded-full border border-verde-osc px-5 py-2 text-[13px] font-semibold text-verde-osc disabled:opacity-60"
        >
          Ya lo recibí
        </button>
      ) : null}
      {cancelar.puede_cancelar ? (
        <>
          <h3 className="mb-2 font-serif text-[16px] text-tinta">{accion}</h3>
          <p className="text-[13.5px] text-gris">
            {enviado
              ? `Puedes devolverlo${hasta}. Tú cubres el envío de regreso; en Acapulco también puedes entregarlo en un punto de entrega.`
              : `Puedes cancelarla${hasta}.`}
            {/* B5-bis T14: solo la preventa, lo que dice la 8.3 (lo de existencia se queda con ella). */}
            {!activo
              ? ""
              : soloEsto
                ? " Si cancelas solo tu preventa, te devolvemos lo que pagaste por ella. Tú eliges reembolso o saldo a favor."
                : " Te devolvemos el 100 % de lo que pagaste, o saldo a favor si así lo eliges."}
          </p>
          {soloLaPreventa ? (
            <p className="mt-3 text-[13.5px] text-tinta">
              Lo de existencia ya te lo enviamos, así que aquí cancelas solo la preventa.
              {/* B4 T10 (C/H8): esas piezas ya se devuelven en «Tus piezas de existencia». */}
              {cancelar.devolver_existencia?.puede ? (
                " Si no quieres esas piezas, devuélvelas con «Quiero devolverlas»."
              ) : cancelar.devolucion ? null : (
                <>
                  {" "}
                  Si no quieres esas piezas, {escribenos}.
                </>
              )}
            </p>
          ) : !enviado && cancelar.solo_preventa && preventaIds.length > 0 ? (
            <fieldset className="mt-3">
              <legend className="text-[13.5px] text-tinta">¿Qué quieres cancelar?</legend>
              <label className="mt-1 flex items-center gap-2 text-[14px] text-tinta">
                <input type="radio" name={`cancelar-${numero}`} checked={!soloPreventa} onChange={() => setSoloPreventa(false)} />
                Todo el pedido
              </label>
              <label className="mt-1 flex items-center gap-2 text-[14px] text-tinta">
                <input type="radio" name={`cancelar-${numero}`} checked={soloPreventa} onChange={() => setSoloPreventa(true)} />
                Solo la preventa (lo de existencia te lo enviamos)
              </label>
            </fieldset>
          ) : null}
          <ConfirmarConCodigo
            porSesion={porSesion}
            textoBoton={accion}
            textoConfirmar={enviado ? "Confirmar la devolución" : "Confirmar la cancelación"}
            listo={
              enviado
                ? "Registramos tu solicitud de devolución. Te escribimos con las instrucciones."
                : soloEsto
                  ? "Cancelaste la preventa. Te escribimos por correo."
                  : "Cancelaste tu compra. Te escribimos por correo."
            }
            pedirCodigo={() => solicitarCodigoCancelacionAction(numero)}
            confirmar={(codigo) =>
              enviado
                ? solicitarDevolucionAction(numero, codigo)
                : cancelarCompraAction(numero, codigo, soloPreventa || existenciaEnviada ? preventaIds : null)
            }
          />
        </>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 rounded-[10px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[13px] text-tinta">
          {error}
        </p>
      ) : null}
    </div>
  );
}
