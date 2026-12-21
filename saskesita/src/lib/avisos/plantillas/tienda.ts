import { dia, fecha, num, pesos, sinVacios, type Plantilla } from "./componer";

const panelPedido = (id?: string) => (id ? `/panel/pedidos/${id}` : "/panel/pedidos");

// B7-bis T5: la forma de pago con su nombre (las etiquetas del panel), no el valor interno.
const METODO_PAGO: Record<string, string> = {
  transferencia_manual: "Transferencia manual",
  contra_entrega: "Contra entrega",
  mercadopago: "Mercado Pago",
  spei_auto: "SPEI automático",
};

export const tienda_pedido_nuevo: Plantilla = (r) => {
  const agrupados = (r.datos as { agrupados?: string[] }).agrupados;
  if (agrupados?.length)
    return {
      asunto: `${agrupados.length} pedidos nuevos`,
      titulo: "Pedidos nuevos",
      parrafos: [`Llegaron ${agrupados.length} pedidos: ${agrupados.join(", ")}.`],
      ruta: "/panel/pedidos",
    };
  return {
    asunto: `Pedido nuevo ${num(r)} · ${pesos(r.pedido?.total ?? 0)}`,
    titulo: "Pedido nuevo",
    parrafos: sinVacios([`Pedido ${num(r)} por ${pesos(r.pedido?.total ?? 0)}.`, r.pedido?.metodo_pago && `Forma de pago: ${METODO_PAGO[r.pedido.metodo_pago] ?? r.pedido.metodo_pago}.`]),
    ruta: panelPedido(r.pedido?.id),
  };
};

export const tienda_comprobante: Plantilla = (r) => ({
  asunto: `Comprobante por revisar · ${num(r)}`,
  titulo: "Comprobante por revisar",
  parrafos: [`El pedido ${num(r)} tiene un comprobante nuevo. Mientras está en revisión, el pedido no vence.`],
  ruta: "/panel/validacion-pagos",
});

export const tienda_pago_tardio: Plantilla = (r) =>
  r.datos.mercadopago === true
    ? {
        // D11 (3b): Mercado Pago acreditó un pago después de que la clienta canceló; no se reactiva.
        asunto: `Pago tardío de Mercado Pago · ${num(r)}`,
        titulo: "Pago tardío de Mercado Pago",
        parrafos: [
          `Mercado Pago acreditó un pago del pedido ${num(r)}, que la clienta ya había cancelado. No se reactiva: le ofrecimos elegir reembolso o saldo a favor.`,
        ],
        ruta: "/panel/reembolsos",
      }
    : {
        asunto: `Pago tardío por revisar · ${num(r)}`,
        titulo: "Pago tardío por revisar",
        parrafos: [`Llegó un comprobante del pedido cancelado ${num(r)}. Revisa si aún hay piezas para reactivarlo.`],
        ruta: "/panel/validacion-pagos",
      };

export const tienda_reembolso_por_transferir: Plantilla = (r) => {
  const c = r.compensaciones[0];
  // B4-bis T15 (0048 §10.3): al reactivar, aprobar_revision anula el reembolso de lo recibido que ya
  // estaba «por transferir» (datos.anulado). El render se arma al enviar: si el aviso de antes sale ya
  // con la compensación cancelada, tampoco dice «Transferir». Ya no se puede marcar como transferido.
  // B5 T7 (0049): _revertir_pena_preventa también lo anula (datos.pena_revertida): la clienta no
  // completó su pago; lo que llegó vuelve a contar para el saldo de su preventa.
  if (r.datos.anulado === true || c?.estado === "cancelada")
    return {
      asunto: `Reembolso anulado: no lo transfieras · ${num(r)}`,
      titulo: "Reembolso anulado",
      parrafos: sinVacios([
        c &&
          `Se anuló el reembolso de ${pesos(c.monto_transferir ?? c.monto_de_pago)} del pedido ${num(r)}${
            r.datos.anulado !== true
              ? ""
              : r.datos.pena_revertida === true
                ? ": se revirtió la pena de su preventa y ese dinero vuelve a contar para su saldo"
                : ": la clienta completó su pago y ese dinero pasó al pedido"
          }.`,
        "No lo transfieras. Si ya lo transferiste, ese dinero se contó dos veces: revisa el pedido y habla con la clienta.",
      ]),
      ruta: panelPedido(r.pedido?.id),
    };
  return {
    asunto: `Reembolso por transferir · ${num(r)}`,
    titulo: "Reembolso por transferir",
    parrafos: sinVacios([
      c &&
        (c.medio_devolucion === "mercadopago" // D12
          ? `Devolver ${pesos(c.monto_transferir ?? c.monto_de_pago)} desde tu cuenta de Mercado Pago (búscalo por el pedido ${num(r)}); marca el folio en el panel.`
          : `Transferir ${pesos(c.monto_transferir ?? c.monto_de_pago)}${c.clabe_ultimos4 ? ` a la CLABE terminada en ${c.clabe_ultimos4}` : ""}.`),
      c?.transferir_antes_de && `Plazo: ${fecha(c.transferir_antes_de)} (5 días hábiles).`,
    ]),
    ruta: "/panel/reembolsos",
  };
};

// solicitar_devolucion (3e) encola este tipo con devolucion_id: es una devolución, no una cancelación.
export const tienda_cancelacion_clienta: Plantilla = (r) => {
  const d = r.devolucion;
  return d
    ? {
        asunto: `La clienta quiere devolver piezas · ${num(r)}`,
        titulo: "Devolución de la clienta",
        parrafos: [
          `La clienta pidió devolver piezas del pedido ${num(r)}${d.enviar_antes_de ? ` y debe enviarlas antes del ${fecha(d.enviar_antes_de)}` : ""}.`,
        ],
        ruta: panelPedido(r.pedido?.id),
      }
    : {
        asunto: `La clienta canceló · ${num(r)}`,
        titulo: "Cancelación de la clienta",
        parrafos: [`La clienta canceló el pedido ${num(r)} desde «Mi pedido».`],
        ruta: panelPedido(r.pedido?.id),
      };
};

export const tienda_resumen: Plantilla = (r) => {
  const d = r.datos as { fecha?: string; secciones?: { titulo: string; elementos: string[] }[] };
  return {
    asunto: `Resumen del día${d.fecha ? ` ${dia(d.fecha)}` : ""}`,
    titulo: "Pendientes de hoy",
    parrafos: (d.secciones ?? []).map((s) => `${s.titulo} (${s.elementos.length}): ${s.elementos.join(", ")}`),
    ruta: "/panel",
  };
};

export const prueba: Plantilla = (r) => ({
  asunto: "Prueba de correo de la tienda web",
  titulo: "Correo de prueba",
  parrafos: [
    "Si te llegó este correo, los avisos de la tienda web funcionan.",
    (r.datos as { programado?: boolean }).programado
      ? "Esta prueba la mandó el proceso automático (cada 5 minutos)."
      : "Esta prueba salió en el momento.",
  ],
  ruta: "/panel/configuracion",
});
