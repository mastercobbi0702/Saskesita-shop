import { NOMBRE_PAQUETERIA } from "@/lib/checkout/entrega";
import { pesos } from "@/lib/formato";
import type { Paqueteria } from "@/types/database";

/**
 * Copia legal de la «versión fase 3» que vive en el código. Sale del borrador
 * docs/legal/2026-11-27-borrador-textos-legales.md (§2 Política, §3 ficha,
 * §4.4 casillas, §5 Ayuda). EL ABOGADO AÚN NO LO REVISA: solo se muestra con
 * `pedido_confiable.activo`, y cualquier corrección suya se hace aquí el mismo
 * día que se publica. Módulo puro (sin servidor): lo usan páginas y el checkout.
 */
export type ReglaNoLiquidada = "retener" | "saldo_a_favor";
export type PenaTope = "todo_lo_adelantado" | "anticipo_minimo";

export interface DatosLegales {
  correo: string;
  telefono: string;
  domicilio: string;
  /** Fecha de publicación de los Términos vigentes, p. ej. «1 de diciembre de 2026». */
  fechaPublicacion: string;
  horario: string;
  regla: ReglaNoLiquidada;
  penaTope: PenaTope;
  legado: ReglaNoLiquidada;
  /** «Estafeta $200.00, FedEx $250.00 y Correos de México $100.00». */
  tarifas13: string;
  tarifas4: string;
  /** Dirección de la página de recuperación, sin protocolo. */
  recuperacion: string;
  liquidarDias: number;
  graciaDias: number;
}

export function listaTarifas(t: Partial<Record<Paqueteria, number>>): string {
  const partes = (Object.keys(NOMBRE_PAQUETERIA) as Paqueteria[])
    .filter((p) => typeof t[p] === "number")
    .map((p) => `${NOMBRE_PAQUETERIA[p]} ${pesos(t[p] as number)}`);
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

/** Casilla 2 del checkout (docs/legal §4.4), con su variante. */
export function casillaPena(p: {
  regla: ReglaNoLiquidada;
  penaTope: PenaTope;
  anticipo: number;
  saldo: number;
  minimo: number;
  liquidarDias: number;
  graciaDias: number;
}): string {
  const inicio =
    `Acepto las condiciones de mi preventa: hoy pago ${pesos(p.anticipo)}; cuando llegue tendré ${p.liquidarDias} días desde el aviso, ` +
    `más ${p.graciaDias} de gracia, para pagar el saldo de ${pesos(p.saldo)} o cancelar y recuperar lo que pagué. ` +
    "Si no pago ni cancelo en ese plazo, la preventa se cancela y ";
  if (p.regla === "saldo_a_favor") return `${inicio}lo que pagué queda como saldo a favor, que no caduca (cláusula 6.9).`;
  if (p.penaTope === "anticipo_minimo") {
    return `${inicio}pierdo, como pena, el anticipo mínimo de ${pesos(p.minimo)}; lo demás que haya pagado me lo devuelven (cláusula 6.9).`;
  }
  return `${inicio}pierdo, como pena, todo lo que haya pagado por ella; el envío no forma parte de la pena (cláusula 6.9).`;
}

/** Último punto de «Tus derechos en una preventa» (docs/legal §3.2). */
export function importantePreventa(p: { regla: ReglaNoLiquidada; penaTope: PenaTope; minimo: number }): string {
  const inicio = "Importante: si no pagas el saldo ni cancelas antes de que terminen tus días de gracia, ";
  if (p.regla === "saldo_a_favor") return `${inicio}lo que pagaste queda como saldo a favor.`;
  if (p.penaTope === "anticipo_minimo") return `${inicio}pierdes el anticipo mínimo de ${pesos(p.minimo)}.`;
  return `${inicio}pierdes lo que adelantaste por esta preventa (el envío no).`;
}

/** Carrito mixto, versión larga (docs/legal §3.5). */
export function avisoMixto(llegada: string): string {
  return (
    `Tu pedido trae piezas en existencia y en preventa. Te lo enviamos completo cuando llegue la preventa (aprox. ${llegada}) y esté pagada. ` +
    "Si la preventa se cancela (porque tú la cancelas, porque el proveedor la cancela o porque no pagas el saldo a tiempo), te enviamos lo de existencia sin costo extra. " +
    "Si la preventa no llega en la fecha estimada, te preguntamos si prefieres esperar o que te enviemos ya lo de existencia; ese segundo envío lo pagas tú."
  );
}

function perdidaCorta(d: DatosLegales): string {
  if (d.regla === "saldo_a_favor") return "lo que pagaste queda como saldo a favor";
  if (d.penaTope === "anticipo_minimo") return "pierdes el anticipo mínimo que indicaba la ficha y lo que pagaste de más te lo devolvemos";
  return "pierdes lo que adelantaste por ella (el envío no)";
}

function legadoPolitica(d: DatosLegales): string {
  return d.legado === "retener"
    ? "También aplica a las preventas compradas antes de estos términos: te lo avisamos cuando llega tu pieza y hasta tu fecha límite puedes cancelar y recuperar el 100 %."
    : "Tampoco aplicamos la pena a las preventas compradas antes de estos términos: lo que pagaste queda como saldo a favor que no caduca o, si lo pides, te lo devolvemos.";
}

function noPagarNiCancelar(d: DatosLegales): string {
  const avisos = `**No pagar ni cancelar.** Te avisamos por correo cuando llega tu pieza, 48 horas antes de que venza tu plazo y cuando empiezan tus ${d.graciaDias} días de gracia.`;
  const resto =
    "Si tu pedido traía otras piezas, te las enviamos sin costo extra; si ya no queda nada por enviarte, te devolvemos lo que pagaste de envío.";
  if (d.regla === "saldo_a_favor") {
    return `2.3 ${avisos} Si al terminar la gracia no pagaste ni cancelaste, la preventa se cancela y lo que pagaste por ella queda como saldo a favor, que no caduca. Si compraste sin cuenta, crea una con el mismo correo de tu pedido y reclámalo con el código que te enviamos (sección 8.2). ${resto}`;
  }
  const pena =
    d.penaTope === "anticipo_minimo"
      ? "el anticipo mínimo que indicaba la ficha al comprar; lo que pagaste por encima de ese mínimo te lo devolvemos"
      : "todo lo que pagaste por ella; el envío no forma parte de la pena";
  return (
    `2.3 ${avisos} Si al terminar la gracia no pagaste ni cancelaste, la preventa se cancela y pierdes, como pena convencional, ${pena}. ` +
    `Es una condición que aceptaste por separado al pagar (Términos, cláusula 6.9). ${resto} ` +
    "No aplicamos la pena si alguno de los avisos no te llegó, si no pudiste pagar por una causa nuestra o por algo fuera de tu control y del nuestro. " +
    `${legadoPolitica(d)} Si ya habías transferido tu saldo a tiempo y no subiste el comprobante, escríbenos con él.`
  );
}

function combinacion(d: DatosLegales): string {
  if (d.regla === "saldo_a_favor") return "Solo si no haces nada, lo que pagaste queda como saldo a favor.";
  return d.penaTope === "anticipo_minimo"
    ? "Solo si no haces nada (ni pagas ni cancelas) al terminar tus días de gracia, pierdes el anticipo mínimo."
    : "Solo si no haces nada (ni pagas ni cancelas) al terminar tus días de gracia, pierdes lo que adelantaste.";
}

/** Política de cancelaciones, devoluciones y reembolsos (docs/legal §2), en el mini-formato de /panel/legales. */
export function politicaFase3(d: DatosLegales): string {
  const l = d.liquidarDias;
  const g = d.graciaDias;
  return [
    `Vigente desde el ${d.fechaPublicacion}. Aquí te explicamos qué pasa con tu compra y con tu dinero si cancelas, si cancelamos nosotros o si algo llega mal. Esta política forma parte de nuestros Términos y condiciones y no limita los derechos que te da la Ley Federal de Protección al Consumidor.`,
    "## Resumen: qué pasa con tu dinero",
    [
      "- **Cancelas tu compra** (desde que la haces hasta 5 días hábiles después de recibirla): te devolvemos el 100 % de lo que pagaste. Si ya te la enviamos, el envío de regreso lo pagas tú.",
      `- **Cancelas tu preventa** mientras sigue activa, incluidos tus ${l} días para pagar el saldo y tus ${g} días de gracia: recuperas el 100 % de lo que pagaste.`,
      `- **No pagas el saldo de tu preventa ni la cancelas a tiempo**: la preventa se cancela y ${perdidaCorta(d)}; lo de existencia te lo enviamos.`,
      "- **El proveedor cancela tu preventa**: eliges reembolso o saldo a favor con 10 % extra.",
      "- **Tu preventa se retrasa más de 90 días** de la fecha estimada: eliges reembolso, saldo a favor con 10 % extra o seguir esperando.",
      "- **Cancelamos tu pedido ya pagado, o tu pago llegó tarde y ya no hay piezas**: eliges reembolso o saldo a favor.",
      "- **Pagaste de más**: te avisamos. En preventa eliges si se abona a tu saldo o te lo devolvemos; en lo demás te lo devolvemos a más tardar 5 días hábiles después de que lo pidas.",
      "- **Tu pieza llegó dañada, incompleta o distinta**: cambio o reembolso, más una bonificación de al menos el 20 %.",
    ].join("\n"),
    `Te devolvemos por la misma forma en que pagaste: por transferencia o, si pagaste en efectivo contra entrega, en efectivo. Solo te damos saldo a favor si tú lo eliges${d.regla === "saldo_a_favor" ? ", salvo en una preventa no liquidada" : ""}. Además, en cualquier caso conservas la bonificación y los demás derechos que te da la ley (sección 3.3).`,
    "## 1. Tu derecho a cancelar",
    `1.1 Puedes cancelar cualquier compra (de existencia, de preventa o contra entrega) sin darnos un motivo, desde que la haces hasta 5 días hábiles después de recibirla. En una preventa, puedes cancelar con reembolso completo hasta las 23:59 (hora del Centro) del último de tus días de gracia, y hasta 5 días hábiles después de recibirla. Días hábiles: de lunes a viernes, sin contar los días de descanso obligatorio ni los días en que los bancos no abren.`,
    `1.2 Cancela en «Mi pedido», con el botón «Cancelar mi compra» (te enviamos un código a tu correo para confirmar), o escríbenos por correo a ${d.correo} o por WhatsApp al ${d.telefono} desde el correo o el teléfono de tu pedido. Tu cancelación cuenta desde que nos avisas. Puedes cancelar todo el pedido o solo tu preventa; para regresar solo algunas piezas de existencia, escríbenos por WhatsApp o correo.`,
    "1.3 Si aún no enviamos tu pedido, te devolvemos el 100 % de lo que pagaste, envío incluido (o lo que pagaste por tu preventa, si cancelas solo esa). Si ya nos transferiste y no habías subido tu comprobante, súbelo en «Mi pedido» o escríbenos y te lo devolvemos.",
    `1.4 Si ya te lo enviamos, regrésanos las piezas sin usar y con todo lo que traían (caja, empaques y accesorios) a ${d.domicilio}, por una paquetería con rastreo, o, si estás en Acapulco, entrégalas en persona en uno de nuestros puntos de entrega, en el día y la hora que acordemos por WhatsApp. Puedes abrir la caja para revisar tu pieza. El envío de regreso (paquetería y seguro) lo pagas tú; en un punto de entrega no hay costo. Tu cancelación cuenta desde que nos avisas; si no nos avisaste antes, cuenta el día en que entregas las piezas a la paquetería o en el punto de entrega. Después de avisarnos, mándalas o entrégalas dentro de 10 días hábiles.`,
    "1.5 Al recibirlas, las revisamos y te devolvemos lo que pagaste por ellas; si regresas todo el pedido, también el envío original. Si una pieza regresa dañada por uso, te mandamos fotos y solo descontamos el daño que podamos demostrar (Términos, cláusula 8.5). Te pagamos a más tardar 5 días hábiles después de recibirlas y de que confirmes tu cuenta.",
    "## 2. Preventas",
    `2.1 **Cancelar.** Puedes cancelar tu preventa mientras siga activa: antes de que llegue, durante tus ${l} días para pagar el saldo y durante tus ${g} días de gracia. Recuperas el 100 % de lo que pagaste por ella (y el envío, si ya no queda nada por enviarte). Si ya la recibiste, puedes cancelarla hasta 5 días hábiles después de recibirla y luego nos la regresas (sección 1).`,
    "2.2 La regla anterior, según la cual el anticipo no se reembolsaba si te arrepentías, ya no aplica, aunque hayas comprado con nuestros términos anteriores. Si en el último año perdiste un anticipo por esa regla, escríbenos y lo revisamos contigo.",
    noPagarNiCancelar(d),
    `2.4 **Cómo se combinan estas dos reglas.** Mientras tu preventa siga activa, cancelar siempre te devuelve todo. ${combinacion(d)} Si ya no quieres tu pieza, cancela antes: no te cuesta nada.`,
    "2.5 **El proveedor cancela.** Eliges reembolso por transferencia de lo que pagaste por esa pieza, o saldo a favor por ese monto más un 10 %.",
    "2.6 **Retraso.** Si pasan 90 días después del último día del mes estimado que viste al comprar y tu pieza no llega, te escribimos a más tardar 3 días hábiles después para que elijas: reembolso, saldo a favor con 10 % extra o seguir esperando. Si eliges esperar, ya no te volvemos a ofrecer el 10 % extra, pero puedes cancelar con reembolso completo.",
    "2.7 En 2.5 y 2.6, si tu pedido traía piezas de existencia, te las enviamos sin costo extra; si ya no queda nada por enviarte, también te devolvemos el envío. El 10 % extra es un beneficio nuestro y no sustituye la bonificación que te da la ley (sección 3.3).",
    "## 3. Si cancelamos nosotros",
    "3.1 Solo cancelamos tu pedido si la pieza se dañó o se perdió antes de enviártela, si no la tenemos por un error nuestro de inventario o si el proveedor canceló tu preventa. Te decimos el motivo y, si ya habías pagado, eliges reembolso o saldo a favor.",
    "3.2 Si venció tu plazo para pagar y subes tu comprobante en los 7 días naturales siguientes, reactivamos tu pedido si hay piezas; si no, eliges reembolso o saldo a favor. Si tu transferencia había entrado dentro de tu plazo, lo tratamos como una cancelación nuestra. Si pasan esos 7 días y sí nos transferiste, escríbenos: te devolvemos tu dinero.",
    "3.3 Si no te entregamos en el plazo que te ofrecimos, si cancelamos tu compra o si tu paquete se pierde o llega dañado, además puedes pedir una bonificación de al menos el 20 % de lo que pagaste, en dinero (artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor). Pídela por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días.",
    "## 4. Piezas con defecto, incompletas o distintas",
    "4.1 Si antes de enviarte tu pedido encontramos un defecto visible, te avisamos y eliges: recibirla con un descuento que acordemos, cambiarla por otra igual si la hay, o cancelar con reembolso completo.",
    "4.2 Si recibes una pieza distinta a la que compraste, incompleta o con un defecto de fábrica, avísanos por correo o WhatsApp dentro de los 2 meses siguientes a recibirla, con fotos o video. Eliges cambio por otra igual (si la hay) o reembolso de lo que pagaste por ella, además de una bonificación de al menos el 20 % de lo que pagaste por esa pieza. Te respondemos en 3 días hábiles, lo resolvemos en un máximo de 15 días desde tu aviso y nosotros pagamos los envíos.",
    "4.3 Si tiene un defecto oculto, también puedes pedir que te la cambiemos por otra igual, cancelar la compra o que te bajemos el precio, además de la bonificación de ley.",
    "4.4 Las piezas viajan desde el fabricante y su caja puede traer marcas leves del transporte. Si una pieza tiene un daño en su caja, lo decimos en su ficha antes de que compres y en el correo de confirmación. Si recibes una caja con un daño que no te advertimos, puedes cancelar o reclamar.",
    "## 5. Paquete dañado o perdido",
    "5.1 Si tu paquete llega dañado o abierto, o no llega, avísanos con fotos o video, de preferencia en las 48 horas siguientes a la entrega. Nosotros reclamamos a la paquetería y tú eliges: reposición, si la hay, o reembolso, además de la bonificación de la sección 3.3. No tienes que esperar a que la paquetería nos pague. Avisarnos después no te quita tus derechos.",
    "5.2 Te recomendamos grabar un video al abrir tu paquete.",
    "5.3 Si el paquete regresa porque la dirección que nos diste estaba mal, o porque la paquetería comprueba que intentó entregarlo y nadie lo recibió, el nuevo envío corre por tu cuenta. Si prefieres no recibirlo, puedes cancelar y te devolvemos lo que pagaste, menos el costo de ese envío fallido.",
    "## 6. Cómo pedir y recibir tu reembolso",
    "6.1 Pídelo en «Mi pedido» (el botón viene en nuestro correo). Nos das la CLABE (18 dígitos), el titular y el banco. Si no puedes entrar, escríbenos por WhatsApp desde el teléfono de tu pedido.",
    "6.2 Siempre te enviamos un código al correo de tu pedido; ese correo dice el monto y los últimos 4 dígitos de la CLABE. Si tú no lo pediste, no compartas el código y avísanos.",
    "6.3 Si no te llega el código, escríbenos por WhatsApp desde el teléfono de tu pedido; ese reembolso se transfiere al menos 24 horas después de registrarlo y te lo confirmamos por correo.",
    "6.4 Transferimos desde nuestro banco y te enviamos la referencia. Plazo: máximo 5 días hábiles después de que confirmes tu cuenta (y, si nos regresas piezas, de que las recibamos); lo que pagaste de más, máximo 5 días hábiles después de que lo pidas. Si pagaste en efectivo contra entrega, te devolvemos en efectivo en un punto de entrega, salvo que prefieras transferencia. Lo que hayas pagado con saldo a favor vuelve como saldo a favor.",
    "6.5 Si tu banco rechaza la transferencia, te avisamos y vuelves a elegir: otra cuenta o saldo a favor.",
    "6.6 Si elegiste reembolso, puedes cambiar a saldo a favor mientras no lo hayamos transferido; el saldo a favor ya no se cambia a transferencia.",
    "6.7 Usamos tu CLABE solo para ese reembolso y la borramos 60 días después de transferirte; conservamos solo el comprobante de la transferencia. Nunca te pediremos contraseñas, NIP ni pagos para recibir un reembolso.",
    "## 7. Pagos de más o de menos",
    "7.1 De más: te avisamos en cuanto lo verificamos. En una preventa eliges si lo abonamos a tu saldo (hasta cubrir el precio total) o te lo devolvemos; lo demás te lo devolvemos a más tardar 5 días hábiles después de que lo pidas (o como saldo a favor, si lo prefieres).",
    "7.2 De menos: si pagaste en partes, sube todos tus comprobantes antes de que los revisemos (hasta 3). Si lo que recibimos no alcanza, te decimos cuánto falta y tienes al menos 48 horas más para subir el resto.",
    "## 8. Saldo a favor",
    `8.1 Lo usas al pagar con tu sesión iniciada. Vale 1 año desde que lo emitimos y te avisamos por correo 30 días antes de que venza; el emitido antes del ${d.fechaPublicacion} no caduca, y tampoco el que te damos sin que lo hayas elegido.`,
    "8.2 Si compraste sin cuenta, crea una con el mismo correo de tu pedido y reclámalo con el código que te enviamos.",
    "## 9. Contacto y reclamaciones",
    [
      `- WhatsApp y teléfono: ${d.telefono}`,
      `- Correo: ${d.correo}`,
      `- Domicilio: ${d.domicilio}`,
      `- Horario: ${d.horario}. Te respondemos en un máximo de 3 días hábiles.`,
      "- Profeco: Teléfono del Consumidor 55 5568 8722 o 800 468 8722.",
    ].join("\n"),
  ].join("\n\n");
}

function perdidaAyuda(d: DatosLegales): string {
  if (d.regla === "saldo_a_favor") return "la preventa se cancela y lo que pagaste queda como saldo a favor";
  if (d.penaTope === "anticipo_minimo") {
    return "la preventa se cancela y pierdes el anticipo mínimo que indicaba la ficha; lo que hayas pagado de más te lo devolvemos";
  }
  return "la preventa se cancela y pierdes lo que adelantaste por ella (el envío no)";
}

/** Preguntas frecuentes de Ayuda (docs/legal §5). La de los puntos se queda en la página. */
export function preguntasAyuda(d: DatosLegales): { pregunta: string; respuesta: string }[] {
  const l = d.liquidarDias;
  const g = d.graciaDias;
  const legado =
    d.regla === "retener" && d.legado === "retener"
      ? " Esto aplica también a las preventas compradas antes de nuestros términos actuales."
      : "";
  return [
    {
      pregunta: "¿Cómo pago por transferencia y cuánto tiempo tengo?",
      respuesta: `Al confirmar tu pedido te damos los datos de nuestra cuenta; también te llegan por correo y están en «Mi pedido». Tienes 48 horas para pagar y subir tu comprobante en «Mi pedido», y te mandamos un recordatorio 24 horas antes de que venza tu plazo. En cuanto lo subes, tu pedido ya no vence mientras lo revisamos (${d.horario}). Si no podemos aceptarlo, te decimos por qué y tienes al menos 48 horas más para subir otro (la fecha exacta aparece en «Mi pedido»).`,
    },
    {
      pregunta: "¿Puedo pagar en varias transferencias? ¿Y si pagué de más o de menos?",
      respuesta: "Sí: sube todos tus comprobantes antes de que los revisemos (hasta 3) y los sumamos. Si falta algo, te decimos cuánto y tienes al menos 48 horas más para subir el resto. Si pagaste de más, te avisamos: en una preventa eliges si lo abonamos a tu saldo o te lo devolvemos; en lo demás te lo devolvemos por transferencia a más tardar 5 días hábiles después de que nos lo pidas (o como saldo a favor, si lo prefieres).",
    },
    {
      pregunta: "Se venció mi pedido, pero sí había transferido. ¿Pierdo mi dinero?",
      respuesta: "No. Tienes 7 días para subir tu comprobante en «Mi pedido». Si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor. Si tu transferencia había entrado a tiempo, lo tratamos como una cancelación nuestra. Y si ya pasaron los 7 días, escríbenos: te devolvemos tu dinero.",
    },
    {
      pregunta: "¿Cómo funciona el pago contra entrega?",
      respuesta: "Solo en Acapulco y solo para piezas en existencia (no para preventas). Apartamos tu pedido 72 horas corridas, fines de semana incluidos. Te escribimos por WhatsApp para quedar en uno de nuestros 4 puntos de entrega, y pagas al recibir, solo en efectivo. Si en ese plazo no se hace la entrega, el pedido se cancela.",
    },
    {
      pregunta: "¿Cómo funciona una preventa?",
      respuesta: `Apartas la pieza con el anticipo mínimo que indica la ficha (un monto o un porcentaje); puedes adelantar más o pagarla completa. La ficha te dice la fecha estimada de llegada a la tienda. Cuando llega te avisamos por correo y tienes ${l} días para pagar el resto, más ${g} días de gracia. Si pagaste el 100 %, te la enviamos en cuanto llega.`,
    },
    {
      pregunta: "¿Puedo cancelar mi compra, aunque sea una preventa?",
      respuesta: "Sí, y sin darnos explicaciones: desde que compras hasta 5 días hábiles después de recibir tu pedido. Hazlo en «Mi pedido» o escríbenos por correo o WhatsApp desde el correo o el teléfono de tu pedido. Te devolvemos el 100 % de lo que pagaste por transferencia (o como saldo a favor, si lo prefieres); si pagaste en efectivo contra entrega, te devolvemos en efectivo. Si ya te lo enviamos, regrésanos las piezas sin usar y con todo lo que traían (puedes abrir la caja para revisarlas); el envío de regreso lo pagas tú. En una preventa puedes cancelar y recuperar lo que pagaste hasta el último de tus días de gracia.",
    },
    {
      pregunta: "¿Qué pasa si no pago el saldo de mi preventa a tiempo?",
      respuesta: `Te avisamos tres veces por correo. Si al terminar tus ${g} días de gracia no pagaste ni cancelaste, ${perdidaAyuda(d)}.${legado} Si tu pedido también traía piezas en existencia, te las enviamos sin costo extra. Si ya no quieres la pieza, lo mejor es cancelar antes: así recuperas todo.`,
    },
    {
      pregunta: "¿Y si mi preventa se retrasa o el proveedor la cancela?",
      respuesta: "Si el proveedor la cancela, eliges reembolso de lo que pagaste o saldo a favor con 10 % extra. Si pasan 90 días de la fecha estimada que viste al comprar y no ha llegado, te escribimos para que elijas entre reembolso, saldo a favor con 10 % extra o seguir esperando; si eliges esperar, el 10 % extra ya no se vuelve a ofrecer. Si tu pedido también trae piezas en existencia, te preguntamos si prefieres esperar o recibirlas ya, pagando tú ese segundo envío. Ese 10 % es un beneficio nuestro: además puedes pedir la bonificación de la ley, de al menos el 20 % de lo que pagaste, por correo o por WhatsApp. Y recuerda que puedes cancelar con reembolso completo mientras tu preventa siga activa, es decir, hasta el último de tus días de gracia.",
    },
    {
      pregunta: "Mi pieza llegó dañada, incompleta o no es la que compré. ¿Qué hago?",
      respuesta: `Escríbenos por correo a ${d.correo} o por WhatsApp al ${d.telefono}, con fotos o video. Si el paquete llegó dañado o no llegó, reclamamos a la paquetería y tú eliges reposición o reembolso, y además puedes pedir la bonificación de la ley, de al menos el 20 % de lo que pagaste. Si la pieza es distinta, está incompleta o tiene un defecto de fábrica, tienes 2 meses desde que la recibes para avisarnos: eliges cambio o reembolso, más una bonificación de al menos el 20 %, y lo resolvemos en un máximo de 15 días. Los envíos de ese cambio los pagamos nosotros.`,
    },
    {
      pregunta: "¿Cómo pido un reembolso y cuánto tarda?",
      respuesta: "Desde «Mi pedido» (el botón viene en nuestro correo): nos das tu CLABE, el titular y el banco. Por seguridad te enviamos un código al correo de tu pedido; ese correo dice el monto y los últimos 4 dígitos de la CLABE. Transferimos desde nuestro banco en un máximo de 5 días hábiles y te mandamos la referencia. Si tu banco la rechaza, vuelves a elegir. Si no te llega el código o no puedes entrar a «Mi pedido», escríbenos por WhatsApp desde el teléfono de tu pedido.",
    },
    {
      pregunta: "¿Qué es el saldo a favor y cuánto dura?",
      respuesta: `Es dinero para tus próximas compras en la tienda web. Solo te lo damos en lugar de dinero si tú lo eliges. Lo usas al pagar con tu sesión iniciada. Vale 1 año desde que lo emitimos y te avisamos por correo 30 días antes de que venza; en tu cuenta ves la fecha de cada saldo. El saldo que ya tenías antes del ${d.fechaPublicacion} no caduca. Si compraste sin cuenta, crea una con el mismo correo de tu pedido para usarlo.`,
    },
    {
      pregunta: "Compré sin cuenta y perdí el enlace de «Mi pedido». ¿Cómo entro?",
      respuesta: `Cada correo que te enviamos trae un enlace nuevo, válido 30 días. Si no tienes ninguno vigente, entra a ${d.recuperacion}, escribe tu número de pedido y tu correo, y te enviamos un código de 6 dígitos que vale 15 minutos. Si no te llega, escríbenos por WhatsApp con tu número de pedido. No compartas tu enlace; si lo hiciste, genera uno nuevo en «Mi pedido».`,
    },
    {
      pregunta: "¿Cuánto cuesta el envío?",
      respuesta: `Depende de la paquetería y de cuántas piezas lleva tu pedido: de 1 a 3 piezas, ${d.tarifas13}; desde 4 piezas, ${d.tarifas4}. El checkout te dice el costo exacto antes de confirmar, y el envío es gratis desde el monto que indica el sitio.`,
    },
    { pregunta: "¿Emiten factura?", respuesta: "Por ahora la tienda no emite factura (CFDI)." },
  ];
}
