import Link from "next/link";
import { notFound } from "next/navigation";
import { AdjuntarComprobante } from "@/app/panel/validacion-pagos/_componentes/adjuntar-comprobante";
import { requiereRol } from "@/lib/auth/roles";
import { mensajesDePedidoPanel, mensajesParaConstancia } from "@/lib/chat/leer";
import { etiquetaConcepto, fechaHoraPanel } from "@/lib/comprobantes/revision";
import { obtenerPedido } from "@/lib/datos/admin";
import { preventaCaida } from "@/lib/datos/comprobantes-admin";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import {
  cargarExtrasPedido,
  casoPlazoNuevo,
  casoSaldoVencido,
  hoyCentro,
  recibidoSinRegistrar,
  resumirAccesos,
  resumirPreventa,
} from "@/lib/datos/pedido-detalle-admin";
import { cobroContraEntregaPendiente } from "@/lib/envios";
import { pesos } from "@/lib/formato";
import {
  baseBonificacion,
  esSupuestoBonificacion,
  ETIQUETA_CAUSA,
  ETIQUETA_ESTADO_COMPENSACION,
  SUPUESTOS_BONIFICACION,
  type CausaCompensacion,
  type EstadoCompensacion,
} from "@/lib/reembolsos/presentacion";
import { entregaEditable } from "@/lib/panel/correccion-envio";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { EstadoPago, Paqueteria } from "@/types/database";
import { AvisoTrasRecarga } from "../../_componentes/aviso-tras-recarga";
import { BadgeEstado, etiquetaMetodo } from "../../_componentes/etiquetas";
import { seOfreceAlVolver } from "./_componentes/al-volver";
import { CancelarPedido } from "./_componentes/cancelar-pedido";
import { CorregirEnvio } from "./_componentes/corregir-envio";
import { EnlaceYCorreo } from "./_componentes/enlace-y-correo";
import { HistorialPedido } from "./_componentes/historial-pedido";
import { MensajesPedido } from "./_componentes/mensajes-pedido";
import { PanelAccionesPedido } from "./_componentes/panel-acciones-pedido";
import { PaquetePorVolver } from "./_componentes/paquete-por-volver";
import { PlazoNuevoPreventa } from "./_componentes/plazo-nuevo-preventa";
import { PreventaPedido } from "./_componentes/preventa-pedido";
import { RegistrarBonificacion } from "./_componentes/registrar-bonificacion";
import { RondasPedido } from "./_componentes/rondas-pedido";

/**
 * Detalle de un pedido (spec pedido confiable §8.4): artículos, preventa,
 * rondas, historial (avisos y bitácora), pagos con su plazo, cliente con sus
 * enlaces, acciones de logística y cancelación. Las acciones solo de la
 * administradora se ocultan a la auxiliar; la BD es la que decide.
 */

const ESTADO_PAGO: Record<EstadoPago, string> = {
  pendiente: "Pendiente",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
};

const ORIGEN_CANCELACION: Record<string, string> = {
  panel: "desde el panel",
  plazo: "venció el plazo de pago",
  preventa_vencida: "preventa no liquidada",
  proveedor: "el proveedor canceló",
  retraso: "retraso de la preventa",
  sistema: "el sistema",
  sistema_anterior: "el sistema anterior",
  clienta: "la clienta canceló",
};

const SECCION = "rounded-md border border-linea bg-white p-6";
const TITULO = "mb-4 font-serif text-lg text-tinta";
// #9a4a4a y no text-rojo: AA sobre #fbedec (5.34 contra 4.14).
const ALERTA = "rounded-sm border border-rojo/40 bg-[#fbedec] px-3 py-2 text-xs text-[#9a4a4a]";

function plazoDe(pg: { estado: EstadoPago; vence_en: string | null; cerrado_en: string | null }): string | null {
  if (pg.cerrado_en) return `Cerrado el ${fechaHoraPanel(pg.cerrado_en)}`;
  if (pg.estado !== "pendiente") return null;
  return pg.vence_en ? `Vence el ${fechaHoraPanel(pg.vence_en)}` : "Esperando aviso (sin plazo todavía)";
}

/**
 * B7-bis T5: los días de gracia vigentes (`plazos.gracia_liquidar_dias`, los que lee
 * _revertir_pena_preventa), solo si hay un saldo que cerró el vencimiento o (revisión 2 de B7-ter T1,
 * D-d) la preventa de un pedido vivo cayó, cuyo saldo reabierto ya no tiene ese motivo; null si no se pudo leer.
 */
async function graciaDias(
  sb: Awaited<ReturnType<typeof createClient>>,
  pagos: { cerrado_motivo: string | null }[],
  caida: boolean,
): Promise<number | null> {
  if (!caida && !pagos.some((p) => ["preventa_vencida", "mixto_vencido"].includes(p.cerrado_motivo ?? ""))) return null;
  const { data } = await sb.from("configuracion").select("valor").eq("clave", "plazos").maybeSingle();
  const dias = Number((data?.valor as { gracia_liquidar_dias?: unknown } | null)?.gracia_liquidar_dias);
  return Number.isInteger(dias) && dias >= 0 ? dias : null;
}

/** Cómo se lee una compensación en el detalle (B4 T9: con las etiquetas de «Reembolsos y créditos»). */
function resumenCompensacion(c: { causa: string; estado: string; monto_de_pago: number; bonificacion_supuesto: string | null }) {
  const causa = Object.hasOwn(ETIQUETA_CAUSA, c.causa) ? ETIQUETA_CAUSA[c.causa as CausaCompensacion] : c.causa;
  const estado = Object.hasOwn(ETIQUETA_ESTADO_COMPENSACION, c.estado)
    ? ETIQUETA_ESTADO_COMPENSACION[c.estado as EstadoCompensacion].toLowerCase()
    : c.estado.replaceAll("_", " ");
  if (c.causa !== "bonificacion") return `${causa} · ${estado}`;
  const supuesto = SUPUESTOS_BONIFICACION.find((s) => s.valor === c.bonificacion_supuesto)?.etiqueta;
  return `${causa} ${pesos(c.monto_de_pago)} · ${estado}${supuesto ? ` · ${supuesto}` : ""}`;
}

export default async function PaginaPedidoDetalle({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ supuesto?: string }>;
}) {
  const personal = await requiereRol(["administradora", "auxiliar"]);
  const esAdministradora = personal.rol === "administradora";

  const { id } = await params;
  // B4 T9: desde «Reembolsos y créditos» se llega con el supuesto de la bonificación preseleccionado.
  const { supuesto } = await searchParams;
  const pedido = await obtenerPedido(id);
  if (!pedido) notFound();

  const supabase = await createClient();
  // pedido_accesos no tiene SELECT para authenticated (3a): service role DESPUÉS de requiereRol, solo agregados.
  // El respaldo de la regla del vencimiento mira compensaciones, que la auxiliar no lee (revisión de B7-ter T1).
  const servidor = crearClienteAdmin();
  const [extras, accesos, mensajesPedido, config, paraConstancia] = await Promise.all([
    cargarExtrasPedido(supabase, pedido.id, pedido.pagos.map((p) => p.id), servidor),
    resumirAccesos(servidor, pedido.id),
    mensajesDePedidoPanel(pedido.id),
    obtenerConfigCheckout(),
    mensajesParaConstancia(pedido.id),
  ]);

  const numero = pedido.numero.replace(/^#+/, "");
  const dir = pedido.direccion_envio;
  const tienePreventa = pedido.pedido_items.some((i) => i.es_preventa);
  const preventa = resumirPreventa(pedido.pedido_items, hoyCentro());
  const pendientes = new Set(pedido.pagos.filter((p) => p.estado === "pendiente").map((p) => p.id));
  // La misma condición que COMPROBANTE_POR_REVISAR en cancelar_pedido_panel (3b).
  const rondaEnRevision = (extras?.comprobantes ?? []).some(
    (c) => c.estado_revision === "en_revision" && pendientes.has(c.pago_id),
  );
  const pagoAbierto = pedido.pagos.some((p) => p.estado === "pendiente" && !p.cerrado_en);
  // B3 T12 (V9; T&C 4.7 y 4.8): «Esperando pago» no muestra pedidos cancelados; el
  // comprobante que llegó por WhatsApp se adjunta aquí y pasa a «Pagos tardíos».
  const pagoTardio =
    pedido.estado === "cancelado" && !rondaEnRevision
      ? pedido.pagos.find((p) => p.tipo === "transferencia_manual" && p.estado === "pendiente" && !p.cerrado_en)
      : undefined;
  // B7-bis T5 (inv:preventas/PV-09/11; T&C 6.9): el saldo que cerró el vencimiento no sale en
  // «Esperando pago» ni acepta el comprobante de la clienta. El que mandó por WhatsApp se adjunta
  // aquí con la fecha de su estado de cuenta, solo donde la BD lo acepta (casoSaldoVencido, las
  // condiciones de _revertir_pena_preventa, 0049); si no, se dice por qué.
  const saldoVencido =
    rondaEnRevision || !extras
      ? null
      : casoSaldoVencido(pedido, extras, await graciaDias(supabase, pedido.pagos, preventaCaida(pedido)));
  // Cancelado y sin ronda en revisión, Comprobantes no lo muestra: lo útil es «Adjuntar» en «Pagos» (B3-bis T20).
  // Revisión 2 de B7-ter T1 (D-d): tampoco el saldo caído de un mixto vivo ya reabierto (su ronda se
  // rechazó): no sale en «Esperando pago»; se adjunta aquí (saldoVencido.reabierto).
  const otroPagoAbierto = pedido.pagos.some(
    (p) => p.estado === "pendiente" && !p.cerrado_en && !(saldoVencido?.reabierto && p.id === saldoVencido.pagoId),
  );
  const verEnComprobantes = pagoAbierto && (rondaEnRevision || (pedido.estado !== "cancelado" && otroPagoAbierto));
  const cargoExtraPendiente = pedido.pagos.some(
    (p) => p.concepto === "envio_extra" && p.estado === "pendiente" && !p.cerrado_en,
  );
  const conPagoAprobado = pedido.pagos.some((p) => p.estado === "aprobado");
  // B4 T3 (C/H17): en camino solo cancela la administradora (7.3 o 7.4); a la auxiliar no se le muestra.
  const enCamino = pedido.estado === "enviado" || pedido.estado === "en_reparto";
  // B4 T10 (C/H8): mixto atrasado con lo de existencia ya enviado y vivo, esperando la preventa (el
  // criterio de cancelar_pedido_panel, 0048 §3.1): esas piezas van en camino o ya las tiene ella.
  const existenciaFuera =
    pedido.existencia_enviada_en !== null &&
    ["preventa_anticipo", "por_validar", "pagado", "en_preparacion"].includes(pedido.estado) &&
    pedido.pedido_items.some((i) => !i.es_preventa && !i.cancelado_en)
      ? pedido.existencia_entregada_en
        ? ("entregada" as const)
        : ("en_camino" as const)
      : null;
  // B5-bis T14 (T&C 8.2, 8.3 y 7.4; el criterio de cancelar_solo_preventa_panel): con lo de existencia
  // enviado y vivo, «Cancelar solo la preventa (la clienta lo pidió)» también con el comprobante del saldo
  // en revisión (registra lo que llegó) y con el paquete de la preventa en camino o de vuelta.
  const existenciaViva =
    pedido.existencia_enviada_en !== null && pedido.pedido_items.some((i) => !i.es_preventa && !i.cancelado_en);
  const saldoConRonda = existenciaViva
    ? pedido.pagos.find(
        (p) =>
          p.concepto === "saldo" &&
          p.estado === "pendiente" &&
          (extras?.comprobantes ?? []).some((c) => c.pago_id === p.id && c.estado_revision === "en_revision"),
      )
    : undefined;
  const pedidoCancelable =
    pedido.estado !== "entregado" && pedido.estado !== "cancelado" && (!enCamino || esAdministradora);
  // B4 T14: lo que llegó en rondas de «monto incompleto» entra a la bolsa; la cancelación se lo ofrece.
  const recibidoParcial = recibidoSinRegistrar(pedido.pagos, extras?.comprobantes ?? []);
  // Contra entrega con su cobro pendiente (también el tardío de T17).
  const cobroCE = cobroContraEntregaPendiente(pedido);
  // B4 T9 (C/H5; T&C 9.4, D8): la bonificación, en cualquier estado con algo pagado (0048 §5.3).
  const datosBonificacion = {
    // Al componente de cliente solo va lo que hace falta para la cuenta.
    pagos: pedido.pagos.map((pg) => ({ estado: pg.estado, monto: pg.monto, monto_recibido: pg.monto_recibido })),
    saldoAplicado: Number(pedido.saldo_aplicado ?? 0),
    recibidoParcial,
    subtotal: Number(pedido.subtotal),
    descuento: Number(pedido.descuento ?? 0),
    // B4-bis T16 (0048 §5.3): con piezas, la base es lo pagado por ellas (de una preventa sin
    // liquidar, el anticipo; una devuelta ya liquidada, completa).
    renglones: pedido.pedido_items.map((i) => ({
      id: i.id,
      nombre: i.variante_desc ? `${i.producto_nombre} (${i.variante_desc})` : i.producto_nombre,
      precio_unitario: Number(i.precio_unitario),
      cantidad: Number(i.cantidad),
      cancelado_en: i.cancelado_en,
      es_preventa: i.es_preventa,
      anticipo_monto: Number(i.anticipo_monto),
      saldo_monto: Number(i.saldo_monto),
      devuelta: (extras?.devoluciones ?? []).some(
        (d) => ["recibida", "compensada"].includes(d.estado) && (d.pedido_item_ids ?? []).includes(i.id),
      ),
    })),
  };
  const conBonificacion = esAdministradora && extras !== null && baseBonificacion(datosBonificacion, null) > 0;
  // B5 T8 (B/PV-06; T&C 6.9): «Dar plazo nuevo y avisarle», antes o después de la pena (0049 §PV-06).
  // Después de la pena, solo si el vencimiento retuvo lo adelantado (regla «retener», D9).
  const plazoNuevo = esAdministradora
    ? casoPlazoNuevo(pedido, extras?.sinPenaPreventa ?? false, extras?.reglaVencimiento ?? null)
    : null;

  return (
    <div>
      <header className="mb-6">
        <div className="mb-1 text-xs text-gris">
          <Link href="/panel/pedidos" className="hover:underline">
            Pedidos
          </Link>{" "}
          / #{numero}
        </div>
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-serif text-2xl text-tinta">Pedido #{numero}</h1>
          <BadgeEstado estado={pedido.estado} />
        </div>
        {/* B4-bis T17: lo que deja una acción tras la recarga dura (p. ej. «Se registró una bonificación…»). */}
        <AvisoTrasRecarga />
      </header>

      {pedido.estado === "cancelado" ? (
        <p className="mb-6 rounded-sm border border-linea bg-white px-4 py-3 text-sm text-gris">
          Se canceló{pedido.cancelado_en ? ` el ${fechaHoraPanel(pedido.cancelado_en)}` : ""}
          {pedido.cancelado_origen ? ` · ${ORIGEN_CANCELACION[pedido.cancelado_origen] ?? pedido.cancelado_origen}` : ""}
          {pedido.motivo_cancelacion ? ` · ${pedido.motivo_cancelacion}` : ""}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className={SECCION}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-serif text-lg text-tinta">Artículos del pedido</h2>
              <span className="text-xs text-gris">{pedido.pedido_items.length} producto(s)</span>
            </div>

            <ul className="divide-y divide-linea">
              {pedido.pedido_items.map((it) => (
                <li key={it.id} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <p className="text-tinta">{it.producto_nombre}</p>
                    {it.variante_desc ? <p className="text-xs text-gris">{it.variante_desc}</p> : null}
                    {it.es_preventa ? <p className="text-xs text-rosa-vivo">Preventa</p> : null}
                    {it.cancelado_en ? <p className="text-xs text-rojo">Renglón cancelado</p> : null}
                  </div>
                  <div className="flex items-center gap-6">
                    <span className="text-sm text-gris">×{it.cantidad}</span>
                    <span className="font-mono text-tinta">{pesos(it.precio_unitario * it.cantidad)}</span>
                  </div>
                </li>
              ))}
            </ul>

            <div className="mt-4 space-y-2 border-t border-linea pt-4 text-sm">
              <div className="flex justify-between text-gris">
                <span>Subtotal</span>
                <span className="font-mono">{pesos(pedido.subtotal)}</span>
              </div>
              {/* B7-bis T7 (P3/4): sin el descuento, subtotal + envío no daba el total; y sin el
                  saldo, el total no cuadraba con lo que se cobra. */}
              {Number(pedido.descuento ?? 0) > 0 ? (
                <div className="flex justify-between text-gris">
                  <span>Descuento</span>
                  <span className="font-mono">−{pesos(Number(pedido.descuento))}</span>
                </div>
              ) : null}
              <div className="flex justify-between text-gris">
                <span>Envío{pedido.paqueteria ? ` · ${pedido.paqueteria}` : ""}</span>
                <span className="font-mono">{pesos(pedido.envio_costo)}</span>
              </div>
              <div className="flex justify-between border-t border-linea pt-2 text-tinta">
                <span>Total</span>
                <span className="font-mono font-semibold">{pesos(pedido.total)}</span>
              </div>
              {Number(pedido.saldo_aplicado ?? 0) > 0 ? (
                <>
                  <div className="flex justify-between text-gris">
                    <span>Saldo a favor aplicado</span>
                    <span className="font-mono">−{pesos(Number(pedido.saldo_aplicado))}</span>
                  </div>
                  {/* B7-ter T2 ([26]): lo que de verdad se cobra, sin que la dueña tenga que restarlo. */}
                  <div className="flex justify-between text-tinta">
                    <span>Por cobrar</span>
                    <span className="font-mono font-semibold">
                      {pesos(Number(pedido.total) - Number(pedido.saldo_aplicado))}
                    </span>
                  </div>
                </>
              ) : null}
            </div>

            {tienePreventa ? (
              <div className="mt-4 rounded-sm border border-rosa-palo bg-rosa-suave/50 p-4 text-sm">
                <p className="mb-2 text-rosa-osc">🌸 Pedido en preventa</p>
                <div className="flex justify-between text-gris">
                  <span>Anticipo</span>
                  <span className="font-mono">
                    {pesos(pedido.pedido_items.reduce((s, i) => s + i.anticipo_monto, 0))}
                  </span>
                </div>
                <div className="flex justify-between text-gris">
                  <span>Saldo pendiente</span>
                  <span className="font-mono">{pesos(pedido.pedido_items.reduce((s, i) => s + i.saldo_monto, 0))}</span>
                </div>
              </div>
            ) : null}
          </section>

          {preventa.preventa.length > 0 ? (
            <PreventaPedido
              pedidoId={pedido.id}
              estado={pedido.estado}
              esAdministradora={esAdministradora}
              resumen={preventa}
              existencia={{
                listaEn: pedido.existencia_lista_envio_en,
                enviadaEn: pedido.existencia_enviada_en,
                guia: pedido.guia_existencia,
                cargoPendiente: cargoExtraPendiente,
                entregadaEn: pedido.existencia_entregada_en,
              }}
              paqueteria={pedido.paqueteria as Paqueteria | null}
              paraConstancia={paraConstancia}
            />
          ) : null}

          {/* Fuera de PreventaPedido: esa oculta sus acciones con el pedido cancelado (la pena lo deja así). */}
          {plazoNuevo ? (
            <PlazoNuevoPreventa pedidoId={pedido.id} esAdministradora={esAdministradora} conPena={plazoNuevo.conPena} />
          ) : null}

          <section aria-labelledby="titulo-rondas" className={SECCION}>
            <h2 id="titulo-rondas" className={TITULO}>
              Rondas de comprobantes
            </h2>
            {extras ? (
              <RondasPedido comprobantes={extras.comprobantes} pagos={pedido.pagos} />
            ) : (
              <p role="alert" className={ALERTA}>
                No se pudieron cargar los comprobantes. Recarga la página.
              </p>
            )}
          </section>

          <section aria-labelledby="titulo-historial" className={SECCION}>
            <h2 id="titulo-historial" className={TITULO}>
              Historial
            </h2>
            {extras ? (
              <HistorialPedido avisos={extras.avisos} bitacora={extras.bitacora} />
            ) : (
              <p role="alert" className={ALERTA}>
                No se pudo cargar el historial. Recarga la página.
              </p>
            )}
          </section>

          <section aria-labelledby="titulo-direccion" className={SECCION}>
            <h2 id="titulo-direccion" className={TITULO}>
              Dirección de envío
            </h2>
            {dir ? (
              <address className="not-italic text-sm leading-relaxed text-gris">
                <span className="text-tinta">{dir.nombre_destinatario}</span>
                <br />
                {dir.calle}
                <br />
                {dir.ciudad}, {dir.estado}
                <br />
                C.P. {dir.cp}
                {dir.telefono ? (
                  <>
                    <br />
                    Tel. {dir.telefono}
                  </>
                ) : null}
                {dir.punto_entrega ? (
                  <>
                    <br />
                    Punto de entrega: <span className="text-tinta">{dir.punto_entrega}</span>
                  </>
                ) : null}
              </address>
            ) : (
              <p className="text-sm text-gris">Sin dirección registrada.</p>
            )}
            {esAdministradora && entregaEditable(pedido) ? (
              <CorregirEnvio
                pedidoId={pedido.id}
                direccion={dir}
                telefono={pedido.telefono}
                metodoPago={pedido.metodo_pago}
              />
            ) : null}
          </section>
        </div>

        <div className="space-y-6">
          <section aria-labelledby="titulo-pagos" className={SECCION}>
            <h2 id="titulo-pagos" className={TITULO}>
              Pagos
            </h2>
            {pedido.pagos.length === 0 ? (
              <p className="text-sm text-gris">Sin pagos registrados.</p>
            ) : (
              <ul className="space-y-3">
                {pedido.pagos.map((pg) => {
                  const plazo = plazoDe(pg);
                  return (
                    <li key={pg.id} className="rounded-sm border border-linea bg-crema p-3 text-sm">
                      <div className="flex justify-between">
                        <span className="text-gris">{etiquetaMetodo(pg.tipo)}</span>
                        <span className="font-mono text-tinta">{pesos(pg.monto)}</span>
                      </div>
                      <div className="mt-1 flex justify-between text-xs">
                        <span className="text-gris">{etiquetaConcepto(pg.concepto)}</span>
                        <span className="text-dorado-osc">{ESTADO_PAGO[pg.estado]}</span>
                      </div>
                      <p className="mt-1 text-xs text-gris">Creado el {fechaHoraPanel(pg.creado_en)}</p>
                      {plazo ? <p className="text-xs text-gris">{plazo}</p> : null}
                      {pg.monto_recibido != null && pg.monto_recibido !== pg.monto ? (
                        <p className="text-xs text-gris">Recibido: {pesos(pg.monto_recibido)}</p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {pagoTardio ? (
              <div className="mt-4 space-y-2 border-t border-linea pt-4">
                <p className="text-xs text-gris">
                  ¿Te mandó su comprobante por WhatsApp? Adjúntalo: aparece en «Pagos tardíos» para reactivar o compensar.
                </p>
                <AdjuntarComprobante pagoId={pagoTardio.id} pedidoId={pedido.id} />
              </div>
            ) : null}
            {saldoVencido ? (
              <div className="mt-4 space-y-2 border-t border-linea pt-4">
                <p className="text-xs text-gris">{saldoVencido.texto}</p>
                {saldoVencido.adjuntar ? (
                  <AdjuntarComprobante
                    pagoId={saldoVencido.pagoId}
                    pedidoId={pedido.id}
                    pideFecha={saldoVencido.pideFecha}
                  />
                ) : null}
              </div>
            ) : null}
            {verEnComprobantes ? (
              <Link
                href={`/panel/validacion-pagos?${
                  pedido.estado === "cancelado" ? "pestana=tardios&" : rondaEnRevision ? "" : "pestana=esperando&"
                }pedido=${pedido.id}`}
                className="mt-3 inline-block text-xs text-dorado-osc hover:underline"
              >
                Ver en Comprobantes →
              </Link>
            ) : null}
          </section>

          <section aria-labelledby="titulo-cliente" className={SECCION}>
            <h2 id="titulo-cliente" className={TITULO}>
              Cliente
            </h2>
            <dl className="mb-4 space-y-3 text-sm">
              <div>
                <dt className="text-xs uppercase tracking-wider text-gris">Correo</dt>
                <dd className="break-all text-tinta">{pedido.email}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-gris">Teléfono</dt>
                <dd className="text-tinta">{pedido.telefono ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-gris">Tipo</dt>
                <dd className="text-tinta">{pedido.es_invitado ? "Compró como invitado" : "Cliente registrado"}</dd>
              </div>
            </dl>
            <EnlaceYCorreo
              pedidoId={pedido.id}
              email={pedido.email}
              accesos={accesos}
              esAdministradora={esAdministradora}
            />
          </section>

          <MensajesPedido datos={mensajesPedido} pedidoId={pedido.id} encendida={config.pedidoConfiableActivo} />

          <section className={SECCION}>
            <h2 className={TITULO}>Acciones</h2>
            <PanelAccionesPedido
              pedidoId={pedido.id}
              estadoActual={pedido.estado}
              metodoPago={pedido.metodo_pago}
              paqueteriaActual={pedido.paqueteria as Paqueteria | null}
              guiaActual={pedido.guia_tracking}
              guiaExistencia={pedido.guia_existencia}
              cobroContraEntregaPendiente={cobroCE}
            />
          </section>

          {pedido.regreso_pendiente_desde ? (
            <section aria-labelledby="titulo-paquete-por-volver" className={SECCION}>
              <h2 id="titulo-paquete-por-volver" className={TITULO}>
                Paquete por volver
              </h2>
              <p className="mb-3 text-sm text-gris">
                {/* B5-bis T14, revisión (7.4): con el pedido vivo solo se canceló la preventa (su paquete regresa). */}
                {pedido.estado === "cancelado" ? "Se canceló con el paquete en camino" : "Se canceló la preventa con su paquete en camino"}{" "}
                ({fechaHoraPanel(pedido.regreso_pendiente_desde)}). El inventario no se repuso: cuando el paquete
                regrese a la tienda, marca «Ya volvió» y las piezas vuelven a la venta. Si no regresa, marca «No volvió».
                {/* B6 T10 (1; T&C 8.7): de la preventa cancelada, el dinero se ofrece al registrarlo. */}
                {pedido.estado === "cancelado"
                  ? ""
                  : ` Al marcarlo (cualquiera de los dos) se le ofrece ${seOfreceAlVolver(Number(pedido.envio_costo))}.`}
              </p>
              <PaquetePorVolver pedidoId={pedido.id} />
            </section>
          ) : null}

          {pedidoCancelable ? (
            <section id="cancelar" aria-labelledby="titulo-cancelar" className={SECCION}>
              <h2 id="titulo-cancelar" className={TITULO}>
                Cancelar pedido
              </h2>
              <CancelarPedido
                pedidoId={pedido.id}
                rondaEnRevision={rondaEnRevision}
                conPagoAprobado={conPagoAprobado}
                esAdministradora={esAdministradora}
                preventaIds={preventa.mixto ? preventa.preventa.filter((i) => !i.cancelado_en).map((i) => i.id) : []}
                reembolsoPor={pedido.reembolso_por}
                enCamino={enCamino}
                conPreventa={preventa.porLlegar.length > 0}
                contraEntregaSinCobro={pedido.metodo_pago === "contra_entrega" && !conPagoAprobado}
                recibidoParcial={recibidoParcial}
                existencia={existenciaFuera}
                saldoEnRevision={saldoConRonda ? Number(saldoConRonda.monto) : null}
                saldoYaLlego={saldoConRonda ? recibidoSinRegistrar([saldoConRonda], extras?.comprobantes ?? []) : 0}
                paqueteDeLaPreventa={enCamino && existenciaViva}
                envioCosto={Number(pedido.envio_costo)}
                paraConstancia={paraConstancia}
              />
            </section>
          ) : null}

          {esAdministradora && extras && extras.compensaciones.length > 0 ? (
            <section className={SECCION}>
              <h2 className={TITULO}>Compensaciones</h2>
              <ul className="space-y-2 text-sm">
                {extras.compensaciones.map((c) => (
                  <li key={c.id} className="rounded-sm border border-linea bg-crema p-3">
                    <p className="text-tinta">{resumenCompensacion(c)}</p>
                    <p className="text-xs text-gris">
                      De su pago: {pesos(c.monto_de_pago)} · De saldo a favor: {pesos(c.monto_de_saldo)} ·{" "}
                      {fechaHoraPanel(c.creado_en)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {conBonificacion ? (
            <section id="bonificacion" aria-labelledby="titulo-bonificacion" className={SECCION}>
              <h2 id="titulo-bonificacion" className={TITULO}>
                Bonificación
              </h2>
              <RegistrarBonificacion
                pedidoId={pedido.id}
                numero={pedido.numero}
                datos={datosBonificacion}
                supuestoInicial={esSupuestoBonificacion(supuesto) ? supuesto : null}
              />
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
