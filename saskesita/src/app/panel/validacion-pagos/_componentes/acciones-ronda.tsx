"use client";

import { useEffect, useRef, useState } from "react";
import { avisoDelRechazo, restoDeRonda } from "@/lib/comprobantes/revision";
import {
  aprobarRevisionAction,
  cerrarRevisionSinAvisoAction,
  rechazarRevisionAction,
  type ModoAprobacion,
  type MotivoCierre,
} from "@/lib/datos/acciones-revision";
import type { FilaRonda } from "@/lib/datos/comprobantes-admin";
import { MOTIVOS_RECHAZO, avisoAprobacion, textoCuadre } from "@/lib/comprobantes/revision-rapida";
import { mensajeDeError } from "@/lib/errores/codigos";
import { pesos } from "@/lib/formato";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";
import { useHoyTienda } from "../../_componentes/ahora-local";

type Abierto = null | "aprobar" | "compensar" | "rechazar" | "cerrar";

const TEXTO_CAIDA = "El pedido se cancela y se libera lo apartado: se registra el pago y nace una compensación para la clienta.";
/**
 * B5 T12 (6; T&C 8.2 y 8.3): el saldo en revisión con lo de existencia fuera. B5-bis T14: cancelar solo la
 * preventa ya no es «Registrar el pago y compensar» a secas, sino la acción con constancia del pedido.
 */
/**
 * B7-ter T1 (D-d; 0049, T&C 6.9): el saldo de una preventa que ya venció en un mixto que sigue con lo de
 * existencia. No hay preventa que surtir; «Registrar el pago y compensar» no cancela el pedido.
 */
export const TEXTO_SALDO_CAIDO =
  "Su preventa ya se canceló por no liquidarse y el pedido sigue con lo de existencia: no se cancela. Se registra el pago y nace una compensación con lo que transfirió; si la transferencia entró a más tardar el último día de su gracia, no hay pena y también se le devuelve todo lo que adelantó por la preventa.";
/**
 * B7-quater T1 ([3]; 0049): con la regla «saldo a favor» no hubo pena: lo adelantado ya está en su saldo a
 * favor y aprobar_revision solo devuelve lo que transfirió (antes la tarjeta decía lo mismo que con la pena).
 */
export const TEXTO_SALDO_CAIDO_EN_SALDO =
  "Su preventa ya se canceló por no liquidarse y el pedido sigue con lo de existencia: no se cancela. Se registra el pago y nace una compensación con lo que transfirió. Lo que adelantó por la preventa ya está en su saldo a favor: no se le devuelve otra vez.";
const TEXTO_SOLO_PREVENTA =
  "Si la clienta pidió cancelar solo la preventa, regístralo en el detalle del pedido con «Cancelar solo la preventa (la clienta lo pidió)».";

const MOTIVOS_CIERRE: { valor: MotivoCierre; texto: string }[] = [
  { valor: "no_corresponde", texto: "No corresponde a este pedido" },
  { valor: "duplicado", texto: "Está duplicado" },
];

/**
 * Acciones de una ronda (spec §8.1 «Botones», §3.6). «Registrar el pago y
 * compensar» sobre un pedido abierto es de la administradora; en un tardío las
 * dos opciones de cobro las ve también la auxiliar. «Cerrar sin aviso» es solo
 * de la administradora y solo en un tardío (0047 §5, SOLO_TARDIOS): con el
 * pedido abierto, lo que no cuadra se rechaza y la clienta recibe el motivo
 * (B3 T10, A/H2). Reactivar o compensar pide la fecha de la transferencia
 * (B3 T11, A/H12). La BD vuelve a revisar el rol de cada una.
 */
export function AccionesRonda({
  fila,
  tardio,
  esAdministradora,
  motivoNoReactivable,
  avisoTrasRecarga = false,
  reembolsoPorAnular = 0,
  existenciaFuera = false,
  saldoCaido = false,
  adelantadoEnSaldo = false,
}: {
  fila: FilaRonda;
  tardio: boolean;
  esAdministradora: boolean;
  motivoNoReactivable: string | null;
  /** Revisión rápida: después de recargar se anuncia «Aprobado SK-…» o «Pago registrado y compensado SK-…» (spec panel-hoy §3). */
  avisoTrasRecarga?: boolean;
  /**
   * B4-bis T15 (0048 §10.3): lo que ya llegó de este pago y está «por transferir» como reembolso
   * («pago_incompleto»). Aprobar lo anula (el dinero pasa al pedido): la tarjeta lo advierte antes.
   */
  reembolsoPorAnular?: number;
  /**
   * B4-bis T18b (0048 §10.3; T&C 8.3): la clienta ya tiene lo de existencia (o el pedido va en camino).
   * Con el pedido abierto, la BD rechaza «registrar y compensar» (PEDIDO_ESTADO_NO_VALIDABLE): no se
   * ofrece y se dice la salida que sí existe. B5 T12 y B5-bis T14: con el saldo en revisión, cancelar
   * solo la preventa va por el detalle del pedido, con la constancia (T&C 8.2 y 8.3).
   */
  existenciaFuera?: boolean;
  /**
   * B7-ter T1 (D-d; 0049): el saldo de una preventa que venció, con el pedido vivo con lo de existencia
   * (preventaCaida). «✓ Aprobar» no aplica (la BD responde PEDIDO_ESTADO_NO_VALIDABLE); la administradora
   * lo registra y compensa aunque lo de existencia ya haya salido.
   */
  saldoCaido?: boolean;
  /** B7-quater T1 ([3]): con `saldoCaido`, lo adelantado ya está en su saldo a favor (regla «saldo a favor»). */
  adelantadoEnSaldo?: boolean;
}) {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [abierto, setAbierto] = useState<Abierto>(null);
  const [coincide, setCoincide] = useState(true);
  const [recibido, setRecibido] = useState("");
  const [referencia, setReferencia] = useState("");
  const [fechaTransferencia, setFechaTransferencia] = useState("");
  const [motivo, setMotivo] = useState("");
  const [incompleto, setIncompleto] = useState(false);
  const [faltante, setFaltante] = useState("");
  const [motivoCierre, setMotivoCierre] = useState<MotivoCierre>("no_corresponde");
  const [nota, setNota] = useState("");
  const hoy = useHoyTienda();
  // El botón que se pulsó desaparece al cambiar de vista: el foco pasa a la vista nueva (no a <body>).
  const vista = useRef<HTMLDivElement>(null);
  const vistaPrevia = useRef(abierto);
  useEffect(() => {
    if (vistaPrevia.current === abierto) return;
    vistaPrevia.current = abierto;
    vista.current?.focus();
  }, [abierto]);

  // B3-bis T23: tras un rechazo de «monto incompleto», esta ronda trae el resto: se espera eso y,
  // si se captura lo recibido, es lo de esta ronda (se le suma lo que ya llegó: la BD pide el total).
  const resto = restoDeRonda(fila);
  // B5 T12 (6; T&C 8.2 y 8.3): con lo de existencia fuera y el comprobante del SALDO en revisión, la
  // clienta solo puede cancelar su preventa (escribiéndonos). B5-bis T14: eso se registra en el detalle
  // del pedido con la constancia («Cancelar solo la preventa (la clienta lo pidió)»); aquí se dice.
  const soloPreventa =
    !tardio &&
    existenciaFuera &&
    fila.concepto === "saldo" &&
    (fila.pedido_estado === "por_validar" || fila.pedido_estado === "preventa_anticipo");
  // B5 T13 (3): la ayuda de «Cuánto falta» solo recomienda «Registrar el pago y compensar» cuando ese
  // botón está a la vista (abajo, `sinCompensar`); si no, la salida que hay.
  // B7-ter T1 (D-d): el saldo de una preventa caída solo se registra y se compensa.
  const caido = !tardio && saldoCaido;
  const textoCaido = adelantadoEnSaldo ? TEXTO_SALDO_CAIDO_EN_SALDO : TEXTO_SALDO_CAIDO;
  const ofreceCompensar = (tardio || esAdministradora) && (tardio || caido || !existenciaFuera);
  const salidaSinFaltante = ofreceCompensar
    ? "recházala con «Otro…» o usa «Registrar el pago y compensar»."
    : existenciaFuera
      ? "recházala con «Otro…»."
      : "recházala con «Otro…» o pídele a la administradora que use «Registrar el pago y compensar».";

  const base = {
    pagoId: fila.pago_id,
    pedidoId: fila.pedido_id,
    comprobanteIds: fila.comprobantes.map((c) => c.id),
  };

  function abrir(cual: Abierto) {
    avisar(null);
    setAbierto(cual);
  }

  function aprobar(modo: ModoAprobacion) {
    const capturado = Number(recibido);
    if (!coincide && (!Number.isFinite(capturado) || capturado <= 0)) return avisar("Escribe el monto que recibiste.");
    // En centavos, como la BD (aprobar_revision rechaza un monto con más de 2 decimales).
    const monto = coincide ? fila.monto : resto ? Math.round((resto.yaLlego + capturado) * 100) / 100 : capturado;
    // B3 T11 (A/H12): reactivar o compensar pide la fecha; la BD también la exige (0047 §7).
    if ((tardio || modo === "registrar_y_compensar") && !fechaTransferencia)
      return avisar(mensajeDeError("FALTA_FECHA_TRANSFERENCIA"));
    ejecutar(
      () =>
        aprobarRevisionAction({
          ...base,
          montoRecibido: monto,
          referencia,
          modo,
          fechaTransferencia: fechaTransferencia || null,
        }),
      // Con el pedido abierto, compensar es una caída total (_caida_total): se cancela y se libera lo apartado.
      modo === "registrar_y_compensar" && !tardio
        ? `¿Registrar el pago y compensar? ${caido ? textoCaido : TEXTO_CAIDA}`
        : undefined,
      avisoTrasRecarga ? avisoAprobacion(modo, fila.numero) : undefined,
    );
  }

  function rechazar() {
    // En centavos, como la BD (round(p_faltante, 2)): 0.004 es 0 y 499.999 es 500.00.
    const falta = Math.round(Number(faltante) * 100) / 100;
    if (motivo.trim().length < 5) return avisar("Escribe el motivo (5 caracteres o más).");
    if (incompleto && !(falta > 0)) return avisar("Escribe cuánto falta.");
    // B3-bis T22: si falta todo el pago o más, no es «monto incompleto» (la BD da FALTANTE_INVALIDO).
    if (incompleto && falta >= fila.monto)
      return avisar(`Lo que falta debe ser menor que el total del pago (${pesos(fila.monto)}).`);
    ejecutar(
      () =>
        rechazarRevisionAction({
          ...base,
          motivo,
          montoIncompleto: incompleto,
          faltante: incompleto ? falta : null,
        }),
      undefined,
      avisoTrasRecarga ? `Rechazado ${fila.numero}` : undefined,
    );
  }

  function cerrar() {
    if (nota.trim().length < 5) return avisar("Escribe una nota (5 caracteres o más).");
    ejecutar(() => cerrarRevisionSinAvisoAction({ pagoId: fila.pago_id, motivo: motivoCierre, nota }));
  }

  const volver = (
    <button type="button" className={CLASES.secundario} disabled={pendiente} onClick={() => abrir(null)}>
      Volver
    </button>
  );

  if (abierto === "aprobar" || abierto === "compensar") {
    const compensar = abierto === "compensar";
    return (
      <div ref={vista} tabIndex={-1} className="mt-4 space-y-3 border-t border-linea pt-4">
        <p className={CLASES.titulo}>
          {compensar ? "Registrar el pago y compensar" : tardio ? "Reactivar" : "Aprobar"}
        </p>
        <label className="flex items-center gap-2 text-sm text-tinta">
          <input type="checkbox" checked={coincide} onChange={(e) => setCoincide(e.target.checked)} />
          ¿El monto coincide? {resto ? resto.texto : `Se esperaban ${pesos(fila.monto)}`}
        </label>
        {!coincide ? (
          <label className="block">
            <span className={CLASES.etiqueta}>{resto ? "Monto recibido en esta ronda" : "Monto recibido"}</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={recibido}
              onChange={(e) => setRecibido(e.target.value)}
              className={CLASES.campo}
            />
          </label>
        ) : null}
        {!coincide && textoCuadre(resto?.monto ?? fila.monto, Number(recibido)) ? (
          <p role="status" className="text-xs text-gris">
            {textoCuadre(resto?.monto ?? fila.monto, Number(recibido))}
          </p>
        ) : null}
        <label className="block">
          <span className={CLASES.etiqueta}>Clave de rastreo (opcional)</span>
          <input
            value={referencia}
            maxLength={120}
            onChange={(e) => setReferencia(e.target.value)}
            className={CLASES.campo}
          />
        </label>
        {tardio || compensar ? (
          <label className="block">
            <span className={CLASES.etiqueta}>Fecha de la transferencia (de tu estado de cuenta)</span>
            <input
              type="date"
              required
              aria-required
              max={hoy}
              value={fechaTransferencia}
              onChange={(e) => setFechaTransferencia(e.target.value)}
              className={CLASES.campo}
            />
          </label>
        ) : null}
        {compensar ? (
          <p className="text-xs text-gris">
            {tardio
              ? "El pedido no se surte: se registra el pago y nace una compensación para la clienta."
              : caido
                ? textoCaido
                : TEXTO_CAIDA}
          </p>
        ) : null}
        {!compensar && reembolsoPorAnular > 0 ? (
          <p role="note" className="rounded border border-linea bg-rosa-suave p-2 text-xs text-tinta">
            Hay un reembolso por transferir de {pesos(reembolsoPorAnular)} de lo que ya llegó de este pago. Si lo
            apruebas, ese reembolso se anula y el dinero pasa al pedido
            {/* Revisión de T15: «Reembolsos» es solo de la administradora; la auxiliar no puede entrar. */}
            {esAdministradora
              ? ": no lo transfieras. Si ya lo transferiste, márcalo primero como transferido en «Reembolsos»."
              : ". Antes de aprobar, confirma con la administradora que no lo haya transferido; si ya lo transfirió, ella lo marca primero como transferido en «Reembolsos»."}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={CLASES.aprobar}
            disabled={pendiente}
            onClick={() => aprobar(compensar ? "registrar_y_compensar" : "surtir")}
          >
            Confirmar aprobación
          </button>
          {volver}
        </div>
        <MensajesAccion pendiente={pendiente} error={error} />
      </div>
    );
  }

  if (abierto === "rechazar") {
    return (
      <div ref={vista} tabIndex={-1} className="mt-4 space-y-3 border-t border-linea pt-4">
        <p className={CLASES.titulo}>Rechazar la ronda</p>
        <div role="group" aria-label="Motivos frecuentes" className="flex flex-wrap gap-2">
          {MOTIVOS_RECHAZO.map((m) => (
            <button
              key={m.chip}
              type="button"
              aria-pressed={motivo === m.texto}
              onClick={() => {
                setMotivo(m.texto);
                // «El monto no coincide» es un pago de menos: se rechaza como `monto_incompleto`
                // (no gasta un intento de la clienta) y falta decir cuánto falta.
                if (m.incompleto) {
                  setIncompleto(true);
                  requestAnimationFrame(() => document.getElementById(`falta-${fila.pago_id}`)?.focus());
                }
              }}
              className={`min-h-11 rounded-full border px-3 text-xs text-tinta ${motivo === m.texto ? "border-rosa-vivo bg-rosa-suave" : "border-linea bg-white"}`}
            >
              {m.chip}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setMotivo("");
              document.getElementById(`motivo-${fila.pago_id}`)?.focus();
            }}
            className="min-h-11 rounded-full border border-linea bg-white px-3 text-xs text-tinta"
          >
            Otro…
          </button>
        </div>
        <label className="block">
          <span className={CLASES.etiqueta}>Motivo (lo verá la clienta)</span>
          <textarea
            id={`motivo-${fila.pago_id}`}
            rows={2}
            maxLength={500}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            className={CLASES.campo}
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-tinta">
          <input type="checkbox" checked={incompleto} onChange={(e) => setIncompleto(e.target.checked)} />
          Falta dinero (no gasta un intento)
        </label>
        {incompleto ? (
          <label className="block">
            <span className={CLASES.etiqueta}>Cuánto falta</span>
            <input
              id={`falta-${fila.pago_id}`}
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={faltante}
              onChange={(e) => setFaltante(e.target.value)}
              aria-describedby={`falta-ayuda-${fila.pago_id}`}
              className={CLASES.campo}
            />
          </label>
        ) : null}
        {incompleto ? (
          // B4-bis T15 (0048 §10.0): lo recibido es acumulado; con lo recibido ya ofrecido (o el pedido ya
          // cancelado, T18b), la BD no deja que una ronda posterior fije menos (FALTANTE_INVALIDO).
          // B4-bis T18b: si con lo ya devuelto llega al total, no falta nada: no es «monto incompleto».
          <p id={`falta-ayuda-${fila.pago_id}`} className="text-xs text-gris">
            Lo que falta de todo el pago ({pesos(fila.monto)}): cuenta todo lo que llegó en todas sus rondas,
            también lo que ya se le devolvió. Si ya se le devolvió lo que llegó y volvió a pagar una parte que, con
            lo devuelto, llega al total, no la rechaces por monto incompleto: {salidaSinFaltante}
          </p>
        ) : null}
        <p className="text-xs text-gris">{avisoDelRechazo(fila, tardio)}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={CLASES.peligro} disabled={pendiente} onClick={rechazar}>
            Confirmar rechazo
          </button>
          {volver}
        </div>
        <MensajesAccion pendiente={pendiente} error={error} />
      </div>
    );
  }

  if (abierto === "cerrar") {
    return (
      <div ref={vista} tabIndex={-1} className="mt-4 space-y-3 border-t border-linea pt-4">
        <p className={CLASES.titulo}>Cerrar sin aviso</p>
        <label className="block">
          <span className={CLASES.etiqueta}>Motivo del cierre</span>
          <select
            value={motivoCierre}
            onChange={(e) => setMotivoCierre(e.target.value as MotivoCierre)}
            className={CLASES.campo}
          >
            {MOTIVOS_CIERRE.map((mo) => (
              <option key={mo.valor} value={mo.valor}>
                {mo.texto}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Nota interna</span>
          <textarea
            rows={2}
            maxLength={500}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            className={CLASES.campo}
          />
        </label>
        <p className="text-xs text-gris">
          No se manda correo a la clienta. Úsalo solo si el comprobante está repetido o no es de este pedido. Si no
          aparece en tu cuenta, recházalo: la clienta recibe el motivo.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={CLASES.peligro} disabled={pendiente} onClick={cerrar}>
            Confirmar cierre
          </button>
          {volver}
        </div>
        <MensajesAccion pendiente={pendiente} error={error} />
      </div>
    );
  }

  const bloqueada = tardio && motivoNoReactivable !== null;
  // B4-bis T18b: con el pedido abierto y lo de existencia fuera, compensar no aplica (la BD lo rechaza;
  // B5-bis T14: también con el saldo en revisión, salvo con la constancia desde el pedido).
  const sinCompensar = !tardio && existenciaFuera && !caido;
  return (
    <div ref={vista} tabIndex={-1} className="mt-4 border-t border-linea pt-4">
      <div className="flex flex-wrap gap-2">
        {caido ? null : (
          <button
            type="button"
            className={CLASES.aprobar}
            disabled={pendiente || bloqueada}
            onClick={() => abrir("aprobar")}
          >
            {tardio ? "✓ Reactivar" : "✓ Aprobar"}
          </button>
        )}
        <button type="button" className={CLASES.peligro} disabled={pendiente} onClick={() => abrir("rechazar")}>
          ✕ Rechazar
        </button>
      </div>
      {bloqueada ? <p className="mt-2 text-xs text-gris">{motivoNoReactivable}</p> : null}
      {caido ? (
        <p className="mt-3 text-xs text-gris">
          Es el saldo de una preventa que ya se canceló por no liquidarse: no hay nada que surtir.
          {esAdministradora
            ? " Usa «Registrar el pago y compensar» para devolverle lo que transfirió (o abonárselo como saldo a favor)."
            : " Pídele a la administradora que use «Registrar el pago y compensar»."}
        </p>
      ) : null}
      {esAdministradora && sinCompensar ? (
        <p className="mt-3 text-xs text-gris">
          Lo de existencia ya salió: aprueba el pago; la preventa se devuelve con la revocación cuando la recibas.
          {soloPreventa ? ` ${TEXTO_SOLO_PREVENTA}` : ""}
        </p>
      ) : null}
      {(tardio || esAdministradora) && !sinCompensar ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={CLASES.secundario} disabled={pendiente} onClick={() => abrir("compensar")}>
            Registrar el pago y compensar
          </button>
          {esAdministradora && tardio ? (
            <button type="button" className={CLASES.secundario} disabled={pendiente} onClick={() => abrir("cerrar")}>
              Cerrar sin aviso
            </button>
          ) : null}
        </div>
      ) : null}
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}
