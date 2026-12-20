"use client";

import { useState } from "react";
import { elegirCompensacionAction, pedirCodigoConfirmacionAction } from "@/lib/datos/acciones-mi-pedido";
import { pesos } from "@/lib/formato";
import type { CompensacionMiPedido } from "@/lib/mi-pedido/tipos";
import { ConfirmarConCodigo } from "./ConfirmarConCodigo";

/** T&C 10.7, copiado del texto legal (R12). */
const TEXTO_10_7 =
  "Si eliges reembolso, puedes cambiar a saldo a favor mientras no te lo hayamos transferido. Si eliges saldo a favor, ya no se cambia a transferencia.";
const LISTO = "Listo. Tu saldo a favor ya está disponible en tu cuenta.";
/** Pedido sin cuenta: la base lo deja pendiente de cuenta (§9.6), como en «Tienes $… de saldo a favor». */
const LISTO_SIN_CUENTA =
  "Listo. Para usar tu saldo a favor, crea una cuenta o inicia sesión con el correo de este pedido y vuelve a abrir este enlace.";

/**
 * B4 T7 (C/H4; T&C 10.7 y 11.1, D7): el reembolso (o el efectivo) por transferir se cambia a saldo
 * a favor sin «Reabrir». Mismas reglas que la elección (`elegir_compensacion`): por enlace pide el
 * código del correo; con sesión basta confirmar. Revisión de B7 T8: recarga al terminar. Esta tarjeta
 * ya no sale, pero «Lo que sigue» dice «Pasamos $… a tu saldo a favor.» (o, sin cuenta, «Tienes $… de
 * saldo a favor»), y en un pago incompleto deja de pedir el resto, que ya no reactiva el pedido.
 * B4-bis T17: dice de cuánto sería el saldo a favor (`credito` de «Mi pedido», 0048 §12: el mismo
 * monto que pide el código), por enlace y con sesión.
 */
export function CambiarASaldo({
  numero,
  c,
  porSesion,
}: {
  numero: string;
  c: CompensacionMiPedido;
  porSesion: boolean;
}) {
  const [sinCuenta, setSinCuenta] = useState(false);
  return (
    <div className="mt-4 rounded-[12px] border border-linea bg-crema p-5">
      <h3 className="mb-2 font-serif text-[16px] text-tinta">¿Prefieres saldo a favor?</h3>
      <p className="text-[13.5px] text-gris">{TEXTO_10_7}</p>
      {c.credito !== undefined && c.credito > 0 ? (
        <p className="mt-2 text-[13.5px] text-tinta">{`Como saldo a favor recibirías ${pesos(Number(c.credito))}.`}</p>
      ) : null}
      <ConfirmarConCodigo
        porSesion={porSesion}
        textoBoton="Prefiero saldo a favor"
        textoConfirmar="Cambiar a saldo a favor"
        listo={sinCuenta ? LISTO_SIN_CUENTA : LISTO}
        pedirCodigo={() => pedirCodigoConfirmacionAction(numero, c.id, "credito", null)}
        confirmar={async (codigo) => {
          const r = await elegirCompensacionAction(numero, c.id, "credito", codigo, null, null, null);
          if (r.ok) setSinCuenta(r.estado === "credito_pendiente_cuenta");
          return r;
        }}
      />
    </div>
  );
}
