/**
 * B3 T1 · Cimientos de «sin intentos» (A/H3; T&C 4.5): la 0047 §1.
 *
 * - `pagos.clienta_escribio_en`: la marca «Me escribió a tiempo» (D3). Nace null.
 * - `plazos.sin_intentos_espera_horas = 72`: cuando la clienta ya no puede subir,
 *   la tienda espera 72 h después de vencer el plazo antes de cancelar sola (D2).
 * - `_pago_sin_subida(pago)`: la clienta ya no puede subir otro comprobante a ese
 *   pago (espejo del LIMITE_COMPROBANTES de `_pago_subible`): 3 rondas rechazadas
 *   que no son «monto incompleto», u 8 comprobantes en total.
 *
 * B3 T2 · Tras 3 rechazos (u 8 comprobantes) la clienta ya no puede subir, pero
 * la administradora adjunta desde el panel el comprobante bueno que le llegó tras
 * hablar con ella (T&C 4.5; V4). El tope de 3 en revisión sigue para todos.
 *
 * B3 T3 · «Me escribió a tiempo» (D3): `registrar_clienta_escribio` deja la marca
 * en el pago inicial cuando la clienta ya no puede subir (3 rechazos u 8
 * comprobantes) y escribió después de hacer su pedido y antes de su plazo. Solo la
 * administradora o la auxiliar; queda en la bitácora y no manda correo.
 *
 * B3 T4 · `liberar_reservas_vencidas` respeta la marca (nunca cancela solo) y,
 * si la clienta ya no puede subir, espera 72 h tras el plazo (D2). El aviso
 * cancelado_plazo dice cuántas rondas se rechazaron y si se quedó sin intentos
 * (A/H2), para que el correo no diga «no recibimos tu comprobante» si sí lo subió.
 *
 * B3-bis T19 · cancelado_plazo lleva además `subio` si el pago inicial tiene algún
 * comprobante (también si todas sus rondas fueron de «monto incompleto» o se
 * archivaron), y el aviso comprobante_rechazado lleva `sin_subida` si con ese
 * rechazo la clienta ya no puede subir aunque le queden intentos (8 comprobantes).
 *
 * B3-bis T21 · 8 comprobantes de «monto incompleto» también esperan 72 h y el
 * aviso de cancelación lleva sin_intentos y subio, sin rondas_rechazadas; y
 * mi_pedido (0047 §9) lleva el faltante de cada ronda previa.
 *
 * B3 T8 · La vista «Esperando pago» (`v_pagos_esperando`) lleva la marca
 * (`clienta_escribio_en`) y `sin_subida` (A/H3), para que el panel señale los
 * pagos sin intentos. Sigue con `security_invoker`: almacén ve 0 filas.
 *
 * Siembra con pedidos reales y rechaza como la auxiliar. Se SALTA sin Supabase
 * local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { adjuntarArchivo, PNG_1X1 } from "../helpers/panel-cobro";
import {
  avisosDe,
  conComprobante,
  pedidoConToken,
  rpcServidor,
  vencerPago,
  type PedidoConToken,
} from "../helpers/pedido-confiable";
import {
  cancelarComo,
  envejecerPedido,
  pagoDe,
  pedidoDe,
  pedir,
  revertido,
  rondaDe,
  sql,
} from "../helpers/pedido-y-pago";
import { apartarPorSql, preventaVerificada } from "../helpers/preventas";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("0047 §1 · marca, espera y _pago_sin_subida", () => {
  let aux: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    aux = await crearAdmin("auxiliar");
  }, 120_000);

  /** Archivos que el panel subió al bucket: se borran al terminar. */
  const subidos: string[] = [];

  afterAll(async () => {
    if (subidos.length) await admin().storage.from("comprobantes").remove(subidos);
    await limpiarTodo();
  }, 120_000);

  async function nuevoPedido() {
    const v = await crearVariante({ precio: 400, stock: 5 });
    return pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
  }

  async function sinSubida(pagoId: string): Promise<boolean> {
    const [r] = await sql<{ s: boolean }>("select public._pago_sin_subida($1) as s", [pagoId]);
    return r.s;
  }

  /** Sube `n` comprobantes (una ronda) y la rechaza como la auxiliar. */
  async function rondaRechazada(pagoId: string, tipo: "otro" | "monto_incompleto", n = 1) {
    for (let i = 0; i < n; i++) await conComprobante(pagoId);
    const r = await aux.sb.rpc("rechazar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: await rondaDe(pagoId),
      p_motivo: tipo === "otro" ? "No aparece en nuestra cuenta" : "Llegaron $300 de $400",
      p_tipo: tipo,
      p_faltante: tipo === "monto_incompleto" ? 100 : null,
    });
    expect(r.error, r.error?.message).toBeNull();
  }

  it("pagos.clienta_escribio_en existe y nace null en un pedido nuevo", async () => {
    const p = await nuevoPedido();
    expect(await pagoDe(p.pagoId)).toHaveProperty("clienta_escribio_en", null);
  });

  it("plazos.sin_intentos_espera_horas vale 72", async () => {
    const [r] = await sql<{ h: string | null }>(
      "select valor->>'sin_intentos_espera_horas' as h from public.configuracion where clave = 'plazos'",
    );
    expect(r.h).toBe("72");
  });

  it("_pago_sin_subida: false con 0, 1 y 2 rondas rechazadas; true con la 3.ª de tipo «otro»", async () => {
    const p = await nuevoPedido();
    expect(await sinSubida(p.pagoId), "0 rechazos").toBe(false);
    await rondaRechazada(p.pagoId, "otro");
    expect(await sinSubida(p.pagoId), "1 rechazo").toBe(false);
    await rondaRechazada(p.pagoId, "otro");
    expect(await sinSubida(p.pagoId), "2 rechazos").toBe(false);
    await rondaRechazada(p.pagoId, "otro");
    expect(await sinSubida(p.pagoId), "3 rechazos «otro»").toBe(true);
  });

  it("_pago_sin_subida: false con 3 rondas de «monto incompleto» (no gastan intento)", async () => {
    const p = await nuevoPedido();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "monto_incompleto");
    expect(await sinSubida(p.pagoId)).toBe(false);
  });

  it("_pago_sin_subida: true con 8 comprobantes, aunque ninguno gastó intento", async () => {
    const p = await nuevoPedido();
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await conComprobante(p.pagoId);
    expect(await sinSubida(p.pagoId), "7 comprobantes").toBe(false);
    await conComprobante(p.pagoId);
    expect(await sinSubida(p.pagoId), "8 comprobantes").toBe(true);
  });

  // B3-bis T20 (e): cuenta rondas distintas, no comprobantes; y sin las claves da false, no null.
  it("_pago_sin_subida: false con 2 rondas «otro» de 2 comprobantes cada una (cuenta rondas, no comprobantes)", async () => {
    const p = await nuevoPedido();
    await rondaRechazada(p.pagoId, "otro", 2);
    await rondaRechazada(p.pagoId, "otro", 2);
    expect(await sinSubida(p.pagoId), "4 comprobantes rechazados en 2 rondas").toBe(false);
  });

  it("_pago_sin_subida: false, no null, sin max_rechazos ni max_comprobantes en plazos", async () => {
    const p = await nuevoPedido();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "otro");
    expect(await sinSubida(p.pagoId), "con las claves, 3 rechazos").toBe(true);
    // En una transacción que se deshace: las suites en paralelo no ven la config sin las claves.
    const s = await revertido(async (c) => {
      await c.query(
        "update public.configuracion set valor = valor - 'max_rechazos' - 'max_comprobantes' where clave = 'plazos'",
      );
      const { rows } = await c.query<{ s: boolean | null }>("select public._pago_sin_subida($1) as s", [p.pagoId]);
      return rows[0].s;
    });
    expect(s).toBe(false);
  }, 60_000);

  // ── T2 · tras 3 rechazos, la administradora adjunta desde el panel (V4) ──

  /** Adjunta un PNG desde el panel como la auxiliar (Storage + adjuntar_comprobante_panel). */
  async function adjuntarDelPanel(p: PedidoConToken): Promise<void> {
    subidos.push(await adjuntarArchivo(aux, { ...p, respuesta: {} }, PNG_1X1, "image/png", "png"));
  }

  it("tras 3 rechazos la clienta ya no puede subir; el panel sí, y el pedido se puede aprobar", async () => {
    const p = await pedidoConToken();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "otro");

    expect(
      await rpcServidor("autorizar_subida_comprobante", {
        p_numero: p.numero,
        p_token: p.token,
        p_auth_uid: null,
        p_mime: "image/png",
        p_tamano: PNG_1X1.length,
        p_modo: "agregar",
        p_reemplaza_id: null,
      }),
      "la clienta ya gastó sus 3 intentos",
    ).toEqual({ ok: false, error: "LIMITE_COMPROBANTES" });

    await adjuntarDelPanel(p);

    const [c] = await sql<{ origen: string; ronda: number; estado_revision: string }>(
      `select origen, ronda, estado_revision from public.comprobantes
        where pago_id = $1 and estado_revision = 'en_revision'`,
      [p.pagoId],
    );
    expect(c).toEqual({ origen: "panel", ronda: 4, estado_revision: "en_revision" });
    expect(await pedidoDe(p.id)).toHaveProperty("estado", "por_validar");
    const avisos = await sql<{ tipo: string; clave_idem: string }>(
      `select tipo, clave_idem from public.avisos
        where pedido_id = $1 and tipo in ('comprobante_recibido', 'tienda_comprobante')
          and datos->>'ronda' = '4'
        order by tipo`,
      [p.id],
    );
    expect(avisos).toEqual([
      { tipo: "comprobante_recibido", clave_idem: `comp:${p.pagoId}:4` },
      { tipo: "tienda_comprobante", clave_idem: `tienda_comp:${p.pagoId}:4` },
    ]);

    const pago = await pagoDe(p.pagoId);
    const r = await aux.sb.rpc("aprobar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: await rondaDe(p.pagoId),
      p_monto_recibido: pago.monto,
      p_referencia: null,
    });
    expect(r.error, r.error?.message).toBeNull();
    expect(await pedidoDe(p.id)).toHaveProperty("estado", "pagado");
  });

  it("con 8 comprobantes el panel también adjunta; el tope de 3 en revisión sigue para todos", async () => {
    const p = await pedidoConToken();
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 2);
    expect(await sinSubida(p.pagoId), "8 comprobantes").toBe(true);

    await adjuntarDelPanel(p);
    await adjuntarDelPanel(p);
    await adjuntarDelPanel(p);
    expect(await rondaDe(p.pagoId), "3 en revisión").toHaveLength(3);

    await expect(adjuntarDelPanel(p), "el 4.º en revisión, ni desde el panel").rejects.toThrow(
      /LIMITE_COMPROBANTES/,
    );
  });

  // ── T3 · «Me escribió a tiempo»: registrar_clienta_escribio (D3) ──

  const NOTA = "Nos escribió por WhatsApp antes del plazo";

  /** Pone la marca «Me escribió a tiempo» como `u` (por PostgREST, con su sesión). */
  async function marcar(u: UsuarioPrueba, pagoId: string, escribioEn: Date, nota = NOTA) {
    return u.sb.rpc("registrar_clienta_escribio", {
      p_pago_id: pagoId,
      p_escribio_en: escribioEn.toISOString(),
      p_nota: nota,
    });
  }

  /** Filas de la bitácora de un pago, en orden. */
  async function bitacoraDe(pagoId: string) {
    return sql<{ accion: string; nota: string | null; escribio_en: string | null; actor: string | null }>(
      `select accion, datos_despues->>'nota' as nota, datos_despues->>'escribio_en' as escribio_en,
              actor_auth_uid::text as actor
         from public.auditoria_pedidos where tabla = 'pagos' and registro_id = $1 order by id`,
      [pagoId],
    );
  }

  const haceDiezMinutos = () => new Date(Date.now() - 10 * 60_000);

  it("con 2 rechazos la clienta todavía puede subir: PAGO_CON_INTENTOS y no marca", async () => {
    const p = await nuevoPedido();
    await rondaRechazada(p.pagoId, "otro");
    await rondaRechazada(p.pagoId, "otro");

    const r = await marcar(aux, p.pagoId, haceDiezMinutos());
    expect(r.error?.message ?? "").toContain("PAGO_CON_INTENTOS");
    expect(await pagoDe(p.pagoId)).toHaveProperty("clienta_escribio_en", null);
  });

  it("con 3 rechazos: valida la hora y la nota, guarda la marca y la bitácora, y no avisa", async () => {
    const p = await nuevoPedido();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "otro");
    await envejecerPedido(p.id, 24); // el pedido es de ayer

    // El 3.er rechazo dio 48 h: una hora en el futuro no puede ser la hora del mensaje.
    let r = await marcar(aux, p.pagoId, new Date(Date.now() + 3_600_000));
    expect(r.error?.message ?? "", "una hora en el futuro").toContain("ESCRIBIO_FUERA_DE_PLAZO");

    // Plazo a 2 min (reloj de la BD): un mensaje 1 min después del plazo no está en
    // el futuro (tolerancia de 5 min), pero sí fuera del plazo.
    const [{ vence_en: vence }] = await sql<{ vence_en: Date }>(
      "update public.pagos set vence_en = now() + interval '2 minutes' where id = $1 returning vence_en",
      [p.pagoId],
    );
    r = await marcar(aux, p.pagoId, new Date(vence.getTime() + 60_000));
    expect(r.error?.message ?? "", "después del plazo").toContain("ESCRIBIO_FUERA_DE_PLAZO");

    // Antes del pedido no pudo escribir por él: un error de captura (2025 por 2026,
    // o un día de más) no deja la marca, que ya no se puede quitar.
    const creado = new Date((await pedidoDe(p.id)).creado_en as string);
    const unAnio = 365 * 24 * 3_600_000;
    r = await marcar(aux, p.pagoId, new Date(creado.getTime() - unAnio));
    expect(r.error?.message ?? "", "un año antes del pedido").toContain("ESCRIBIO_ANTES_DEL_PEDIDO");
    r = await marcar(aux, p.pagoId, new Date(creado.getTime() - 10 * 60_000));
    expect(r.error?.message ?? "", "10 min antes del pedido").toContain("ESCRIBIO_ANTES_DEL_PEDIDO");

    const escribio = new Date(vence.getTime() - 3_600_000);
    r = await marcar(aux, p.pagoId, escribio, "  hola  ");
    expect(r.error?.message ?? "", "nota de 4 caracteres").toContain("MOTIVO_INVALIDO");
    expect(await pagoDe(p.pagoId), "nada se marcó con error").toHaveProperty("clienta_escribio_en", null);

    const avisosAntes = await avisosDe(p.id);
    r = await marcar(aux, p.pagoId, escribio);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true });
    expect(r.data).not.toHaveProperty("ya_marcado");
    const marca = (await pagoDe(p.pagoId)).clienta_escribio_en as string;
    expect(new Date(marca).getTime(), "guarda la hora dada").toBe(escribio.getTime());

    const marcas = (await bitacoraDe(p.pagoId)).filter((b) => b.accion === "CLIENTA_ESCRIBIO");
    expect(marcas).toEqual([
      { accion: "CLIENTA_ESCRIBIO", nota: NOTA, escribio_en: expect.any(String), actor: aux.userId },
    ]);
    expect(new Date(marcas[0].escribio_en as string).getTime()).toBe(escribio.getTime());
    expect(await avisosDe(p.id), "no encola ningún aviso").toEqual(avisosAntes);

    // Repetir la marca: ya estaba, no cambia la hora ni deja otra fila de bitácora.
    const bitacoraAntes = await bitacoraDe(p.pagoId);
    r = await marcar(aux, p.pagoId, new Date(escribio.getTime() - 3_600_000), "Otra nota, otra hora");
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, ya_marcado: true });
    expect(new Date((r.data as { clienta_escribio_en: string }).clienta_escribio_en).getTime()).toBe(
      escribio.getTime(),
    );
    expect(new Date((await pagoDe(p.pagoId)).clienta_escribio_en as string).getTime()).toBe(escribio.getTime());
    expect(await bitacoraDe(p.pagoId), "sin otra fila de bitácora").toEqual(bitacoraAntes);
  });

  it("errores de rol y de pedido: almacén, pedido cancelado y contra entrega", async () => {
    const almacen = await crearAdmin("almacen");
    const p = await nuevoPedido();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "otro");

    let r = await marcar(almacen, p.pagoId, haceDiezMinutos());
    expect(r.error?.message ?? "", "almacén").toContain("ROL_INSUFICIENTE");

    await cancelarComo(p.id, "plazo");
    r = await marcar(aux, p.pagoId, haceDiezMinutos());
    expect(r.error?.message ?? "", "pedido cancelado").toContain("PEDIDO_CERRADO");

    const v = await crearVariante({ precio: 400, stock: 5 });
    const ce = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });
    r = await marcar(aux, ce.pagoId, haceDiezMinutos());
    expect(r.error?.message ?? "", "contra entrega").toContain("PAGO_NO_PENDIENTE");
    expect(await pagoDe(p.pagoId)).toHaveProperty("clienta_escribio_en", null);
    expect(await pagoDe(ce.pagoId)).toHaveProperty("clienta_escribio_en", null);
  }, 60_000);

  it("con 8 comprobantes (sin 3 rechazos) la clienta tampoco puede subir: también se marca", async () => {
    const p = await nuevoPedido();
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 2);
    expect(await sinSubida(p.pagoId), "8 comprobantes").toBe(true);

    // Un segundo después del pedido (reloj de la BD): dentro del plazo y sin
    // depender del desfase entre la Mac y el contenedor.
    const escribio = new Date(new Date((await pedidoDe(p.id)).creado_en as string).getTime() + 1_000);
    const r = await marcar(aux, p.pagoId, escribio);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true });
    expect(new Date((await pagoDe(p.pagoId)).clienta_escribio_en as string).getTime()).toBe(escribio.getTime());
  }, 60_000);

  it("PAGO_NO_PENDIENTE con una ronda del panel por validar y en el saldo de preventa", async () => {
    // Tras 3 rechazos el panel adjuntó el comprobante bueno: el pedido queda por
    // validar y ya no hay nada que marcar.
    const p = await pedidoConToken();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "otro");
    await adjuntarDelPanel(p);
    expect(await pedidoDe(p.id)).toHaveProperty("estado", "por_validar");
    let r = await marcar(aux, p.pagoId, haceDiezMinutos());
    expect(r.error?.message ?? "", "por validar").toContain("PAGO_NO_PENDIENTE");

    // D3: la marca es solo del pago inicial; el saldo de preventa queda fuera.
    const jefa = await crearAdmin();
    const pv = await preventaVerificada(jefa, [{ precio: 400, preventa: true }]);
    const saldo = await apartarPorSql(pv);
    r = await marcar(aux, saldo, haceDiezMinutos());
    expect(r.error?.message ?? "", "saldo de preventa").toContain("PAGO_NO_PENDIENTE");

    expect(await pagoDe(p.pagoId)).toHaveProperty("clienta_escribio_en", null);
    expect(await pagoDe(saldo)).toHaveProperty("clienta_escribio_en", null);
  }, 60_000);

  // ── T4 · el proceso automático respeta la marca y la espera de 72 h (D2, D3) ──

  const liberar = () => sql("select public.liberar_reservas_vencidas()");

  /**
   * Corre el proceso hasta que el pedido quede cancelado (~3 s): otras suites lo
   * corren en paralelo y, si tienen bloqueado el pedido, la nuestra lo salta.
   */
  async function liberarHastaCancelar(pedidoId: string) {
    for (let i = 0; i < 15; i++) {
      await liberar();
      if ((await pedidoDe(pedidoId)).estado === "cancelado") break;
      await new Promise((ok) => setTimeout(ok, 200));
    }
    return pedidoDe(pedidoId);
  }

  /** Pedido de transferencia de 1 pieza; devuelve también su variante, para mirar la reserva. */
  async function pedidoConReserva() {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    return { ...p, varianteId: v.varianteId };
  }

  /** `datos` del aviso cancelado_plazo del pedido (falla si no se encoló). */
  async function datosCancelado(pedidoId: string) {
    const aviso = (await avisosDe(pedidoId)).find((a) => a.tipo === "cancelado_plazo");
    expect(aviso, "se encola cancelado_plazo").toBeDefined();
    return aviso!.datos;
  }

  it("3 rechazos y vencido hace 1 h, sin marca: no se cancela todavía y la reserva sigue", async () => {
    const p = await pedidoConReserva();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "otro");
    await vencerPago(p.pagoId, 1);
    const reserva = await inventarioDe(p.varianteId);
    expect(reserva).toEqual({ stock_actual: 5, stock_reservado: 1 });

    await liberar();

    expect(await pedidoDe(p.id), "espera 72 h tras el plazo").toHaveProperty("estado", "pendiente_pago");
    expect(await inventarioDe(p.varianteId)).toEqual(reserva);
  }, 60_000);

  it("3 rechazos y vencido hace 73 h, sin marca: se cancela, libera y avisa que se quedó sin intentos", async () => {
    const p = await pedidoConReserva();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "otro");
    await vencerPago(p.pagoId, 73);

    expect(await liberarHastaCancelar(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "plazo" });
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 0 });
    expect(await datosCancelado(p.id)).toEqual({
      tardio_hasta: expect.any(String),
      rondas_rechazadas: 3,
      sin_intentos: true,
      subio: true,
    });
  }, 60_000);

  it("3 rechazos con la marca «Me escribió a tiempo»: vencido hace 200 h, no se cancela", async () => {
    const p = await pedidoConReserva();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "otro");
    // Primero la marca, con el plazo vivo; después vence. El proceso solo mira que
    // la marca exista, no su hora.
    const escribio = new Date(new Date((await pedidoDe(p.id)).creado_en as string).getTime() + 1_000);
    const r = await marcar(aux, p.pagoId, escribio);
    expect(r.error, r.error?.message).toBeNull();
    await vencerPago(p.pagoId, 200);

    await liberar();

    expect(await pedidoDe(p.id), "con la marca nunca vence solo").toHaveProperty("estado", "pendiente_pago");
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 1 });
  }, 60_000);

  it("1 rechazo y vencido hace 1 h: se cancela al vencer, con rondas_rechazadas = 1 y sin sin_intentos", async () => {
    const p = await pedidoConReserva();
    await rondaRechazada(p.pagoId, "otro");
    await vencerPago(p.pagoId, 1);

    expect(await liberarHastaCancelar(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "plazo" });
    expect(await datosCancelado(p.id)).toEqual({ tardio_hasta: expect.any(String), rondas_rechazadas: 1, subio: true });
  }, 60_000);

  it("nunca subió nada: cancelado_plazo lleva solo tardio_hasta, como antes (sin subio)", async () => {
    const p = await pedidoConReserva();
    await vencerPago(p.pagoId, 1);

    expect(await liberarHastaCancelar(p.id)).toHaveProperty("estado", "cancelado");
    const datos = await datosCancelado(p.id);
    expect(datos).toEqual({ tardio_hasta: expect.any(String) });
    expect(datos).not.toHaveProperty("subio");
  }, 60_000);

  // ── B3-bis T19 (c) · el correo no dice «no recibimos tu comprobante» si sí lo subió ──

  it("3 rondas de «monto incompleto» y vencido hace 1 h: se cancela al vencer, sin espera; datos trae subio y no rondas_rechazadas", async () => {
    const p = await pedidoConReserva();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "monto_incompleto");
    expect(await sinSubida(p.pagoId), "3 comprobantes de monto incompleto no la dejan sin intentos").toBe(false);
    await vencerPago(p.pagoId, 1);

    expect(await liberarHastaCancelar(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "plazo" });
    const datos = await datosCancelado(p.id);
    // B4 T14 (0048 §10.2): lo que llegó (monto − $100 de faltante) se le devuelve con una compensación.
    expect(datos).toEqual({
      tardio_hasta: expect.any(String),
      subio: true,
      compensacion_id: expect.any(String),
      recibido: Number((await pagoDe(p.pagoId)).monto) - 100,
      // B4-bis T15: un tardío todavía lo reactiva (_pedido_reactivable): el correo dice «no elijas».
      reactivable: true,
    });
    expect(datos).not.toHaveProperty("rondas_rechazadas");
    expect(datos).not.toHaveProperty("sin_intentos");
  }, 60_000);

  it("8 comprobantes sin 3 rechazos y vencido hace 1 h: sigue pendiente_pago (espera de 72 h)", async () => {
    const p = await pedidoConReserva();
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 2);
    expect(await sinSubida(p.pagoId), "8 comprobantes").toBe(true);
    await vencerPago(p.pagoId, 1);

    await liberar();

    expect(await pedidoDe(p.id), "espera 72 h tras el plazo").toHaveProperty("estado", "pendiente_pago");
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 1 });
    expect((await avisosDe(p.id)).map((a) => a.tipo)).not.toContain("cancelado_plazo");
  }, 60_000);

  it("comprobante_rechazado lleva sin_subida cuando el rechazo llega a 8 comprobantes aunque le queden intentos", async () => {
    const p = await nuevoPedido();
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    const rechazos = async () =>
      (await avisosDe(p.id)).filter((a) => a.tipo === "comprobante_rechazado").map((a) => a.datos);
    expect((await rechazos()).map((d) => d.sin_subida), "6 comprobantes: todavía puede subir").toEqual([
      undefined,
      undefined,
    ]);

    await rondaRechazada(p.pagoId, "otro", 2);
    const ultimo = (await rechazos()).at(-1);
    expect(ultimo).toMatchObject({ intentos_restantes: 2, sin_subida: true });
  }, 60_000);

  // ── B3-bis T21 · 8 comprobantes de «monto incompleto» y lo que «Mi pedido» lee ──

  it("3+3+2 comprobantes de «monto incompleto» y vencido hace 73 h: se cancela; datos es tardio_hasta, sin_intentos y subio", async () => {
    const p = await pedidoConReserva();
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 2);
    expect(await sinSubida(p.pagoId), "8 comprobantes").toBe(true);
    await vencerPago(p.pagoId, 73);

    expect(await liberarHastaCancelar(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "plazo" });
    const datos = await datosCancelado(p.id);
    // B4 T14 (0048 §10.2): lo que llegó (monto − $100 de faltante) se le devuelve con una compensación.
    expect(datos).toEqual({
      tardio_hasta: expect.any(String),
      sin_intentos: true,
      subio: true,
      compensacion_id: expect.any(String),
      recibido: Number((await pagoDe(p.pagoId)).monto) - 100,
      // B4-bis T15: un tardío todavía lo reactiva (_pedido_reactivable): el correo dice «no elijas».
      reactivable: true,
    });
    expect(typeof datos.tardio_hasta).toBe("string");
    expect(datos).not.toHaveProperty("rondas_rechazadas");
  }, 60_000);

  it("mi_pedido: cada ronda previa lleva faltante (el de «monto incompleto»; null en las demás)", async () => {
    const p = await pedidoConToken();
    await rondaRechazada(p.pagoId, "monto_incompleto");
    await rondaRechazada(p.pagoId, "otro");
    const m = await rpcServidor<{ pago: { rondas_previas: Record<string, unknown>[] } } | null>("mi_pedido", {
      p_numero: p.numero,
      p_token: p.token,
      p_auth_uid: null,
    });
    expect(m!.pago.rondas_previas).toEqual([
      expect.objectContaining({ ronda: 1, estado: "rechazado", faltante: 100 }),
      expect.objectContaining({ ronda: 2, estado: "rechazado", faltante: null }),
    ]);
  }, 60_000);

  // ── T8 · «Esperando pago» lleva la marca y el «sin intentos» (A/H3) ──

  /** La fila del pago en «Esperando pago», leída como `u` (por PostgREST, con su sesión). */
  async function esperando(pagoId: string, u: UsuarioPrueba = aux) {
    const { data, error } = await u.sb
      .from("v_pagos_esperando")
      .select("pago_id, sin_subida, clienta_escribio_en")
      .eq("pago_id", pagoId);
    expect(error, error?.message).toBeNull();
    return (data ?? []) as { pago_id: string; sin_subida: boolean; clienta_escribio_en: string | null }[];
  }

  it("Esperando pago: sin_subida false con 2 rechazos y true con el 3.º; tras marcar sale la hora", async () => {
    const p = await nuevoPedido();
    await rondaRechazada(p.pagoId, "otro");
    await rondaRechazada(p.pagoId, "otro");
    expect(await esperando(p.pagoId), "2 rechazos").toEqual([
      { pago_id: p.pagoId, sin_subida: false, clienta_escribio_en: null },
    ]);

    await rondaRechazada(p.pagoId, "otro");
    expect(await esperando(p.pagoId), "3 rechazos").toEqual([
      { pago_id: p.pagoId, sin_subida: true, clienta_escribio_en: null },
    ]);

    // Un segundo después del pedido (reloj de la BD): dentro del plazo.
    const escribio = new Date(new Date((await pedidoDe(p.id)).creado_en as string).getTime() + 1_000);
    const r = await marcar(aux, p.pagoId, escribio);
    expect(r.error, r.error?.message).toBeNull();
    const filas = await esperando(p.pagoId);
    expect(filas, "sigue esperando pago, ya con la marca").toEqual([
      { pago_id: p.pagoId, sin_subida: true, clienta_escribio_en: expect.any(String) },
    ]);
    expect(new Date(filas[0].clienta_escribio_en as string).getTime(), "la hora del mensaje").toBe(
      escribio.getTime(),
    );
  }, 60_000);

  it("Esperando pago: 3 rondas de «monto incompleto» no dejan sin intentos; 8 comprobantes sí", async () => {
    const p = await nuevoPedido();
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 1);
    expect(await esperando(p.pagoId), "7 comprobantes en 3 rondas de monto incompleto").toEqual([
      { pago_id: p.pagoId, sin_subida: false, clienta_escribio_en: null },
    ]);

    await rondaRechazada(p.pagoId, "monto_incompleto", 1);
    expect(await esperando(p.pagoId), "8 comprobantes").toEqual([
      { pago_id: p.pagoId, sin_subida: true, clienta_escribio_en: null },
    ]);
  }, 60_000);

  it("Esperando pago: almacén ve 0 filas; la auxiliar sí ve el pago", async () => {
    const almacen = await crearAdmin("almacen");
    const p = await nuevoPedido();
    expect(await esperando(p.pagoId, almacen), "almacén").toEqual([]);
    expect(await esperando(p.pagoId), "auxiliar").toEqual([
      { pago_id: p.pagoId, sin_subida: false, clienta_escribio_en: null },
    ]);
  }, 60_000);

  it("v_pagos_esperando corre con los permisos de quien la lee (security_invoker=on)", async () => {
    const [r] = await sql<{ opciones: string[] | null }>(
      `select c.reloptions as opciones from pg_class c
        where c.relname = 'v_pagos_esperando' and c.relnamespace = 'public'::regnamespace`,
    );
    expect(r.opciones ?? []).toContain("security_invoker=on");
  });
});
