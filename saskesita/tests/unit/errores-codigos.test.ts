/**
 * Fase 3g · traducción de los códigos de error estables (mapa §3.7 y
 * enmiendas de 3c). Todo código que la BD puede devolver tiene un mensaje en
 * español, sin palabras prohibidas, y lo desconocido cae a un genérico.
 */
import { describe, expect, it } from "vitest";
import { CODIGOS_ERROR, codigoDe, conFallo, mensajeDeError } from "@/lib/errores/codigos";

/** Copia literal de la tabla §3.7 del mapa, más MODO_INVALIDO y PEDIDO_INEXISTENTE (3c). */
const DEL_CONTRATO = [
  "SOLO_SERVIDOR", "ROL_INSUFICIENTE", "TRANSICION_SOLO_POR_RPC", "RECHAZO_SOLO_POR_COMPROBANTE",
  "PAGO_NO_ACEPTA_COMPROBANTE", "PEDIDO_CERRADO", "LIMITE_COMPROBANTES", "BOLSA_EXCEDIDA",
  "DIA_FIJO_INMUTABLE", "TERMINOS_INMUTABLES", "VERSION_INVALIDA",
  "ANTICIPO_INVALIDO", "ANTICIPO_FUERA_DE_RANGO", "PREVENTA_SIN_FECHA", "DEMASIADOS_PEDIDOS_SIN_PAGO",
  "DEMASIADOS_PEDIDOS_ABIERTOS", "METODO_NO_DISPONIBLE", "FALTA_ACEPTAR_TERMINOS",
  "FALTA_ACEPTAR_PENA_PREVENTA", "REVISION_CAMBIO", "MONTO_INSUFICIENTE", "REFERENCIA_REPETIDA",
  "NO_REACTIVABLE", "SIN_STOCK", "SIN_STOCK_TARDIO", "ESTADO_NO_COBRABLE", "COMPROBANTE_POR_REVISAR",
  "CONSTANCIA_REQUERIDA", "MOTIVO_INVALIDO", "HORAS_FUERA_DE_RANGO", "TOPE_AMPLIACION",
  "COMPROBANTE_EN_REVISION", "PREVENTA_SIN_CONTRA_ENTREGA",
  "CUPON_NO_APLICA_PREVENTA",
  "SIN_ACCESO", "PAGO_NO_PENDIENTE", "ARCHIVO_INVALIDO", "DEMASIADOS_INTENTOS", "CUOTA_DIARIA",
  "CODIGO_INVALIDO", "RUTA_INVALIDA", "REEMPLAZO_AJENO", "CORREO_INVALIDO", "MODO_INVALIDO",
  "PEDIDO_INEXISTENTE",
  "ANTICIPO_NO_VERIFICADO", "SIN_STOCK_PREVENTA", "HAY_COMPROBANTE_EN_REVISION", "RENGLON_YA_LLEGO",
  "MIXTO_NO_ATRASADO", "EXISTENCIA_NO_LISTA", "FECHA_NO_MOVIDA",
  "SOLO_PREVENTA_CANCELABLE", "FUERA_DE_PLAZO", "AVISO_FUTURO", "CLABE_INVALIDA", "OPCION_NO_DISPONIBLE",
  "TELEFONO_NO_COINCIDE", "DISPONIBLE_DESDE_FUTURO", "DEVOLUCION_NO_RECIBIBLE", "PUNTO_INVALIDO",
  // Verificación cruzada (mapa §9): enmiendas de 3a, 3b, 3d y 3f que ve el panel o la clienta.
  "PAGO_SIN_COMPROBANTE", "PAGO_APROBADO_INMUTABLE", "PEDIDO_ESTADO_NO_VALIDABLE", "PAGO_INEXISTENTE",
  "METODO_NO_VALIDABLE_MANUALMENTE", "VARIANTE_DUPLICADA", "RENGLON_INVALIDO", "OFERTA_NO_DESCARTABLE",
  "AVISO_NO_ENVIADO", "RESULTADO_INVALIDO",
  // Fila 3b del mapa: los de 0004–0033 que se reutilizan y no estaban en la copia del plan.
  "METODO_NO_ES_EFECTIVO", "EMAIL_INVALIDO", "VARIANTE_INEXISTENTE", "INVENTARIO_INEXISTENTE",
  // 3h: los de `crear_pedido` (0036) que antes traducía una tabla local de `crearPedidoAction`.
  "CANTIDAD_EXCEDIDA", "CARRITO_VACIO", "CONTRA_ENTREGA_FUERA_ZONA", "CUPON_AGOTADO", "CUPON_EXPIRADO",
  "CUPON_INVALIDO", "CUPON_MINIMO_NO_ALCANZADO", "DIRECCION_REQUERIDA", "LIMITE_PIEZAS_EXCEDIDO",
  "METODO_INVALIDO", "NOMBRE_REQUERIDO", "PAQUETERIA_INVALIDA", "PRODUCTO_NO_DISPONIBLE",
  // 3i: los de las RPC del panel y del saldo de preventa (0036) que caían al genérico.
  "NO_AUTENTICADO", "NO_AUTORIZADO", "PAGO_APROBADO_NO_RECHAZABLE", "PAGO_RECHAZADO_NO_APROBABLE",
  "PAGO_NO_ES_SALDO", "PEDIDO_CONFIABLE_INACTIVO", "PEDIDO_NO_LIQUIDABLE", "PEDIDO_NO_PROPIO",
  "PREVENTA_NO_LISTA", "SIN_PAGO", "SIN_SALDO_PENDIENTE",
  // 3i T7: «Pagado» pasa por registrar_pago_efectivo (0033), que lanza este y no estaba en la 0036.
  "PEDIDO_CANCELADO",
  // Fase 5 (preventas).
  "PREVENTA_CERRADA", "PREVENTA_SIN_CUPO", "PREVENTA_LIMITE_PERSONA", "FUERA_DE_TURNO",
  "PIEZAS_INVALIDAS", "NO_ES_PREVENTA", "FECHA_INVALIDA", "NO_ESTA_EN_FILA",
  // B2 «antes de encender» (0046): checkout, contra entrega y catálogo.
  "PRECIO_CAMBIO", "TELEFONO_REQUERIDO", "PAIS_ORIGEN_REQUERIDO",
  // B3 «antes de encender» (0047): la marca «Me escribió a tiempo».
  "PAGO_CON_INTENTOS", "ESCRIBIO_FUERA_DE_PLAZO", "ESCRIBIO_ANTES_DEL_PEDIDO",
  // B3 «antes de encender» (0047): «Cerrar sin aviso» solo en tardíos.
  "SOLO_TARDIOS",
  // B3 «antes de encender» (0047): fecha de la transferencia al reactivar o compensar.
  "FALTA_FECHA_TRANSFERENCIA", "FECHA_TRANSFERENCIA_INVALIDA",
  // B3-bis T22 (0047 §5): el faltante de «monto incompleto» va de más de 0 a menos que el total.
  "FALTANTE_INVALIDO",
  // B4 «antes de encender» (0048): inventario, cancelación en camino, devoluciones y bonificación.
  "STOCK_APARTADO", "STOCK_INSUFICIENTE", "DELTA_INVALIDO", "DESCUENTO_EXCEDE_TOPE", "FOTOS_REQUERIDAS",
  "CAUSA_NO_APLICA", "BONIFICACION_FUERA_DE_RANGO", "REGRESO_NO_PENDIENTE", "EXISTENCIA_NO_ENVIADA",
  "DESCUENTO_INVALIDO", "MOTIVO_DANO_INVALIDO",
  // B4 T10 (0048 §3.1): cancelar en camino con la devolución de lo de existencia abierta.
  "DEVOLUCION_ABIERTA",
  // B4 T6 (0048 §4.4): la explicación que lee la clienta cuando su reclamación no procede.
  "EXPLICACION_INVALIDA",
  // B4 T7 (C/H4): lo arma la acción del panel, no la BD: la clienta ya cambió a saldo a favor.
  "CAMBIO_A_SALDO",
  // B4 T14 (0048 §10.3): reactivar un pedido cuyo pago incompleto ya se le devolvió.
  "RECIBIDO_YA_DEVUELTO",
  // B4 T13 (0048 §2.3, §3.1 y §9.2): la nota de «Paquete por volver» y la nota interna al cancelar
  // dicen qué falló (antes caían en MOTIVO_INVALIDO, «Elige un motivo de la lista»).
  "NOTA_REGRESO_INVALIDA", "NOTA_INTERNA_LARGA",
  // B4-bis T17 (0048 §5.3): la nota de la bonificación de más de 500 dice eso, no «falta la constancia».
  "NOTA_LARGA",
  // B4-bis T18 (0048 §13): reponer la pieza de una reclamación; SIN_PIEZA_PARA_REPONER lo arma la
  // acción del panel con el STOCK_INSUFICIENTE de reponer_pieza.
  "REPOSICION_NO_APLICA", "PIEZAS_REPOSICION_INVALIDAS", "GUIA_INVALIDA", "SIN_PIEZA_PARA_REPONER",
  // B4-bis T18b (0048 §3.1): un paquete perdido ya repuesto no se cancela también por «paquete perdido».
  "REPOSICION_HECHA",
  // B5 T1 (0049 H01; T&C 6.12): la oferta por retraso solo termina con la llegada registrada.
  "LLEGADA_NO_REGISTRADA",
  // B5 T2 (0049 PV-02; T&C 6.1): con pedidos por llegar, la fecha solo se mueve con «Cambiar fecha y avisar».
  "FECHA_CON_PEDIDOS",
  // B5 T7 (0049 PV-06; T&C 6.9): el plazo nuevo para liquidar una preventa.
  "SIN_PENA", "SIN_SALDO_PREVENTA", "PLAZO_SIN_EMPEZAR", "SIN_PIEZA_REVERSA",
  // B5 T13, revisión (0049; T&C 7.3): el paquete de la preventa en un mixto con lo de existencia enviado aparte.
  "EXISTENCIA_YA_ENVIADA",
  // B5-bis T14, revisión (0049; T&C 8.2): cancelar solo la preventa con el comprobante del saldo en revisión
  // y una transferencia incompleta: primero se rechaza la ronda por lo que falta.
  "SALDO_INCOMPLETO_SOLO_PREVENTA",
  // B6 T10 (0049): la fecha del aviso de la clienta no puede ser anterior a la compra (2); sin lo de
  // existencia vivo, «solo la preventa» es cancelar todo el pedido (3).
  "AVISO_ANTERIOR_AL_PEDIDO", "SIN_EXISTENCIA_VIVA",
  // B7-ter T1 (D-a; 0048/0049): las fechas que captura la dueña no pueden ser de antes de la compra.
  "FECHA_ANTERIOR_AL_PEDIDO",
  // B7-ter T3 (0048 §14.4): la base tampoco deja preparar ni enviar con saldo de preventa por liquidar.
  "SALDO_PREVENTA_PENDIENTE",
  // Parte 2 (0052): corregir los datos de entrega de un pedido.
  "ENTREGA_YA_NO_EDITABLE", "TELEFONO_INVALIDO", "MOTIVO_CORRECCION_INVALIDO",
  "MENSAJE_INMUTABLE",
  "CHAT_ESPERA", "CHAT_MENSAJE_VACIO", "CHAT_TEXTO_LARGO", "CHAT_FOTOS_MAXIMO", "CHAT_FOTO_VENCIDA", "CHAT_NO_EXISTE", "CHAT_EN_TU_CUENTA",
  "CHAT_FOTOS_TOPE", "CHAT_FOTO_INVALIDA", "CHAT_CUOTA_DIARIA", "CHAT_PEDIDO_AJENO", "CHAT_NO_DISPONIBLE",
  "CONSTANCIA_CHAT_INVALIDA", "REEMBOLSO_POR_MENSAJE",
];
const GENERICO = mensajeDeError("NO_EXISTE_ESTE_CODIGO");

describe("mensajeDeError (§3.7)", () => {
  it("traduce cada código del contrato a un mensaje propio", () => {
    expect([...CODIGOS_ERROR].sort()).toEqual([...DEL_CONTRATO].sort());
    for (const c of DEL_CONTRATO) {
      expect(mensajeDeError(c), c).not.toBe(GENERICO);
      expect(mensajeDeError(c).length, c).toBeGreaterThan(10);
    }
  });

  it("no usa palabras que la tienda no le dice a la clienta", () => {
    for (const c of DEL_CONTRATO) {
      expect(mensajeDeError(c), c).not.toMatch(/\bapp\b|crédito|garantía|depósito/i);
    }
  });

  it("REPOSICION_HECHA dice por qué no se cancela y qué hacer si la pieza nueva también se perdió (B4-bis T18b)", () => {
    expect(mensajeDeError("REPOSICION_HECHA")).toBe(
      "Ese paquete ya se repuso con otra pieza: no se puede reembolsar también. Si la pieza nueva también se perdió, abre una reclamación nueva.",
    );
  });

  it("MIXTO_NO_ATRASADO no afirma nada falso: también sale con la preventa ya lista o sin preventa", () => {
    expect(mensajeDeError("MIXTO_NO_ATRASADO")).not.toMatch(/dentro de su fecha/i);
  });

  it("ESTADO_NO_COBRABLE sirve al cobro del panel y a «Ya lo recibí»: no afirma que no haya pago pendiente", () => {
    // confirmar_recibido (0036) la devuelve justo cuando SÍ queda un pago pendiente (p. ej. contra entrega de legado).
    expect(mensajeDeError("ESTADO_NO_COBRABLE")).not.toMatch(/no tiene un cobro pendiente/i);
    expect(mensajeDeError("ESTADO_NO_COBRABLE")).toMatch(/pago pendiente/i);
  });

  it("lo desconocido, lo vacío y null caen al genérico", () => {
    expect(GENERICO).toBe("No pudimos completar la acción. Inténtalo de nuevo.");
    expect(mensajeDeError("")).toBe(GENERICO);
    expect(mensajeDeError(null)).toBe(GENERICO);
  });
});

describe("codigoDe", () => {
  it("saca el código conocido de un mensaje de Postgres", () => {
    expect(codigoDe("SIN_ACCESO")).toBe("SIN_ACCESO");
    expect(codigoDe('P0001: CODIGO_INVALIDO at "public.canjear_codigo"')).toBe("CODIGO_INVALIDO");
  });

  it("devuelve null si no hay un código conocido", () => {
    expect(codigoDe("duplicate key value violates unique constraint")).toBeNull();
    expect(codigoDe("ERROR XYZ_DESCONOCIDO")).toBeNull();
    expect(codigoDe(undefined)).toBeNull();
  });
});

describe("conFallo", () => {
  it("deja pasar el resultado de la acción", async () => {
    expect(await conFallo(Promise.resolve({ ok: true as const, n: 1 }))).toEqual({ ok: true, n: 1 });
    expect(await conFallo(Promise.resolve({ ok: false as const, error: "x" }))).toEqual({ ok: false, error: "x" });
  });

  it("si la acción rechaza (red caída u origen ajeno) devuelve el mensaje genérico, sin código crudo", async () => {
    const r = await conFallo(Promise.reject(new Error("ORIGEN_INVALIDO")));
    expect(r).toEqual({ ok: false, error: GENERICO });
  });
});
