import {
  PlantillaIncompleta,
  datosParaPagar,
  dia,
  fecha,
  mesAnio,
  num,
  pesos,
  sinVacios,
  type Contenido,
  type Plantilla,
  type Render,
} from "./componer";

// Copia: borrador legal §3.6 (avisos 1 a 4 y sus variantes A, A-MÍNIMO y B) y §3.8.
const fin = (iso?: string | null) => (iso ? `${fecha(iso)}, 23:59 (hora del Centro)` : "tu fecha límite");
/** «antes del 18 de diciembre…», o «antes de tu fecha límite» sin la fecha (nunca «antes del tu fecha límite»). */
const antesDel = (iso?: string | null) => (iso ? `antes del ${fin(iso)}` : "antes de tu fecha límite");

function productos(r: Render): string {
  const xs = r.renglones
    .filter((x) => x.es_preventa && (!x.cancelado_en || x.cancelacion_causa === "no_liquidado"))
    .map((x) => x.producto_nombre);
  return xs.join(", ") || "preventa";
}

/**
 * Revisión de T1 (borrador legal §3.6): el aviso 4 nombra y cuenta solo las preventas que se cayeron
 * (renglones `no_liquidado`), como la caja de «Mi pedido» (`mi_pedido.preventa_vencida`, 0047). Los
 * montos del render cuentan también las vivas: en un mixto con otra preventa ya pagada al 100 % (que
 * no se pierde y se le envía), el correo nombraba las dos y daba como pena lo adelantado de ambas.
 * Sin renglones vencidos (un render de prueba o viejo), lo del render.
 */
function lasQueSeCayeron(r: Render, p: { adelantado: number; minimo: number }) {
  const xs = r.renglones.filter((x) => x.es_preventa && x.cancelacion_causa === "no_liquidado");
  if (xs.length === 0) return { nombres: productos(r), adelantado: p.adelantado, minimo: p.minimo };
  const suma = (f: (x: (typeof xs)[number]) => number) => xs.reduce((s, x) => s + Math.round(Number(f(x)) * 100), 0) / 100;
  return {
    nombres: xs.map((x) => x.producto_nombre).join(", "),
    adelantado: suma((x) => x.anticipo_monto),
    minimo: suma((x) => x.anticipo_minimo ?? x.anticipo_monto),
  };
}

function preventaDe(r: Render) {
  if (!r.preventa) throw new PlantillaIncompleta(`${r.tipo}: faltan los montos de la preventa`);
  return r.preventa;
}

/** Variante de la pena según la regla del pedido (cláusula 6.9). */
function pierdes(r: Render): string {
  const p = preventaDe(r);
  if (r.pedido?.regla !== "retener") return "lo que pagaste queda como saldo a favor";
  return r.pedido.pena_tope === "anticipo_minimo"
    ? `pierdes el anticipo mínimo de ${pesos(p.minimo)}`
    : `pierdes lo que adelantaste (${pesos(p.adelantado)}); el envío no`;
}

export const preventa_llego: Plantilla = (r) => {
  const p = preventaDe(r);
  const pg = r.pago;
  if (!pg?.vence_en) throw new PlantillaIncompleta("preventa_llego: falta el plazo del saldo");
  const vigentes = r.terminos_vigentes;
  return {
    asunto: "¡Llegó tu preventa!",
    titulo: "¡Llegó tu preventa!",
    parrafos: sinVacios([
      `Tu ${productos(r)} ya está en la tienda. Paga tu saldo de ${pesos(p.saldo)} antes del ${fin(pg.vence_en)}. Si no alcanzas, tienes 3 días de gracia, hasta el ${fin(pg.gracia_hasta)}.`,
      `¿Ya no la quieres? Cancela en «Mi pedido» antes del ${fin(pg.gracia_hasta)} y te devolvemos lo que pagaste (${pesos(p.a_devolver)}).`,
      `Si no pagas ni cancelas, la preventa se cancela y ${pierdes(r)}.`,
      r.pedido?.es_mixto && "Lo de existencia te lo enviamos de todos modos.",
      r.pedido?.legado && r.pedido.regla === "retener" && vigentes &&
        `Desde el ${fecha(vigentes.publicado_en)}, nuestros términos dicen que si una preventa no se liquida ni se cancela a tiempo, se pierde lo adelantado, también en las compradas antes. Si ya no la quieres, cancela antes del ${fin(pg.gracia_hasta)} y te devolvemos el 100 %.`,
      datosParaPagar(r),
    ]),
  };
};

export const preventa_llego_pagada: Plantilla = (r) => ({
  asunto: `¡Llegó tu preventa! · ${num(r)}`,
  titulo: "¡Llegó tu preventa!",
  parrafos: [`Tu ${productos(r)} ya está en la tienda y está pagada. Te la enviamos pronto.`],
});

/**
 * B3-bis T23: si un comprobante del saldo se rechazó por «monto incompleto», lo que falta (regla
 * única, como «Mi pedido»; lo agrega el trabajador al enviar). 0 si no falta nada.
 */
const faltaDelSaldo = (r: Render) => Number(r.faltante_vigente ?? 0);

export const recordatorio_liquidar: Plantilla = (r) => {
  const p = preventaDe(r);
  const falta = faltaDelSaldo(r);
  return {
    asunto: `Te quedan 2 días para pagar tu saldo · ${num(r)}`,
    titulo: "Tu saldo vence pronto",
    parrafos: sinVacios([
      `Te quedan 2 días para ${falta > 0 ? `transferir los ${pesos(falta)} que faltan de tu saldo` : `pagar tu saldo de ${pesos(p.saldo)}`} (vence el ${fin(r.pago?.vence_en)}).`,
      `Si ya no la quieres, todavía puedes cancelar y recuperar lo que pagaste (${pesos(p.a_devolver)}).`,
      datosParaPagar(r, falta > 0 ? falta : undefined),
    ]),
  };
};

export const gracia_liquidar: Plantilla = (r) => {
  const p = preventaDe(r);
  const falta = faltaDelSaldo(r);
  return {
    asunto: `Tu plazo venció: tienes 3 días de gracia · ${num(r)}`,
    titulo: "Empiezan tus días de gracia",
    parrafos: sinVacios([
      `Tu plazo venció, pero tienes 3 días de gracia, hasta el ${fin(r.pago?.gracia_hasta)}. Paga ${falta > 0 ? `los ${pesos(falta)} que faltan de tu saldo` : pesos(p.saldo)} o cancela y recupera lo que pagaste (${pesos(p.a_devolver)}).`,
      `Si no haces ninguna de las dos cosas, la preventa se cancela y ${pierdes(r)}.`,
      datosParaPagar(r, falta > 0 ? falta : undefined),
    ]),
  };
};

function vencida(r: Render, extra: string | null): Contenido {
  const p = lasQueSeCayeron(r, preventaDe(r));
  const envio = r.compensaciones.find((c) => c.causa === "envio_no_prestado");
  const noLiq = r.compensaciones.find((c) => c.causa === "no_liquidado");
  // B4 T14 (0048 §10.5; T&C 8.3): lo que ya llegó del saldo en rondas de «monto incompleto» se le
  // devuelve aparte de la pena (texto nuevo, pendiente del abogado: ¿la pena de la 6.9 lo incluye?).
  const delSaldo = r.compensaciones
    .filter((c) => c.causa === "pago_incompleto")
    .reduce((s, c) => s + c.monto_de_pago, 0);
  // La regla que 3d APLICÓ (datos.regla): sin los tres avisos entregados no hay pena
  // aunque el pedido diga «retener» (cláusula 6.9).
  const aplicada = (r.datos as { regla?: string }).regla ?? r.pedido?.regla;
  const regla =
    aplicada !== "retener"
      ? `Lo que pagaste (${pesos(noLiq?.monto_base ?? p.adelantado)}) ya está en tu saldo a favor. No caduca.${
          noLiq?.estado === "credito_pendiente_cuenta"
            ? " Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido»."
            : ""
        }`
      : r.pedido?.pena_tope === "anticipo_minimo"
        ? `Como dice la cláusula 6.9 de nuestros términos, el anticipo mínimo de ${pesos(p.minimo)} no se devuelve.${
            noLiq ? ` Te devolvemos ${pesos(noLiq.monto_base)} que pagaste de más; elige cómo en «Mi pedido».` : ""
          }`
        : `Como dice la cláusula 6.9 de nuestros términos, lo que adelantaste (${pesos(p.adelantado)}) no se devuelve.`;
  return {
    asunto: `Cancelamos tu preventa · ${num(r)}`,
    titulo: "Cancelamos tu preventa",
    parrafos: sinVacios([
      `Cancelamos tu preventa de ${p.nombres} porque no recibimos tu saldo ni tu cancelación ${antesDel(r.pago?.gracia_hasta)}.`,
      regla,
      envio && aplicada === "retener" && `Te devolvemos ${pesos(envio.monto_base)} del envío; elige cómo en «Mi pedido».`,
      delSaldo > 0 && `Ya nos habías transferido ${pesos(delSaldo)} de tu saldo: te los devolvemos; elige cómo en «Mi pedido».`,
      extra,
      `Si no pudiste pagar o cancelar por una falla nuestra (por ejemplo, el sitio no te dejó subir tu comprobante o no te llegaron nuestros avisos), escríbenos: no aplicamos la pena y te damos un plazo nuevo (cláusula 6.9). Si ya habías transferido tu saldo ${antesDel(r.pago?.gracia_hasta)} y no subiste el comprobante, escríbenos con él y lo revisamos.`,
    ]),
  };
}

export const preventa_vencida: Plantilla = (r) => vencida(r, null);
// datos.existencia_enviada (3d): con true, lo de existencia ya salió con el envío extra.
export const preventa_vencida_envio: Plantilla = (r) => {
  const guia = r.pedido?.guia_existencia;
  return vencida(
    r,
    (r.datos as { existencia_enviada?: boolean }).existencia_enviada === true
      ? `Tus otras piezas ya van en camino: te las enviamos antes${guia ? `, con la guía ${guia}` : ""}.`
      : "Te enviamos tus otras piezas.",
  );
};

/** Borrador legal §3.8, correo «Tu preventa se atrasó: ¿qué prefieres?». */
export const mixto_atrasado: Plantilla = (r) => {
  const atrasadas = r.renglones.filter((x) => x.es_preventa && !x.cancelado_en);
  const fechaEst = atrasadas.find((x) => x.llegada_prometida)?.llegada_prometida;
  const costo = Number((r.datos as { costo_envio_extra?: number }).costo_envio_extra ?? 0);
  return {
    asunto: "Tu preventa se atrasó: ¿qué prefieres?",
    titulo: "Tu preventa se atrasó",
    parrafos: [
      `Tu ${atrasadas.map((x) => x.producto_nombre).join(", ") || "preventa"} no ha llegado en la fecha estimada (${fechaEst ? mesAnio(fechaEst) : "la que viste al comprar"}). Tus piezas en existencia siguen apartadas.`,
      costo > 0
        ? `Elige en «Mi pedido»: esperar y recibir todo junto, sin costo extra, o que te enviemos ya lo de existencia. Ese segundo envío cuesta ${pesos(costo)} y lo pagas tú; lo enviamos en cuanto verifiquemos ese pago.`
        : "Elige en «Mi pedido»: esperar y recibir todo junto, o que te enviemos ya lo de existencia, sin costo extra.",
      "Lo de preventa te llega después con el envío que ya pagaste.",
    ],
  };
};

// Copia: borrador legal §3.7 (correo de cambio de fecha; fase 5, cambiar_fecha_estimada).
// La promesa es la llegada_prometida del renglón: el último día del mes que vio al
// comprar, o el día de su compra si ese mes ya había pasado (T&C 6.12).
export const preventa_nueva_fecha: Plantilla = (r) => {
  const producto = typeof r.datos.producto === "string" ? r.datos.producto : null;
  const nueva = typeof r.datos.fecha_estimada === "string" ? r.datos.fecha_estimada : null;
  if (!producto || !nueva) throw new PlantillaIncompleta("preventa_nueva_fecha: faltan el producto o la fecha");
  const promesa = r.renglones.find(
    (x) => x.es_preventa && !x.cancelado_en && x.producto_nombre === producto,
  )?.llegada_prometida;
  return {
    asunto: `Nueva fecha estimada para tu ${producto}`,
    titulo: "Nueva fecha estimada",
    parrafos: sinVacios([
      `Nueva fecha estimada para tu ${producto}: ${mesAnio(nueva)}.`,
      promesa &&
        `Los 90 días para ofrecerte opciones se siguen contando desde la fecha que viste al comprar (${dia(promesa)}).`,
      "Si ya no quieres esperar, puedes cancelar en «Mi pedido» y te devolvemos el 100 %.",
    ]),
  };
};
