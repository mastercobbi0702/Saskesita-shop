"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AvisoSimplificado } from "@/components/legal/AvisoSimplificado";
import {
  elegirCompensacionAction,
  pedirCodigoConfirmacionAction,
  reclamarCreditoAction,
} from "@/lib/datos/acciones-mi-pedido";
import { conFallo, mensajeDeError } from "@/lib/errores/codigos";
import { pesos } from "@/lib/formato";
import { ELEGIR_CIERRA_REACTIVAR, necesitaCodigo } from "@/lib/mi-pedido/reglas";
import type {
  CausaCompensacion,
  CompensacionMiPedido,
  OpcionCompensacion,
} from "@/lib/mi-pedido/tipos";
import { esClabeValida, normalizarClabe } from "@/lib/validacion";
import { ConfirmarConCodigo } from "./ConfirmarConCodigo";

/**
 * La clienta elige cómo recibir una compensación (§9.6, A.4, A.5). Reembolso:
 * siempre con un código atado a la CLABE. Saldo a favor, efectivo y abonar al
 * saldo: código solo por enlace. «Prefiero esperar»: nunca (`necesitaCodigo`).
 * Con el código ya pedido, la clienta puede pedir otro o cambiar su elección
 * sin recargar (residual 3). Cada llamada va en `conFallo` (residual 4).
 */
const CAUSA: Record<CausaCompensacion, string> = {
  proveedor: "la cancelación del proveedor",
  retraso: "el retraso de tu preventa",
  no_liquidado: "tu preventa no liquidada",
  pago_tardio: "un pago que llegó tarde",
  cancelacion_con_pago: "la cancelación de tu pedido pagado",
  excedente: "un pago de más",
  revocacion: "tu cancelación",
  defecto: "una pieza con defecto",
  paqueteria: "un problema con la paquetería",
  envio_no_prestado: "un envío que ya no hizo falta",
  bonificacion: "una bonificación",
  pago_incompleto: "lo que recibimos de tu pago incompleto",
};
const OPCION: Record<OpcionCompensacion, string> = {
  reembolso: "Reembolso a mi cuenta bancaria",
  credito: "Saldo a favor en la tienda",
  efectivo: "En efectivo, en un punto de entrega de Acapulco",
  esperar: "Prefiero esperar",
  abonar_saldo: "Abonarlo al saldo de mi preventa",
};
/** La bonificación no es un reembolso (B4 T9): «Transferencia a mi cuenta bancaria». */
function etiquetaOpcion(o: OpcionCompensacion, causa: CausaCompensacion, porMp: boolean): string {
  if (o !== "reembolso") return OPCION[o];
  if (causa === "bonificacion") return porMp ? "A mi cuenta de Mercado Pago" : "Transferencia a mi cuenta bancaria";
  return porMp ? "Reembolso a mi cuenta de Mercado Pago" : OPCION[o];
}
const CAJA = "mt-4 rounded-[12px] border border-linea bg-crema p-5";
const CAMPO = "mt-1 block w-full rounded-[10px] border border-linea bg-white px-3 py-2 text-[15px]";
const BOTON =
  "mt-4 inline-flex rounded-full border border-rosa-vivo bg-rosa-vivo px-[24px] py-[11px] text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-60";
const ENLACE = "ml-4 mt-4 text-[13px] text-tinta underline disabled:opacity-60";

export function EleccionCompensacion({
  numero,
  c,
  porSesion,
  haySesion,
  activo,
  consentimientoClabe = false,
  cierraReactivar = false,
}: {
  numero: string;
  c: CompensacionMiPedido;
  porSesion: boolean;
  haySesion: boolean;
  activo: boolean;
  consentimientoClabe?: boolean;
  /** B4 T14 (T&C 4.7): elegir saca lo recibido del pago; para reactivar tendría que transferir el total. */
  cierraReactivar?: boolean;
}) {
  const router = useRouter();
  const monto = c.monto_de_pago + c.monto_de_saldo;
  const [opcion, setOpcion] = useState<OpcionCompensacion | null>(null);
  const [clabe, setClabe] = useState("");
  const [titular, setTitular] = useState("");
  const [banco, setBanco] = useState("");
  const [codigo, setCodigo] = useState("");
  const [consiento, setConsiento] = useState(false);
  const [fase, setFase] = useState<"elegir" | "codigo" | "listo">("elegir");
  const [nota, setNota] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const idNota = useId();

  if (c.estado === "credito_pendiente_cuenta") {
    return (
      <div className={CAJA}>
        {/* B7-bis T1 (3): el saldo a favor emitido es `credito` (con el 10 % extra de un retraso). */}
        <h3 className="mb-2 font-serif text-[16px] text-tinta">Tienes {pesos(c.credito ?? monto)} de saldo a favor</h3>
        {haySesion ? (
          <ConfirmarConCodigo
            porSesion={false}
            textoBoton="Pasar el saldo a favor a mi cuenta"
            textoConfirmar="Confirmar"
            listo="Listo: el saldo a favor ya está en tu cuenta."
            // Revisión de B7 T8 (sobre B7 T5): recarga. Ya reclamado queda en `credito_emitido`: esta
            // tarjeta no sale, pero «Lo que sigue» dice «Pasamos $… a tu saldo a favor.» y deja de pedir
            // el resto de un pago incompleto (que ya no reactiva el pedido: RECIBIDO_YA_DEVUELTO).
            pedirCodigo={() => pedirCodigoConfirmacionAction(numero, c.id, "credito", null)}
            confirmar={(cod) => reclamarCreditoAction(c.id, cod ?? "")}
          />
        ) : (
          <p className="text-[13.5px] text-gris">
            Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y vuelve a abrir este enlace.{" "}
            <Link href="/registro" className="underline">
              Crear mi cuenta
            </Link>
          </p>
        )}
      </div>
    );
  }

  // D12: lo cobrado por Mercado Pago vuelve a su cuenta de Mercado Pago; no se pide CLABE.
  const porMp = c.reembolso_por === "mercadopago";
  const conClabe = opcion === "reembolso" && !porMp;
  // B4-bis T17 (T&C 9.4): la bonificación no es un reembolso; la CLABE es para enviar la bonificación.
  const bonificacion = c.causa === "bonificacion";

  /** Pide el código de esta elección (en reembolso queda atado a la CLABE). `true` si salió. */
  async function pedirCodigo(o: OpcionCompensacion, cuenta: string, otro: boolean): Promise<boolean> {
    const r = await conFallo(pedirCodigoConfirmacionAction(numero, c.id, o, conClabe ? cuenta : null));
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    const para = r.clabeUltimos4
      ? ` para enviar ${pesos(r.monto)} a la CLABE terminada en ${r.clabeUltimos4}`
      : o === "reembolso" && porMp
        ? ` para devolverte ${pesos(r.monto)} a tu cuenta de Mercado Pago`
        : "";
    setNota(`${otro ? "Te enviamos otro código" : "Te enviamos un código"} al correo de tu pedido${para}.`);
    return true;
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (!opcion) return;
    iniciar(async () => {
      setError(null);
      const cuenta = normalizarClabe(clabe);
      if (conClabe && (!esClabeValida(cuenta) || !titular.trim() || !banco.trim())) {
        return setError(
          esClabeValida(cuenta) ? "Escribe el titular y el banco de la cuenta." : mensajeDeError("CLABE_INVALIDA"),
        );
      }
      if (conClabe && consentimientoClabe && !consiento) {
        return setError(
          `Para enviarte ${bonificacion ? "tu bonificación" : "el reembolso"} necesitamos tu consentimiento para usar tu CLABE.`,
        );
      }
      if (fase === "elegir" && necesitaCodigo(opcion, porSesion)) {
        if (await pedirCodigo(opcion, cuenta, false)) setFase("codigo");
        return;
      }
      const r = await conFallo(
        elegirCompensacionAction(
          numero,
          c.id,
          opcion,
          fase === "codigo" ? codigo : null,
          conClabe ? cuenta : null,
          conClabe ? titular : null,
          conClabe ? banco : null,
        ),
      );
      if (!r.ok) return setError(r.error);
      setFase("listo");
      // Revisión de B7 T8: SIEMPRE recarga. La elección cambia más que esta tarjeta (lo que pide un pago
      // incompleto ya devuelto, el saldo que baja al abonar, renglones o el pedido cancelados por un
      // retraso) y elegir_compensacion no revalida nada. Del saldo a favor ya emitido, el «Listo» lo
      // pinta «Lo que sigue» desde la base («Pasamos $… a tu saldo a favor.»).
      router.refresh();
    });
  }

  /** H7: el código se gasta aunque el núcleo rechace; se pide otro con la misma elección. */
  function otroCodigo() {
    if (!opcion) return;
    iniciar(async () => {
      setError(null);
      setCodigo("");
      await pedirCodigo(opcion, normalizarClabe(clabe), true);
    });
  }

  function cambiarEleccion() {
    setError(null);
    setNota(null);
    setCodigo("");
    setFase("elegir");
  }

  return (
    <div className={CAJA}>
      <h3 className="mb-2 font-serif text-[16px] text-tinta">
        Tienes {pesos(monto)} a tu favor por {CAUSA[c.causa]}
      </h3>
      {cierraReactivar && fase !== "listo" ? (
        <p className="mb-2 text-[13.5px] text-tinta">{ELEGIR_CIERRA_REACTIVAR}</p>
      ) : null}
      {fase === "listo" ? (
        <p role="status" className="text-[13.5px] text-verde-osc">
          Listo, registramos tu elección.
        </p>
      ) : (
        <form onSubmit={enviar} noValidate>
          {fase === "elegir" ? (
            <fieldset>
              <legend className="text-[13.5px] text-tinta">¿Cómo quieres recibirlo?</legend>
              {c.opciones.map((o) => (
                <label key={o} className="mt-2 flex items-center gap-2 text-[14px] text-tinta">
                  <input type="radio" name={`opcion-${c.id}`} value={o} checked={opcion === o} onChange={() => setOpcion(o)} />
                  {etiquetaOpcion(o, c.causa, porMp)}
                  {o === "credito" && c.bono_pct > 0 ? ` (con ${c.bono_pct} % extra)` : ""}
                </label>
              ))}
              {opcion === "reembolso" && porMp ? (
                <p className="mt-3 text-[13px] text-gris">
                  Te lo devolvemos a la cuenta de Mercado Pago con la que pagaste; no necesitas darnos una CLABE.
                </p>
              ) : null}
              {conClabe ? (
                <div className="mt-3">
                  <label className="block text-[13.5px] text-tinta">
                    CLABE (18 dígitos)
                    <input value={clabe} onChange={(e) => setClabe(e.target.value)} inputMode="numeric" autoComplete="off" className={CAMPO} />
                  </label>
                  <label className="mt-2 block text-[13.5px] text-tinta">
                    Titular de la cuenta
                    <input value={titular} onChange={(e) => setTitular(e.target.value)} autoComplete="name" className={CAMPO} />
                  </label>
                  <label className="mt-2 block text-[13.5px] text-tinta">
                    Banco
                    <input value={banco} onChange={(e) => setBanco(e.target.value)} className={CAMPO} />
                  </label>
                  <AvisoSimplificado contexto="clabe" activo={activo} className="mt-2 text-[12px] text-gris" />
                  {consentimientoClabe ? (
                    <label className="mt-2 flex items-start gap-2 text-[13px] text-tinta">
                      <input type="checkbox" checked={consiento} onChange={(e) => setConsiento(e.target.checked)} required />
                      {`Doy mi consentimiento expreso para que la tienda use mi CLABE, titular y banco solo para enviarme ${bonificacion ? "esta bonificación" : "este reembolso"}.`}
                    </label>
                  ) : null}
                </div>
              ) : null}
            </fieldset>
          ) : (
            <>
              {nota ? (
                <p id={idNota} role="status" className="text-[13px] text-tinta">
                  {nota}
                </p>
              ) : null}
              <label className="mt-2 block text-[13.5px] text-tinta">
                Código de 6 dígitos
                <input
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  // Al pasar de «elegir» a «código» el foco va al campo y el aviso se lee con él.
                  autoFocus
                  aria-describedby={nota ? idNota : undefined}
                  className={`${CAMPO} w-[180px]`}
                />
              </label>
            </>
          )}
          <button type="submit" disabled={pendiente || !opcion || (fase === "codigo" && codigo.length !== 6)} className={BOTON}>
            {fase === "codigo" ? "Confirmar" : "Continuar"}
          </button>
          {fase === "codigo" ? (
            <>
              <button type="button" disabled={pendiente} onClick={otroCodigo} className={ENLACE}>
                Pedir otro código
              </button>
              <button type="button" disabled={pendiente} onClick={cambiarEleccion} className={ENLACE}>
                Cambiar mi elección
              </button>
            </>
          ) : null}
        </form>
      )}
      {/* B4 T9: en la bonificación misma no se repite que la conserva. */}
      {activo && c.causa !== "bonificacion" ? (
        <p className="mt-3 text-[12px] text-gris">
          Además, conservas la bonificación y los derechos que te da la Ley Federal de Protección al Consumidor.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 rounded-[10px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[13px] text-tinta">
          {error}
        </p>
      ) : null}
    </div>
  );
}
