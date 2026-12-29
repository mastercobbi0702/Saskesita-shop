/**
 * Mensajes de los códigos de error estables de la fase 3 (mapa §3.7, más
 * MODO_INVALIDO y PEDIDO_INEXISTENTE de 3c). La BD devuelve el código
 * (`raise exception 'X'` o `{ok:false, error:'X'}`) y aquí se traduce.
 * Ningún mensaje revela si un pedido o un correo existen. Lo usan 3g, 3h, 3i y 3j.
 */
const MENSAJES = {
  // 3a
  SOLO_SERVIDOR: "Esta acción solo se puede hacer desde la tienda web.",
  ROL_INSUFICIENTE: "Tu usuario no tiene permiso para hacer esto.",
  TRANSICION_SOLO_POR_RPC: "Ese cambio de estado se hace con su botón propio.",
  RECHAZO_SOLO_POR_COMPROBANTE: "Para rechazar un pago, rechaza su comprobante.",
  PAGO_NO_ACEPTA_COMPROBANTE: "Este pago no se paga con comprobante.",
  PEDIDO_CERRADO: "Este pedido ya no permite este cambio.",
  LIMITE_COMPROBANTES:
    "Ya no puedes subir más comprobantes desde el sitio. Escríbenos y lo resolvemos contigo.",
  BOLSA_EXCEDIDA: "El monto supera lo que se puede devolver de este pedido.",
  DIA_FIJO_INMUTABLE: "Los días inhábiles oficiales no se pueden cambiar.",
  TERMINOS_INMUTABLES: "Una versión publicada de los términos no se puede cambiar.",
  VERSION_INVALIDA: "La versión debe tener la forma 1.0.",
  // 3b
  ANTICIPO_INVALIDO: "El anticipo no es válido.",
  ANTICIPO_FUERA_DE_RANGO:
    "El anticipo debe estar entre el mínimo y el precio de la pieza.",
  PREVENTA_SIN_FECHA:
    "Esta preventa todavía no tiene fecha estimada; por ahora no se puede apartar.",
  DEMASIADOS_PEDIDOS_SIN_PAGO:
    "Tienes pedidos sin pagar. Termínalos o espera a que venzan antes de crear otro.",
  // B7 T8 (decisión M8): las dos primeras oraciones de la cláusula 3.7 de los Términos, sin quitarles
  // nada (R12). El tope cuenta las preventas apartadas: «termínalos» no le sirve a quien espera sus
  // preventas por meses. El checkout pone junto el enlace para escribirnos (`escribenos`).
  DEMASIADOS_PEDIDOS_ABIERTOS:
    "Por seguridad, cada correo o teléfono puede tener a la vez hasta 3 pedidos esperando pago y hasta 6 pedidos abiertos (esperando pago, con comprobante en revisión o con preventa apartada). Si llegas al límite y quieres hacer otro pedido, escríbenos y lo resolvemos contigo.",
  METODO_NO_DISPONIBLE: "Esa forma de pago no está disponible por ahora.",
  FALTA_ACEPTAR_TERMINOS:
    "Para continuar, acepta los Términos y la Política de cancelaciones.",
  FALTA_ACEPTAR_PENA_PREVENTA: "Para apartar tu preventa, acepta sus condiciones.",
  REVISION_CAMBIO:
    "El comprobante cambió mientras lo revisabas. Vuelve a cargar la página.",
  MONTO_INSUFICIENTE: "El monto no alcanza.",
  REFERENCIA_REPETIDA: "Esa referencia ya se registró en otro pago.",
  NO_REACTIVABLE: "Este pedido ya no se puede reactivar.",
  // B4 T14 (0048 §10.3; T&C 4.7): ya se le devolvió lo que llegó de un pago incompleto; para
  // reactivar, lo recibido en total menos lo devuelto debe cubrir el pago.
  RECIBIDO_YA_DEVUELTO:
    "Ya se le devolvió lo que transfirió antes de cancelar. Para reactivar, el monto recibido debe ser todo lo que llegó de este pago y, sin lo devuelto, cubrirlo; si no alcanza, usa «Registrar el pago y compensar».",
  SIN_STOCK: "No hay suficiente inventario de alguno de los productos.",
  SIN_STOCK_TARDIO: "Las piezas de este pedido ya no están disponibles.",
  // Sirve a dos casos opuestos: el cobro del panel (no hay pago que cobrar) y «Ya lo recibí» (sí queda uno).
  ESTADO_NO_COBRABLE:
    "El pedido no está en un estado en que se pueda hacer esto; revisa si queda un pago pendiente.",
  COMPROBANTE_POR_REVISAR: "Hay un comprobante por revisar en este pedido.",
  CONSTANCIA_REQUERIDA: "Falta la constancia: medio, fecha y una nota.",
  MOTIVO_INVALIDO: "Elige un motivo de la lista.",
  // B4 T13 (0048 §2.3, §3.1 y §9.2): las notas dicen qué falló (antes caían en MOTIVO_INVALIDO).
  NOTA_REGRESO_INVALIDA: "Escribe qué pasó con el paquete (de 5 a 300 letras).",
  NOTA_INTERNA_LARGA: "La nota interna puede tener hasta 500 caracteres.",
  // B4-bis T17 (0048 §5.3): la nota de la bonificación, de más de 500.
  NOTA_LARGA: "La nota puede tener hasta 500 caracteres.",
  HORAS_FUERA_DE_RANGO: "Las horas están fuera del rango permitido.",
  // Ampliar plazos (decisiones D-A y D-C del usuario, 2026-11-30; 3i agrega las horas que quedan).
  TOPE_AMPLIACION: "Este pago ya no admite más ampliación: el tope es de 7 días (168 h) en total.",
  COMPROBANTE_EN_REVISION: "Este pago tiene un comprobante en revisión; primero apruébalo o recházalo.",
  PREVENTA_SIN_CONTRA_ENTREGA:
    "Las preventas se pagan por transferencia: tu anticipo aparta la pieza.",
  CUPON_NO_APLICA_PREVENTA: "Los cupones no aplican a pedidos con preventa.",
  // De 0004–0033, que la fila 3b del mapa conserva.
  METODO_NO_ES_EFECTIVO: "Este pedido no es de pago contra entrega.",
  // «Pagado» pasa por registrar_pago_efectivo (0033), que lanza este código.
  PEDIDO_CANCELADO: "Este pedido ya estaba cancelado; no se puede cobrar.",
  EMAIL_INVALIDO: "El correo no es válido.",
  VARIANTE_INEXISTENTE: "Una pieza de tu carrito ya no existe. Quítala e inténtalo de nuevo.",
  INVENTARIO_INEXISTENTE:
    "No encontramos el inventario de una de las piezas. Escríbenos por WhatsApp.",
  // De `crear_pedido` (0036); 3h los saca de la tabla local de `crearPedidoAction`.
  NOMBRE_REQUERIDO: "Falta tu nombre.",
  CARRITO_VACIO: "Tu carrito está vacío.",
  PAQUETERIA_INVALIDA: "Selecciona una paquetería válida.",
  METODO_INVALIDO: "Selecciona un método de pago válido.",
  DIRECCION_REQUERIDA: "Completa tu dirección de envío.",
  PRODUCTO_NO_DISPONIBLE: "Uno de los productos ya no está disponible.",
  CANTIDAD_EXCEDIDA: "Puedes pedir hasta 99 piezas de cada producto.",
  LIMITE_PIEZAS_EXCEDIDO: "Puedes pedir hasta 20 piezas por pedido.",
  CONTRA_ENTREGA_FUERA_ZONA: "El pago contra entrega solo está disponible en Acapulco.",
  CUPON_INVALIDO: "El cupón no es válido.",
  CUPON_EXPIRADO: "El cupón ya expiró.",
  CUPON_AGOTADO: "El cupón llegó a su límite de usos.",
  CUPON_MINIMO_NO_ALCANZADO: "Tu compra no alcanza el mínimo del cupón.",
  // 3c
  SIN_ACCESO:
    "No pudimos abrir este pedido. Abre el enlace de tu correo o recupéralo con tu correo.",
  PAGO_NO_PENDIENTE: "Este pago ya no espera comprobante.",
  ARCHIVO_INVALIDO:
    "No pudimos leer ese archivo. Sube una foto (JPG, PNG o WEBP) o un PDF de máximo 5 MB.",
  DEMASIADOS_INTENTOS: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
  CUOTA_DIARIA:
    "Por ahora no podemos recibir archivos. Escríbenos y lo resolvemos contigo.",
  CODIGO_INVALIDO: "El código no es válido o ya venció.",
  RUTA_INVALIDA: "No pudimos registrar ese archivo. Vuelve a subirlo.",
  REEMPLAZO_AJENO: "Solo puedes reemplazar un comprobante que subiste tú.",
  CORREO_INVALIDO: "El correo no es válido.",
  MODO_INVALIDO: "No pudimos registrar ese archivo. Vuelve a intentarlo.",
  PEDIDO_INEXISTENTE: "No encontramos ese pedido.",
  // 3d
  ANTICIPO_NO_VERIFICADO: "El anticipo de esta preventa aún no está verificado.",
  SIN_STOCK_PREVENTA: "No hay piezas de esta preventa para apartar.",
  HAY_COMPROBANTE_EN_REVISION:
    "Hay un comprobante en revisión; espera a que lo revisemos.",
  RENGLON_YA_LLEGO: "Esa pieza ya se registró como llegada.",
  // También sale con la preventa ya lista o sin preventa atrasada (0036 §D): el texto no afirma ninguna de las dos.
  MIXTO_NO_ATRASADO: "Por ahora no se puede pedir el envío de lo de existencia por separado.",
  EXISTENCIA_NO_LISTA: "El envío de lo de existencia aún no está pagado.",
  // Ya no sale desde la 0049 (B5 T1: se quitó «Sí viene, con fecha»); se queda porque
  // errores-codigos-sql escanea la 0036, que todavía lo lanza.
  FECHA_NO_MOVIDA: "Para descartarla así, primero cambia la fecha estimada.",
  // 3e
  SOLO_PREVENTA_CANCELABLE:
    "En línea puedes cancelar todo el pedido o solo la preventa. Para otras piezas, escríbenos.",
  FUERA_DE_PLAZO: "El plazo para hacer esto ya terminó. Escríbenos y lo revisamos.",
  AVISO_FUTURO: "La fecha del aviso no puede ser futura.",
  CLABE_INVALIDA: "La CLABE no es válida. Revisa sus 18 dígitos.",
  OPCION_NO_DISPONIBLE: "Esa opción ya no está disponible.",
  TELEFONO_NO_COINCIDE: "El teléfono debe coincidir con el del pedido.",
  DISPONIBLE_DESDE_FUTURO: "Este reembolso todavía no se puede transferir.",
  DEVOLUCION_NO_RECIBIBLE: "Esta devolución ya no se puede marcar así.",
  PUNTO_INVALIDO: "Elige uno de los puntos de entrega de Acapulco.",
  // Enmiendas de 3a, 3b, 3d y 3f (mapa §9)
  PAGO_SIN_COMPROBANTE: "Para aprobar este pago primero tiene que haber un comprobante en revisión.",
  PAGO_APROBADO_INMUTABLE: "Este pago ya está aprobado y no se puede cambiar.",
  PEDIDO_ESTADO_NO_VALIDABLE: "En el estado actual del pedido no se puede hacer esto.",
  PAGO_INEXISTENTE: "No encontramos ese pago.",
  METODO_NO_VALIDABLE_MANUALMENTE: "Este pago se confirma solo, desde su forma de pago.",
  VARIANTE_DUPLICADA: "Una pieza aparece dos veces en tu carrito. Revísalo e inténtalo de nuevo.",
  RENGLON_INVALIDO: "Esa pieza no se puede elegir para esta acción.",
  OFERTA_NO_DESCARTABLE: "Esa propuesta ya no se puede descartar.",
  AVISO_NO_ENVIADO: "Ese correo todavía no se ha enviado.",
  RESULTADO_INVALIDO: "No pudimos registrar el resultado del correo.",
  // 3i: los de las RPC del panel y del saldo de preventa (0036) que caían al genérico.
  NO_AUTENTICADO: "Inicia sesión para continuar.",
  NO_AUTORIZADO: "Tu usuario no tiene permiso para hacer esto.",
  PAGO_APROBADO_NO_RECHAZABLE: "Este pago ya está aprobado y no se puede rechazar.",
  PAGO_RECHAZADO_NO_APROBABLE:
    "Este pago ya se rechazó; la clienta tiene que subir otro comprobante.",
  PAGO_NO_ES_SALDO: "Este pago no es el saldo de una preventa.",
  PEDIDO_CONFIABLE_INACTIVO: "Esta función todavía no está activa en la tienda web.",
  PEDIDO_NO_LIQUIDABLE: "Este pedido no se puede liquidar ahora.",
  PEDIDO_NO_PROPIO: "No encontramos ese pedido.",
  PREVENTA_NO_LISTA: "La preventa todavía no está lista para liquidar.",
  SIN_PAGO: "No encontramos un pago para esto.",
  SIN_SALDO_PENDIENTE: "Este pedido no tiene saldo pendiente.",
  // Fase 5 (preventas). El checkout arma el mensaje con números desde error.details
  // (src/lib/preventas/estado.ts, errorDePreventa); estos son los de respaldo.
  PREVENTA_CERRADA: "Esta preventa ya cerró.",
  PREVENTA_SIN_CUPO: "Ya no quedan lugares en esta preventa.",
  PREVENTA_LIMITE_PERSONA: "Llegaste al límite de piezas por persona de esta preventa.",
  FUERA_DE_TURNO:
    "Hay un pedido más antiguo esperando esta pieza. Registra la llegada desde «Preventas» para respetar el orden.",
  PIEZAS_INVALIDAS: "Escribe cuántas piezas llegaron, de 0 a 999.",
  NO_ES_PREVENTA: "Este producto no está en preventa.",
  FECHA_INVALIDA: "La fecha estimada tiene que ser posterior a hoy.",
  NO_ESTA_EN_FILA: "Ese pedido ya no está esperando esta pieza en la fila.",
  // B2 «antes de encender» (0046): checkout, contra entrega y catálogo.
  PRECIO_CAMBIO: "El total de tu pedido cambió; revisa tu resumen antes de confirmar.",
  TELEFONO_REQUERIDO: "Para pago contra entrega necesitamos tu WhatsApp (10 dígitos).",
  PAIS_ORIGEN_REQUERIDO: "Para publicar el producto, escribe su país de origen.",
  // B3 «antes de encender» (0047): la marca «Me escribió a tiempo» (solo el panel la ve).
  PAGO_CON_INTENTOS:
    "La clienta todavía puede subir comprobantes desde el sitio; esto solo se marca cuando ya no puede subir más (3 rechazos u 8 comprobantes).",
  ESCRIBIO_FUERA_DE_PLAZO: "Solo se marca si te escribió antes de que venciera su plazo.",
  ESCRIBIO_ANTES_DEL_PEDIDO: "La hora del mensaje es anterior al pedido; revisa la fecha y la hora.",
  // B3 (0047): «Cerrar sin aviso» solo en pagos tardíos (solo el panel lo ve).
  SOLO_TARDIOS:
    "«Cerrar sin aviso» solo se usa en pagos tardíos. En un pedido abierto, rechaza el comprobante: la clienta recibe el motivo y 48 horas más.",
  // B3 (0047): fecha de la transferencia al reactivar o compensar (solo el panel lo ve).
  FALTA_FECHA_TRANSFERENCIA: "Escribe la fecha de la transferencia (la de tu estado de cuenta).",
  FECHA_TRANSFERENCIA_INVALIDA: "La fecha de la transferencia no puede ser anterior al pedido ni posterior a hoy.",
  // B3-bis T22 (0047 §5): el faltante de «monto incompleto» (solo el panel lo ve).
  // B4-bis T15: tampoco más de lo que ya faltaba si lo recibido ya se le ofreció (0048 §10.0).
  FALTANTE_INVALIDO:
    "Lo que falta debe ser mayor que cero, menor que el total del pago y no más de lo que faltaba antes: cuenta todo lo que llegó, también lo que ya se le devolvió.",
  // B4 «antes de encender» (0048): inventario, cancelación en camino, devoluciones y bonificación.
  STOCK_APARTADO: "No puedes dejar menos piezas de las que ya están apartadas en pedidos abiertos.",
  STOCK_INSUFICIENTE: "No hay tantas piezas para quitar; recarga y revisa el inventario.",
  DELTA_INVALIDO: "Escribe una cantidad distinta de cero y con el signo que corresponde al motivo.",
  DESCUENTO_EXCEDE_TOPE: "El descuento pasa del tope permitido para esas piezas.",
  DESCUENTO_INVALIDO: "Escribe un descuento mayor que cero.",
  MOTIVO_DANO_INVALIDO: "Describe el daño con 10 a 300 caracteres.",
  // B4 T6 (0048 §4.4): la explicación de una reclamación que no procede (la lee la clienta).
  EXPLICACION_INVALIDA: "Explica por qué no procede con 10 a 300 caracteres; la clienta lo lee en su correo.",
  FOTOS_REQUERIDAS: "Sube de 1 a 4 fotos del daño (PNG, JPG o WEBP de hasta 4 MB).",
  CAUSA_NO_APLICA: "Esa causa no aplica en el estado actual del pedido.",
  BONIFICACION_FUERA_DE_RANGO:
    "La bonificación debe ser de al menos el 20 % de lo pagado y no más de lo pagado.",
  REGRESO_NO_PENDIENTE: "Este pedido no tiene un paquete pendiente de volver.",
  EXISTENCIA_NO_ENVIADA: "Las piezas de existencia todavía no salen.",
  // B4 T10 (0048 §3.1): cancelar con lo de existencia fuera y su devolución abierta (solo el panel lo ve).
  DEVOLUCION_ABIERTA:
    "La clienta tiene una devolución abierta de este pedido. Márcala como recibida o recházala en Reembolsos antes de cancelar.",
  // B4 T7 (C/H4; T&C 10.7): lo arma la acción del panel, no la BD (solo el panel lo ve).
  CAMBIO_A_SALDO:
    "La clienta cambió a saldo a favor; no transfieras ni entregues el efectivo. Si ya se lo diste, escríbele por WhatsApp para resolverlo.",
  // B4-bis T18 (0048 §13; T&C 7.3): reponer la pieza de una reclamación (solo el panel lo ve).
  REPOSICION_NO_APLICA:
    "Solo se repone la pieza de una reclamación abierta (defecto, faltante, pieza distinta o paquete perdido) de un pedido enviado o entregado y sin cancelar.",
  PIEZAS_REPOSICION_INVALIDAS: "Elige qué piezas de la reclamación repones y cuántas (de 1 a las que compró).",
  GUIA_INVALIDA: "La guía debe tener de 3 a 60 caracteres.",
  // Lo arma la acción del panel con el STOCK_INSUFICIENTE de reponer_pieza.
  SIN_PIEZA_PARA_REPONER: "No hay pieza para reponer: ofrece el reembolso.",
  // B4-bis T18b (0048 §3.1; T&C 7.3): cancelar por «paquete perdido» un paquete que ya se repuso (solo el panel lo ve).
  REPOSICION_HECHA:
    "Ese paquete ya se repuso con otra pieza: no se puede reembolsar también. Si la pieza nueva también se perdió, abre una reclamación nueva.",
  // B5 T1 (0049 H01; T&C 6.12): la oferta por retraso solo termina con la llegada (solo el panel lo ve).
  LLEGADA_NO_REGISTRADA: "Primero registra la llegada de la pieza en el pedido; al hacerlo, la propuesta termina sola.",
  // B5 T2 (0049 PV-02; T&C 6.1): con pedidos por llegar, la fecha solo se mueve avisando (solo el panel lo ve).
  FECHA_CON_PEDIDOS:
    "Esta preventa tiene pedidos por llegar: cambia la fecha en Preventas con «Cambiar fecha y avisar», que les avisa por correo.",
  // B5 T7 (0049 PV-06; T&C 6.9): «Dar plazo nuevo y avisarle» (solo el panel lo ve). Textos de T8.
  SIN_PENA: "A este pedido no se le aplicó la pena: no hay nada que revertir.",
  SIN_SALDO_PREVENTA: "Este pedido no tiene saldo de preventa.",
  PLAZO_SIN_EMPEZAR: "El plazo para liquidar aún no empieza: primero avísale que llegó («Ya le avisé»).",
  SIN_PIEZA_REVERSA: "No se pudo apartar la pieza; recarga e inténtalo otra vez.",
  // B5 T13, revisión (0049; T&C 7.3): en un mixto con lo de existencia enviado aparte, el paquete en
  // camino es solo el de la preventa; cancelar todo devolvería también lo de existencia (solo el panel lo ve).
  // B5-bis T14 (T&C 7.4): si regresó y la clienta pidió cancelar, la salida es cancelar solo la preventa.
  EXISTENCIA_YA_ENVIADA:
    "Lo de existencia de este pedido salió en otro envío: cancelar todo le devolvería también esas piezas. Si se perdió el paquete de la preventa, registra su reclamación y, en Reembolsos, repón la pieza o registra la compensación. Si regresó, reenvíalo o, si la clienta pidió cancelar, usa «Cancelar solo la preventa (la clienta lo pidió)».",
  // B5-bis T14, revisión (0049; T&C 8.2): con el comprobante del saldo en revisión llegó menos que el saldo.
  SALDO_INCOMPLETO_SOLO_PREVENTA:
    "Llegó menos que el saldo. Primero rechaza la ronda en «Comprobantes» marcando «Falta dinero» con cuánto falta; después cancela solo la preventa: también se le devuelve lo que llegó.",
  // B6 T10 (0049; punto 2): la fecha del aviso de la clienta decide el plazo y queda como fecha de cancelación.
  AVISO_ANTERIOR_AL_PEDIDO: "La fecha del aviso no puede ser anterior a la compra.",
  // B6 T10 (0049; punto 3): sin piezas de existencia vivas, «solo la preventa» es cancelar todo el pedido.
  SIN_EXISTENCIA_VIVA:
    "Este pedido ya no tiene piezas de existencia: lo que corresponde es cancelar todo el pedido. Recarga la página para ver la opción.",
  // B7-ter T1 (D-a; 0048/0049): «la mandó el…», «se entregó el…» y la fecha de lo que eligió la clienta
  // no pueden ser de antes de la compra.
  FECHA_ANTERIOR_AL_PEDIDO: "La fecha no puede ser anterior a la compra.",
  // B7-ter T3 (0048 §14.4): el mismo texto que ya da la acción de envíos (acciones-envios.ts).
  SALDO_PREVENTA_PENDIENTE: "No se puede enviar: hay saldo de preventa pendiente de liquidar.",
  // Parte 2 (0052): corregir los datos de entrega desde el panel (solo la administradora).
  ENTREGA_YA_NO_EDITABLE:
    "Este pedido ya salió o está cerrado: sus datos de entrega ya no se pueden cambiar.",
  TELEFONO_INVALIDO: "El teléfono debe tener 10 dígitos.",
  MOTIVO_CORRECCION_INVALIDO: "Escribe el motivo (de 5 a 500 caracteres).",
  // Chat (0053): diseño 7.6.
  MENSAJE_INMUTABLE: "Los mensajes no se pueden cambiar.",
  CHAT_ESPERA: "Espera unos minutos antes de mandar otro mensaje.",
  CHAT_MENSAJE_VACIO: "Escribe un mensaje o agrega una foto.",
  CHAT_TEXTO_LARGO: "Tu mensaje pasa de 2,000 caracteres. Acórtalo o mándalo en dos partes.",
  CHAT_FOTOS_MAXIMO: "Puedes mandar hasta 3 fotos por mensaje.",
  CHAT_FOTO_VENCIDA: "No pudimos adjuntar tus fotos. Quítalas y vuelve a agregarlas.",
  CHAT_NO_EXISTE: "Esa conversación ya no existe. Recarga la página.",
  CHAT_EN_TU_CUENTA: "Este pedido es de una cuenta: escríbenos desde Mi cuenta → Mensajes.",
  CHAT_FOTOS_TOPE: "Esta conversación ya tiene 50 fotos, el máximo. Puedes seguir escribiendo.",
  CHAT_FOTO_INVALIDA: "Esa foto no se pudo leer. Prueba con otra o con una captura de pantalla.",
  CHAT_CUOTA_DIARIA:
    "Por ahora no podemos recibir más fotos. Manda tu mensaje sin foto o inténtalo más tarde.",
  CHAT_PEDIDO_AJENO: "Ese pedido no es de esta cuenta.",
  CHAT_NO_DISPONIBLE: "Los mensajes todavía no están disponibles. Escríbenos por WhatsApp.",
  // Constancia por mensaje (0054): diseño 7.6 y 17.
  CONSTANCIA_CHAT_INVALIDA:
    "Elige un mensaje que la clienta haya escrito sobre este pedido, después de comprarlo.",
  REEMBOLSO_POR_MENSAJE:
    "Con un mensaje de la tienda web no se registra su cuenta: elige «Ofrecerle elegir» y ella pone su CLABE en «Mi pedido», con un código a su correo.",
} as const satisfies Record<string, string>;

export type CodigoError = keyof typeof MENSAJES;
export const CODIGOS_ERROR = Object.keys(MENSAJES) as CodigoError[];

const GENERICO = "No pudimos completar la acción. Inténtalo de nuevo.";

/** Mensaje para la clienta (o el panel) de un código; genérico si no lo conoce. */
export function mensajeDeError(codigo: string | null | undefined): string {
  return (codigo && (MENSAJES as Record<string, string>)[codigo]) || GENERICO;
}

/** Primer código conocido dentro de un mensaje de Postgres, o null. */
export function codigoDe(mensaje: string | null | undefined): CodigoError | null {
  for (const m of (mensaje ?? "").matchAll(/[A-Z][A-Z0-9_]{3,}/g)) {
    if (m[0] in MENSAJES) return m[0] as CodigoError;
  }
  return null;
}

/**
 * Espera una Server Action desde un componente: si la promesa rechaza (red
 * caída u origen ajeno) devuelve el mensaje genérico en vez de dejar el botón
 * en «Subiendo…» o mandar la pantalla al `error.tsx`.
 */
export async function conFallo<T extends { ok: boolean }>(
  accion: Promise<T>,
): Promise<T | { ok: false; error: string }> {
  try {
    return await accion;
  } catch {
    return { ok: false, error: mensajeDeError(null) };
  }
}
