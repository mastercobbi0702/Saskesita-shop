import type { DatosLegales } from "@/lib/legales/textos-checkout";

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
