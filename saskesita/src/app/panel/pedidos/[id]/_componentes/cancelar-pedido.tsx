"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
import { ElegirMensaje } from "@/app/panel/_componentes/elegir-mensaje";
import { useAhoraLocal, useHoyTienda } from "@/app/panel/_componentes/ahora-local";
import {
  cancelarPedidoAction,
  cancelarSoloPreventaAction,
  registrarCancelacionClientaAction,
  type CausaCancelacion,
  type Constancia,
  type DestinoCancelacion,
  type MedioConstancia,
} from "@/lib/datos/acciones-cancelacion";
import { notaDeMensaje } from "@/lib/chat/reglas";
import type { MensajeConstancia } from "@/lib/chat/tipos";
import { mensajeDeError } from "@/lib/errores/codigos";
import { pesos } from "@/lib/formato";

/**
 * Causas cerradas (B4 T3, C/H17 y D9; T&C 9.1, 7.3 y 7.4). A la clienta le
 * llega una etiqueta fija por causa, nunca lo que se escriba aquí.
 */
const CAUSAS_ANTES_DEL_ENVIO: { valor: CausaCancelacion; texto: string }[] = [
  { valor: "danada_antes_envio", texto: "La pieza se dañó o se perdió antes de enviarla" },
  { valor: "error_inventario", texto: "Error de inventario: la pieza ya no estaba disponible" },
];
const CAUSAS_EN_CAMINO: { valor: CausaCancelacion; texto: string }[] = [
  { valor: "paquete_perdido", texto: "La paquetería perdió o dañó el paquete y la clienta eligió cancelar" },
  { valor: "paquete_regreso", texto: "El paquete regresó a la tienda y la clienta eligió cancelar" },
];

const DESTINOS: { valor: DestinoCancelacion; texto: string }[] = [
  { valor: "ofrecer_eleccion", texto: "Ofrecerle elegir (le llega un correo para escoger)" },
  { valor: "credito", texto: "Saldo a favor (ya lo eligió)" },
  { valor: "reembolso", texto: "Reembolso a su cuenta (ya lo eligió)" },
  { valor: "fuera_del_sitio", texto: "Ya se resolvió fuera de la tienda web" },
];

const SE_REPONE = "Se libera lo apartado y se repone el inventario.";
// B4 T2 (D11): en camino cancelar_pedido ya no repone; se repone al registrar que el paquete volvió.
const SE_REPONE_EN_CAMINO =
  "El paquete ya salió: el inventario se repone cuando la pieza vuelva y lo registres en «Paquete por volver».";
// B4 T3 (T2 §3): contra entrega en camino sin cobro: cancelar_pedido_panel da de baja lo que salió.
const BAJA_EN_CAMINO =
  "Se libera lo apartado. El paquete ya salió: la pieza deja de contar en el inventario; cuando vuelva, regístralo en «Paquete por volver».";
// B4 T10 (C/H8): mixto atrasado con lo de existencia ya enviado (el pedido sigue esperando la preventa).
const EXISTENCIA_EN_CAMINO =
  "Lo de existencia ya salió: esas piezas vuelven al inventario cuando regresen y lo registres en «Paquete por volver».";
const EXISTENCIA_ENTREGADA =
  "Lo de existencia ya se entregó: para cancelar todo, la clienta las devuelve (regístralo en Reembolsos) y la preventa se cancela aparte.";
// B5-bis T14 (T&C 8.2, 8.3 y 7.4): con lo de existencia fuera, lo que pide la clienta es cancelar solo la preventa.
const SOLO_PREVENTA = "Cancelar solo la preventa (la clienta lo pidió)";
const SE_DEVUELVE_PREVENTA =
  "Se cancela solo la preventa: se le devuelve lo que pagó por ella (y el envío, si ya no queda nada por enviarle) y elige reembolso o saldo a favor en «Mi pedido».";
// B6 T10 (1; T&C 8.7 «si ya te habíamos enviado el pedido, de que recibamos las piezas»): con el paquete
// de la preventa en camino no se ofrece nada hasta registrar que volvió (registrar_regreso_paquete).
// B7 T0 (3): el envío, solo si costó (con el envío gratis no hay envío que devolver).
const seDevuelveAlVolver = (envioCosto: number) =>
  `Se cancela solo la preventa. El reembolso se ofrece cuando registres que el paquete volvió (o que no volvió) en «Paquete por volver»: ${
    envioCosto > 0 ? "lo que pagó por ella y el envío" : "lo que pagó por ella"
  }; ella elige reembolso o saldo a favor en «Mi pedido».`;
const QUEDA_EXISTENCIA = "Lo de existencia se queda con ella.";
const PREVENTA_POR_VOLVER =
  "El inventario de la preventa se repone cuando el paquete vuelva y lo registres en «Paquete por volver».";
// B5-bis T16 (4): con un comprobante en revisión y lo de existencia fuera, qué usar si la clienta lo pidió.
const SOLO_PREVENTA_TRAS_REVISAR = `Lo de existencia ya salió: si la clienta pidió cancelar solo la preventa, revisa primero ese comprobante y luego usa «${SOLO_PREVENTA}».`;
const SOLO_PREVENTA_LA_ADMINISTRADORA = `Lo de existencia ya salió: si la clienta pidió cancelar solo la preventa, la administradora lo registra aquí con «${SOLO_PREVENTA}» y lo que llegó del saldo.`;

/**
 * Cancelar desde el panel (spec §8.4, A.2 y A.5 COH-21).
 * - «Cancelar pedido»: causa cerrada (B4 T3), nota interna opcional y, con
 *   pagos aprobados, el destino del dinero. «Saldo a favor» y «Reembolso»
 *   exigen la constancia de lo que eligió la clienta (LFPC 92); sin ella solo
 *   queda «Ofrecerle elegir».
 * - En camino (enviado o en reparto) solo la administradora, con causa 7.3 o
 *   7.4 y siempre con la constancia; «La clienta canceló» no aplica.
 * - «La clienta canceló»: avisó por WhatsApp o correo («Cancelar mi compra», L1).
 * - Mixto atrasado con lo de existencia ya enviado (B4 T10, C/H8): esas piezas
 *   van en camino, así que la tienda cancela como en camino (7.3 o 7.4, solo la
 *   administradora); ya entregadas, no cancela (van por la devolución). En los
 *   dos casos «La clienta canceló…» sigue, solo para la preventa (T&C 8.2).
 * Las dos se bloquean con una ronda en revisión (COMPROBANTE_POR_REVISAR).
 * - B5-bis T14 (T&C 8.2, 8.3 y 7.4): con lo de existencia fuera, lo que pidió la
 *   clienta es «Cancelar solo la preventa (la clienta lo pidió)», con la misma
 *   constancia: antes o después del saldo, con el comprobante del saldo en
 *   revisión (solo la administradora, que registra lo que llegó) y con el
 *   paquete de la preventa de vuelta (7.4, solo la administradora).
 */
export function CancelarPedido({
  pedidoId,
  rondaEnRevision,
  conPagoAprobado,
  esAdministradora,
  preventaIds,
  reembolsoPor = "transferencia",
  enCamino = false,
  conPreventa = false,
  contraEntregaSinCobro = false,
  recibidoParcial = 0,
  existencia = null,
  saldoEnRevision = null,
  saldoYaLlego = 0,
  paqueteDeLaPreventa = false,
  envioCosto = 0,
  paraConstancia = [],
}: {
  pedidoId: string;
  rondaEnRevision: boolean;
  conPagoAprobado: boolean;
  /** D12: con "mercadopago" (todo se cobró por Mercado Pago) el reembolso sale por Mercado Pago y no pide CLABE. */
  reembolsoPor?: "transferencia" | "mercadopago";
  esAdministradora: boolean;
  /** Renglones de preventa vivos de un carrito mixto («Solo lo de preventa»); vacío si no aplica. */
  preventaIds: string[];
  /** Enviado o en reparto: el paquete ya salió y nadie lo ha recibido de vuelta. */
  enCamino?: boolean;
  /** Hay renglones de preventa por llegar: si el proveedor la canceló, se cancela desde la sección Preventa. */
  conPreventa?: boolean;
  /** Contra entrega sin pagos aprobados: en camino, lo que salió se da de baja en vez de reponerse. */
  contraEntregaSinCobro?: boolean;
  /** Lo que ya transfirió en rondas rechazadas por «monto incompleto» (no cuenta como pagado). */
  recibidoParcial?: number;
  /** B4 T10: lo de existencia de un mixto atrasado ya salió («en_camino») o ya lo recibió («entregada»). */
  existencia?: null | "en_camino" | "entregada";
  /** B5-bis T14: el monto del saldo cuyo comprobante está en revisión con lo de existencia fuera; si no, null. */
  saldoEnRevision?: number | null;
  /**
   * B6 T10 (5): lo que ya llegó de ese saldo en rondas anteriores rechazadas por «monto incompleto»
   * (`recibidoSinRegistrar` del pago). aprobar_revision compara con el saldo el TOTAL que llegó.
   */
  saldoYaLlego?: number;
  /** B5-bis T14 (7.4): en camino va solo el paquete de la preventa (lo de existencia salió en otro envío). */
  paqueteDeLaPreventa?: boolean;
  /** B7 T0 (3): lo que pagó de envío el pedido (`envio_costo`); con 0 no se promete devolverlo. */
  envioCosto?: number;
  /** P6 (diseño 17.6): los mensajes de la clienta que sirven de constancia; con alguno, «Por mensaje» va primero. */
  paraConstancia?: MensajeConstancia[];
}) {
  const id = useId();
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [modo, setModo] = useState<null | "tienda" | "clienta" | "preventa">(null);
  const [causa, setCausa] = useState<CausaCancelacion | "">("");
  const [notaInterna, setNotaInterna] = useState("");
  const [destino, setDestino] = useState<DestinoCancelacion>("ofrecer_eleccion");
  // P6 (diseño 17.6): con mensajes de la clienta en la tienda web, «Por mensaje» va primero y elegido.
  const [medio, setMedio] = useState<"chat" | "whatsapp" | "correo">(paraConstancia.length > 0 ? "chat" : "whatsapp");
  const [elegido, setElegido] = useState<MensajeConstancia | null>(null);
  // Dos estados: «AAAA-MM-DD» (constancia) y «AAAA-MM-DDThh:mm» (avisó la clienta) no se mezclan al volver.
  const [fecha, setFecha] = useState("");
  const [fechaHora, setFechaHora] = useState("");
  const ahora = useAhoraLocal();
  const hoy = useHoyTienda(); // solo el tope (`max`) de los calendarios de solo fecha
  const [coincide, setCoincide] = useState(false);
  const [nota, setNota] = useState("");
  const [clabe, setClabe] = useState("");
  const [titular, setTitular] = useState("");
  const [banco, setBanco] = useState("");
  const [referencia, setReferencia] = useState("");
  const [soloPreventa, setSoloPreventa] = useState(false);
  // B5-bis T14: lo que llegó del saldo cuyo comprobante está en revisión. B6 T10 (5): en total, sumando
  // las transferencias de rondas anteriores; se rellena con el saldo completo (lo de antes y lo de esta).
  const [recibido, setRecibido] = useState(saldoEnRevision === null ? "" : String(saldoEnRevision));
  const [fechaTransferencia, setFechaTransferencia] = useState("");
  const [referenciaSaldo, setReferenciaSaldo] = useState("");

  const hayPreventa = preventaIds.length > 0;
  // B5-bis T14: con el comprobante del saldo en revisión solo la administradora (registra lo que llegó).
  const conComprobante = rondaEnRevision && saldoEnRevision !== null && hayPreventa && esAdministradora;
  // B5-bis T16 (4): lo de existencia fuera (salió aparte, o va o vuelve solo el paquete de la preventa).
  const existenciaFueraConPreventa = hayPreventa && (existencia !== null || (enCamino && paqueteDeLaPreventa));

  if (rondaEnRevision && !(conComprobante && modo === "preventa")) {
    return (
      <div className="space-y-2">
        <p className="rounded-[10px] border border-dashed border-linea bg-crema p-3 text-xs text-gris">
          Hay un comprobante por revisar: apruébalo o recházalo en{" "}
          <Link href={`/panel/validacion-pagos?pedido=${pedidoId}`} className="text-dorado-osc underline">
            Comprobantes
          </Link>{" "}
          antes de cancelar.
        </p>
        {conComprobante ? (
          <>
            <p className="text-xs text-gris">
              Si la clienta pidió cancelar solo la preventa, regístralo aquí con lo que llegó del saldo.
            </p>
            <button type="button" className={`w-full ${CLASES.secundario}`} onClick={() => abrir("preventa")}>
              {SOLO_PREVENTA}
            </button>
          </>
        ) : existenciaFueraConPreventa ? (
          <p className="text-xs text-gris">
            {/* B6 T10 (10): en camino la auxiliar no ve esta ficha (page.tsx, pedidoCancelable). */}
            {saldoEnRevision !== null ? SOLO_PREVENTA_LA_ADMINISTRADORA : SOLO_PREVENTA_TRAS_REVISAR}
          </p>
        ) : null}
      </div>
    );
  }

  // En camino solo la administradora (B4 T3): a la auxiliar no se le muestra nada.
  if (enCamino && !esAdministradora) return null;

  // B4 T10: con lo de existencia en camino, la tienda cancela como en camino (7.3 o 7.4).
  const fuera = enCamino || existencia === "en_camino";
  // Con dinero recibido (aprobado o de un pago incompleto) solo la administradora, como en la BD.
  const conDineroParcial = recibidoParcial > 0;
  const tiendaPuede =
    existencia !== "entregada" && (fuera ? esAdministradora : (!conPagoAprobado && !conDineroParcial) || esAdministradora);
  const queSePasa =
    existencia === "en_camino"
      ? EXISTENCIA_EN_CAMINO
      : !enCamino
        ? SE_REPONE
        : contraEntregaSinCobro
          ? BAJA_EN_CAMINO
          : SE_REPONE_EN_CAMINO;
  const pideConstancia = conPagoAprobado && destino !== "ofrecer_eleccion";
  // En camino siempre hace falta lo que eligió la clienta (7.3 o 7.4), aunque no haya pagos.
  const pideEleccion = fuera || (pideConstancia && destino !== "fuera_del_sitio");
  const pideNota = fuera || pideConstancia;
  const causas = fuera ? CAUSAS_EN_CAMINO : CAUSAS_ANTES_DEL_ENVIO;
  // B4 T10 (T&C 8.2): con lo de existencia fuera, la clienta solo cancela la preventa (B5-bis T14:
  // «Cancelar solo la preventa (la clienta lo pidió)»); también con su paquete de vuelta (7.4).
  const soloLaPreventa = existencia !== null && hayPreventa;
  const paquete = enCamino && paqueteDeLaPreventa && hayPreventa;
  const queSePasaPreventa = [paquete ? seDevuelveAlVolver(envioCosto) : SE_DEVUELVE_PREVENTA, paquete ? PREVENTA_POR_VOLVER : null, QUEDA_EXISTENCIA]
    .filter(Boolean)
    .join(" ");
  const campo = (sufijo: string) => `${id}-${sufijo}`;
  // P6 (P6-8): con un mensaje no se pide fecha ni teléfono; la base toma la hora del mensaje.
  const conMensaje = paraConstancia.length > 0 && medio === "chat";
  const usaMensaje = pideEleccion && conMensaje;
  // P6-5: nunca una CLABE por mensaje; la clienta la pone en «Mi pedido» con un código a su correo.
  const reembolsoPorMensaje = usaMensaje && pideConstancia && destino === "reembolso" && reembolsoPor !== "mercadopago";

  /** El medio que va a la base; con «Por mensaje» y sin mensaje elegido lo avisa y da null. */
  function medioElegido(): MedioConstancia | null {
    if (medio !== "chat") return medio;
    if (elegido) return `chat:${elegido.id}` as const;
    avisar("Elige el mensaje de la clienta.");
    return null;
  }

  function elegir(m: MensajeConstancia) {
    setElegido(m);
    setNota(notaDeMensaje(m.id, m.texto));
  }

  function abrir(m: "tienda" | "clienta" | "preventa") {
    setModo(m);
    avisar(null);
  }

  function cancelarTienda() {
    if (!causa) {
      avisar("Elige la causa de la cancelación.");
      return;
    }
    // Con el selector escondido («Ya se resolvió fuera»), la constancia va como antes: WhatsApp (diseño 17.6).
    const medioConstancia = pideEleccion ? medioElegido() : "whatsapp";
    if (medioConstancia === null) return;
    if (reembolsoPorMensaje) {
      avisar(mensajeDeError("REEMBOLSO_POR_MENSAJE"));
      return;
    }
    if (fuera && nota.trim().length < 5) {
      avisar("Copia lo que eligió la clienta (mínimo 5 letras).");
      return;
    }
    if (fuera && !usaMensaje && !coincide) {
      avisar("Confirma que el teléfono del mensaje coincide con el del pedido.");
      return;
    }
    const constancia: Constancia | null = pideNota
      ? {
          medio: medioConstancia,
          // B7-quater T1 ([8]): vacía se manda vacía (la acción la manda nula); «hoy» en la tienda lo pone la base.
          // P6: con un mensaje, siempre vacía (la base guarda el día y la hora del mensaje).
          fecha: usaMensaje ? "" : fecha,
          telefono_coincide: pideEleccion && !usaMensaje && coincide,
          nota: nota.trim(),
          ...(destino === "reembolso" && reembolsoPor !== "mercadopago"
            ? { clabe: clabe.replace(/\D/g, ""), titular: titular.trim(), banco: banco.trim() }
            : {}),
          ...(destino === "fuera_del_sitio" ? { referencia: referencia.trim() } : {}),
        }
      : null;
    ejecutar(
      () =>
        cancelarPedidoAction({
          pedidoId,
          causa,
          notaInterna: notaInterna.trim(),
          destino: conPagoAprobado ? destino : "ofrecer_eleccion",
          constancia,
        }),
      `¿Cancelar este pedido? ${queSePasa}`,
    );
  }

  function cancelarClienta() {
    const origen = medioElegido();
    if (origen === null) return;
    if (nota.trim().length < 5) {
      avisar("Copia lo que dijo la clienta (mínimo 5 letras).");
      return;
    }
    if (!conMensaje && !coincide) {
      avisar("Confirma que el teléfono del mensaje coincide con el del pedido.");
      return;
    }
    ejecutar(
      () =>
        registrarCancelacionClientaAction({
          pedidoId,
          origen,
          // B7-quater T1 ([7]): vacío = ahora lo pone la base (now()), no el reloj de la computadora.
          // P6: con un mensaje, nulo (la base toma la hora del mensaje).
          avisadoEn: !conMensaje && fechaHora ? new Date(fechaHora).toISOString() : null,
          telefonoCoincide: !conMensaje && coincide,
          nota,
          itemIds: soloPreventa ? preventaIds : null,
        }),
      "¿Registrar que la clienta canceló? Ella elegirá qué hacer con su dinero.",
    );
  }

  function cancelarPreventa() {
    const origen = medioElegido();
    if (origen === null) return;
    if (nota.trim().length < 5) {
      avisar("Copia lo que dijo la clienta (mínimo 5 letras).");
      return;
    }
    if (!conMensaje && !coincide) {
      avisar("Confirma que el teléfono del mensaje coincide con el del pedido.");
      return;
    }
    const monto = Number(recibido);
    if (conComprobante && (!recibido.trim() || !Number.isFinite(monto) || monto <= 0)) {
      avisar("Escribe cuánto llegó del saldo en total.");
      return;
    }
    ejecutar(
      () =>
        cancelarSoloPreventaAction({
          pedidoId,
          origen,
          // B7-quater T1 ([7]): vacío = ahora lo pone la base (now()), no el reloj de la computadora.
          // P6: con un mensaje, nulo (la base toma la hora del mensaje).
          avisadoEn: !conMensaje && fechaHora ? new Date(fechaHora).toISOString() : null,
          telefonoCoincide: !conMensaje && coincide,
          nota,
          recibido: conComprobante
            ? {
                monto,
                fechaTransferencia, // vacía = hoy: la pone la base (B7-quater T1, [8])
                referencia: referenciaSaldo.trim() || undefined,
              }
            : null,
        }),
      `¿Cancelar solo la preventa? ${conComprobante ? "Se registra lo que llegó del saldo. " : ""}${queSePasaPreventa}`,
    );
  }

  if (modo === null) {
    return (
      <div className="space-y-2">
        {existencia === "entregada" ? (
          <p className="text-xs text-gris">{EXISTENCIA_ENTREGADA}</p>
        ) : tiendaPuede ? (
          <button type="button" className={`w-full ${CLASES.peligro}`} onClick={() => abrir("tienda")}>
            ✕ Cancelar pedido
          </button>
        ) : fuera ? (
          <p className="text-xs text-gris">Lo de existencia ya salió: solo la administradora puede cancelar el pedido.</p>
        ) : (
          <p className="text-xs text-gris">
            {conPagoAprobado
              ? "Este pedido tiene pagos aprobados: solo la administradora puede cancelarlo."
              : "La clienta ya transfirió parte de un pago: solo la administradora puede cancelarlo."}
          </p>
        )}
        {enCamino ? (
          <p className="text-xs text-gris">
            Si la clienta ya no quiere el paquete en camino, registra una devolución en{" "}
            <Link href="/panel/reembolsos?pestana=devoluciones" className="text-dorado-osc underline">
              Reembolsos
            </Link>
            .{paquete ? " Si el paquete de la preventa regresó y prefiere no recibirlo, cancela solo la preventa." : ""}
          </p>
        ) : null}
        {soloLaPreventa || paquete ? (
          <button type="button" className={`w-full ${CLASES.secundario}`} onClick={() => abrir("preventa")}>
            {SOLO_PREVENTA}
          </button>
        ) : !enCamino ? (
          <button type="button" className={`w-full ${CLASES.secundario}`} onClick={() => abrir("clienta")}>
            La clienta canceló…
          </button>
        ) : null}
      </div>
    );
  }

  const selectorMedio = (etiqueta: string) => (
    <div>
      <label htmlFor={campo("medio")} className={CLASES.etiqueta}>
        {etiqueta}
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
  );
  const elegirMensaje = (
    <ElegirMensaje nombre={campo("mensaje")} mensajes={paraConstancia} elegido={elegido?.id ?? null} onElegir={elegir} />
  );
  const casillaTelefono = (
    <label className="flex items-center gap-2 text-xs text-gris">
      <input type="checkbox" checked={coincide} onChange={(e) => setCoincide(e.target.checked)} />
      El teléfono del mensaje coincide con el del pedido
    </label>
  );
  const campoCuando = (
    <div>
      <label htmlFor={campo("cuando")} className={CLASES.etiqueta}>
        Cuándo avisó (vacío = ahora)
      </label>
      <input
        id={campo("cuando")}
        type="datetime-local"
        max={ahora}
        className={CLASES.campo}
        value={fechaHora}
        onChange={(e) => setFechaHora(e.target.value)}
      />
    </div>
  );
  const campoDijo = (
    <div>
      <label htmlFor={campo("dijo")} className={CLASES.etiqueta}>
        Qué dijo la clienta (copia su mensaje)
      </label>
      <textarea id={campo("dijo")} rows={2} className={CLASES.campo} value={nota} onChange={(e) => setNota(e.target.value)} />
    </div>
  );

  return (
    <div className="space-y-3">
      {modo === "tienda" ? (
        <>
          <div>
            <label htmlFor={campo("causa")} className={CLASES.etiqueta}>
              Causa de la cancelación
            </label>
            <select
              id={campo("causa")}
              className={CLASES.campo}
              value={causa}
              onChange={(e) => setCausa(e.target.value as CausaCancelacion | "")}
            >
              <option value="" disabled>
                Elige la causa
              </option>
              {causas.map((c) => (
                <option key={c.valor} value={c.valor}>
                  {c.texto}
                </option>
              ))}
            </select>
          </div>
          {conDineroParcial ? (
            <p className="rounded-sm border border-dorado bg-[#fdf3e0] px-3 py-2 text-xs text-dorado-osc">
              {/* B4 T14 (0048 §5.1): lo recibido entra a la bolsa; la compensación de la cancelación lo incluye. */}
              La clienta ya transfirió {pesos(recibidoParcial)} de un pago incompleto. Al cancelar se le ofrece
              devolverlo en la tienda web: ella elige reembolso o saldo a favor en «Mi pedido».
            </p>
          ) : null}
          {/* «Cancelar lo marcado…» de Preventa solo lo ve la administradora. */}
          {conPreventa && esAdministradora ? (
            <p className="text-xs text-gris">
              Si el proveedor canceló la preventa, no la canceles aquí: usa «Cancelar lo marcado…» en{" "}
              <a href="#preventa" className="text-dorado-osc underline">
                Preventa
              </a>
              .
            </p>
          ) : null}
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
          {conPagoAprobado ? (
            <div>
              <label htmlFor={campo("destino")} className={CLASES.etiqueta}>
                Qué pasa con su dinero
              </label>
              <select
                id={campo("destino")}
                className={CLASES.campo}
                value={destino}
                onChange={(e) => setDestino(e.target.value as DestinoCancelacion)}
              >
                {DESTINOS.map((d) => (
                  <option key={d.valor} value={d.valor}>
                    {d.texto}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {pideEleccion ? (
            <>
              {selectorMedio("¿Por dónde lo eligió?")}
              {conMensaje ? (
                elegirMensaje
              ) : (
                <>
                  <div>
                    <label htmlFor={campo("fecha")} className={CLASES.etiqueta}>
                      Fecha del mensaje (vacío = hoy)
                    </label>
                    <input
                      id={campo("fecha")}
                      type="date"
                      max={hoy}
                      className={CLASES.campo}
                      value={fecha}
                      onChange={(e) => setFecha(e.target.value)}
                    />
                  </div>
                  {casillaTelefono}
                </>
              )}
            </>
          ) : null}
          {pideNota ? (
            <div>
              <label htmlFor={campo("nota")} className={CLASES.etiqueta}>
                {destino === "fuera_del_sitio" && !fuera ? "Cómo se resolvió" : "Qué te dijo (copia su mensaje)"}
              </label>
              <textarea
                id={campo("nota")}
                rows={2}
                className={CLASES.campo}
                value={nota}
                onChange={(e) => setNota(e.target.value)}
              />
            </div>
          ) : null}
          {pideConstancia && destino === "reembolso" && reembolsoPor === "mercadopago" ? (
            <p className="text-xs text-gris">
              Lo cobrado entró por Mercado Pago: devuélvelo desde tu cuenta de Mercado Pago y, al marcarlo, anota el
              folio del pago. No hace falta la CLABE de la clienta.
            </p>
          ) : null}
          {reembolsoPorMensaje ? (
            <div className="space-y-2 rounded-sm border border-dorado bg-[#fdf3e0] px-3 py-2 text-xs text-dorado-osc">
              <p>{mensajeDeError("REEMBOLSO_POR_MENSAJE")}</p>
              <button type="button" className={CLASES.secundario} onClick={() => setDestino("ofrecer_eleccion")}>
                Ofrecerle elegir
              </button>
            </div>
          ) : null}
          {pideConstancia && destino === "reembolso" && reembolsoPor !== "mercadopago" && !reembolsoPorMensaje ? (
            <>
              <div>
                <label htmlFor={campo("clabe")} className={CLASES.etiqueta}>
                  CLABE (18 dígitos)
                </label>
                <input
                  id={campo("clabe")}
                  inputMode="numeric"
                  className={CLASES.campo}
                  value={clabe}
                  onChange={(e) => setClabe(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor={campo("titular")} className={CLASES.etiqueta}>
                  Titular de la cuenta
                </label>
                <input
                  id={campo("titular")}
                  className={CLASES.campo}
                  value={titular}
                  onChange={(e) => setTitular(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor={campo("banco")} className={CLASES.etiqueta}>
                  Banco
                </label>
                <input id={campo("banco")} className={CLASES.campo} value={banco} onChange={(e) => setBanco(e.target.value)} />
              </div>
            </>
          ) : null}
          {pideConstancia && destino === "fuera_del_sitio" ? (
            <div>
              <label htmlFor={campo("referencia")} className={CLASES.etiqueta}>
                Referencia (folio, recibo…)
              </label>
              <input
                id={campo("referencia")}
                className={CLASES.campo}
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
              />
            </div>
          ) : null}
          <p className="text-xs text-gris">{queSePasa}</p>
          <div className="flex gap-2">
            <button type="button" disabled={pendiente} className={`flex-1 ${CLASES.peligro}`} onClick={cancelarTienda}>
              ✕ Confirmar cancelación
            </button>
            <button type="button" disabled={pendiente} className={CLASES.secundario} onClick={() => setModo(null)}>
              Volver
            </button>
          </div>
        </>
      ) : modo === "preventa" ? (
        <>
          {selectorMedio("¿Por dónde avisó?")}
          {conMensaje ? (
            elegirMensaje
          ) : (
            <>
              {campoCuando}
              {casillaTelefono}
            </>
          )}
          {campoDijo}
          {conComprobante ? (
            <>
              <div>
                <label htmlFor={campo("recibido")} className={CLASES.etiqueta}>
                  Cuánto llegó del saldo en total (suma todas sus transferencias)
                </label>
                <input
                  id={campo("recibido")}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  className={CLASES.campo}
                  value={recibido}
                  onChange={(e) => setRecibido(e.target.value)}
                />
                {saldoYaLlego > 0 ? (
                  <p className="mt-1 text-xs text-gris">
                    Antes de esta transferencia ya habían llegado {pesos(saldoYaLlego)} de este saldo: van incluidos en
                    el total.
                  </p>
                ) : null}
              </div>
              <div>
                <label htmlFor={campo("fecha-transferencia")} className={CLASES.etiqueta}>
                  Fecha de la transferencia (vacío = hoy)
                </label>
                <input
                  id={campo("fecha-transferencia")}
                  type="date"
                  max={hoy}
                  className={CLASES.campo}
                  value={fechaTransferencia}
                  onChange={(e) => setFechaTransferencia(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor={campo("referencia-saldo")} className={CLASES.etiqueta}>
                  Referencia de la transferencia (opcional)
                </label>
                <input
                  id={campo("referencia-saldo")}
                  className={CLASES.campo}
                  value={referenciaSaldo}
                  onChange={(e) => setReferenciaSaldo(e.target.value)}
                />
              </div>
            </>
          ) : null}
          <p className="text-xs text-gris">{queSePasaPreventa}</p>
          <div className="flex gap-2">
            <button type="button" disabled={pendiente} className={`flex-1 ${CLASES.peligro}`} onClick={cancelarPreventa}>
              Registrar que canceló la preventa
            </button>
            <button type="button" disabled={pendiente} className={CLASES.secundario} onClick={() => setModo(null)}>
              Volver
            </button>
          </div>
        </>
      ) : (
        <>
          {selectorMedio("¿Por dónde avisó?")}
          {conMensaje ? (
            elegirMensaje
          ) : (
            <>
              {campoCuando}
              {casillaTelefono}
            </>
          )}
          {campoDijo}
          {preventaIds.length > 0 ? (
            <fieldset className="space-y-1 text-xs text-gris">
              <legend className={CLASES.etiqueta}>Qué cancela</legend>
              <label className="flex items-center gap-2">
                <input type="radio" name={campo("alcance")} checked={!soloPreventa} onChange={() => setSoloPreventa(false)} />
                Todo el pedido
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name={campo("alcance")} checked={soloPreventa} onChange={() => setSoloPreventa(true)} />
                Solo lo de preventa
              </label>
            </fieldset>
          ) : null}
          <div className="flex gap-2">
            <button type="button" disabled={pendiente} className={`flex-1 ${CLASES.peligro}`} onClick={cancelarClienta}>
              Registrar cancelación de la clienta
            </button>
            <button type="button" disabled={pendiente} className={CLASES.secundario} onClick={() => setModo(null)}>
              Volver
            </button>
          </div>
        </>
      )}
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}
