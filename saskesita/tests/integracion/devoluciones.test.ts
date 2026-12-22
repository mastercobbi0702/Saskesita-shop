/**
 * 3e · Después del envío (A.2): «Quiero devolverlo», «Ya lo recibí», registro
 * del panel (correo o WhatsApp) y plazos de 5 días hábiles.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import {
  codigoCancelacion,
  codigoDe,
  datos,
  idDeDevolucion,
  entregar,
  enviar,
  pagar,
  pedidoDe,
  pedir,
  sql,
  tiposDeAviso,
  type PedidoPrueba,
} from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();

describe.skipIf(!HAY_DB)("Devoluciones: solicitud y registro (0036 §E6)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  async function enviado(): Promise<PedidoPrueba> {
    const p = await pedir([{ precio: 300 }, { precio: 200 }]);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    return p;
  }

  function solicitar(p: PedidoPrueba, codigo: string | null, ids: string[] | null = null) {
    return DB.rpc("solicitar_devolucion", {
      p_numero: p.numero,
      p_token: p.token,
      p_auth_uid: null,
      p_codigo: codigo,
      p_item_ids: ids,
    });
  }

  function registrar(
    quien: UsuarioPrueba,
    p: PedidoPrueba,
    o: { tipo?: string; avisado: string; nota?: string; ids?: string[] | null },
  ) {
    return quien.sb.rpc("registrar_devolucion_panel", {
      p_pedido_id: p.id,
      p_tipo: o.tipo ?? "revocacion",
      p_origen: "whatsapp",
      p_avisado_en: o.avisado,
      p_item_ids: o.ids ?? null,
      p_nota: o.nota ?? "Me escribió que quiere devolverlo",
    });
  }

  it("en enviado, «Quiero devolverlo» por enlace crea la solicitud con la hora del código", async () => {
    const p = await enviado();
    const { codigo, codigoId } = await codigoCancelacion(p);
    const [c] = await sql<{ creado_en: Date }>(
      "select creado_en from public.codigos_acceso where id = $1",
      [codigoId],
    );

    const r = datos<{ ok: boolean; devolucion_id: string; enviar_antes_de: string }>(
      await solicitar(p, codigo),
    );

    expect(r.ok).toBe(true);
    const [d] = await sql<{ estado: string; tipo: string; origen_aviso: string; avisado_en: Date; pedido_item_ids: string[] | null }>(
      "select estado, tipo, origen_aviso, avisado_en, pedido_item_ids from public.devoluciones where id = $1",
      [r.devolucion_id],
    );
    expect(d).toMatchObject({ estado: "solicitada", tipo: "revocacion", origen_aviso: "mi_pedido", pedido_item_ids: null });
    expect(d.avisado_en.getTime()).toBe(c.creado_en.getTime());
    expect((await pedidoDe(p.id)).estado).toBe("enviado");
    expect(await tiposDeAviso(p.id)).toEqual(
      expect.arrayContaining(["devolucion_solicitada", "tienda_cancelacion_clienta"]),
    );
    const [esperado] = await sql<{ t: Date }>(
      "select public._mas_dias_habiles($1::timestamptz, 10) as t",
      [d.avisado_en],
    );
    expect(new Date(r.enviar_antes_de).getTime()).toBe(esperado.t.getTime());
  });

  it("sin código por enlace → CODIGO_INVALIDO; la segunda solicitud devuelve la misma", async () => {
    const p = await enviado();
    expect(codigoDe(await solicitar(p, null))).toBe("CODIGO_INVALIDO");
    const { codigo } = await codigoCancelacion(p);
    const a = datos<{ devolucion_id: string }>(await solicitar(p, codigo));
    const b = datos<{ ya_solicitada: boolean; devolucion_id: string }>(await solicitar(p, null));
    expect(b).toMatchObject({ ya_solicitada: true, devolucion_id: a.devolucion_id });
  });

  it("antes de enviar, la vía es cancelar → PEDIDO_CERRADO", async () => {
    const p = await pedir();
    const { codigo } = await codigoCancelacion(p);
    expect(codigoDe(await solicitar(p, codigo))).toBe("PEDIDO_CERRADO");
  });

  it("«Ya lo recibí» pasa a entregado y fija entregado_en, una sola vez", async () => {
    const p = await enviado();
    const ok = (await DB.rpc("confirmar_recibido", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }));
    const r = datos<{ ok: boolean; entregado_en: string; devolver_hasta: string }>(ok);
    expect(r.ok).toBe(true);
    const ped = await pedidoDe(p.id);
    expect(ped.estado).toBe("entregado");
    expect(new Date(ped.entregado_en!).getTime()).toBe(new Date(r.entregado_en).getTime());

    const otra = datos<{ ya_entregado: boolean }>(
      await DB.rpc("confirmar_recibido", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    expect(otra.ya_entregado).toBe(true);

    const sinEnviar = await pedir();
    expect(
      codigoDe(await DB.rpc("confirmar_recibido", { p_numero: sinEnviar.numero, p_token: sinEnviar.token, p_auth_uid: null })),
    ).toBe("PEDIDO_CERRADO");
  });

  it("cuando el panel marca entregado, el trigger de 3a fija entregado_en", async () => {
    const p = await enviado();
    const { error } = await jefa.sb.from("pedidos").update({ estado: "entregado" }).eq("id", p.id);
    expect(error, error?.message).toBeNull();
    expect((await pedidoDe(p.id)).entregado_en).not.toBeNull();
  });

  it("plazo con festivo: entregado el lunes 14/09/2026, vence el martes 22/09 a las 23:59:59 (16/09 no cuenta)", async () => {
    const dentro = await enviado();
    const fuera = await enviado();
    for (const p of [dentro, fuera]) await entregar(p.id, "2026-09-14T12:00:00-06:00");

    const id = idDeDevolucion(await registrar(auxiliar, dentro, { avisado: "2026-09-22T23:30:00-06:00" }));
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(codigoDe(await registrar(auxiliar, fuera, { avisado: "2026-09-23T00:30:00-06:00" }))).toBe(
      "FUERA_DE_PLAZO",
    );
  });

  it("plazo con fin de semana: entregado el viernes 02/10/2026, vence el viernes 09/10", async () => {
    const dentro = await enviado();
    const fuera = await enviado();
    for (const p of [dentro, fuera]) await entregar(p.id, "2026-10-02T12:00:00-06:00");

    datos(await registrar(jefa, dentro, { avisado: "2026-10-09T20:00:00-06:00" }));
    expect(codigoDe(await registrar(jefa, fuera, { avisado: "2026-10-12T09:00:00-06:00" }))).toBe(
      "FUERA_DE_PLAZO",
    );
  });

  // B7-ter T1 (D-b): la segunda vez dice que ya existía (el panel lo avisa en vez de recargar).
  it("el panel no acepta un aviso futuro y dos clics dan el mismo id, la segunda vez con «ya existía»", async () => {
    const p = await enviado();
    const futuro = new Date(Date.now() + 3600_000).toISOString();
    expect(codigoDe(await registrar(jefa, p, { avisado: futuro }))).toBe("AVISO_FUTURO");
    const hace = new Date(Date.now() - 3600_000).toISOString();
    type Registro = { devolucion_id: string; ya_existia: boolean };
    const a = datos<Registro>(await registrar(jefa, p, { avisado: hace }));
    expect(a).toEqual({ devolucion_id: expect.stringMatching(/^[0-9a-f-]{36}$/), ya_existia: false });
    expect(datos<Registro>(await registrar(jefa, p, { avisado: hace }))).toEqual({ devolucion_id: a.devolucion_id, ya_existia: true });
    // Una revocación abierta: otra con otra hora (otras piezas) también devuelve la que había.
    const otra = new Date(Date.now() - 1800_000).toISOString();
    expect(datos<Registro>(await registrar(jefa, p, { avisado: otra, ids: [p.itemIds[0]] }))).toEqual({
      devolucion_id: a.devolucion_id,
      ya_existia: true,
    });
    const [{ n }] = await sql<{ n: number }>("select count(*)::int as n from public.devoluciones where pedido_id = $1", [p.id]);
    expect(n).toBe(1);
  });

  // Revisión de B7-ter T1 (4; D-a): la hora del mensaje decide FUERA_DE_PLAZO; una anterior a la compra
  // es un error de captura. Al minuto de la compra sí vale (el panel captura minutos).
  it("registrar con una hora del mensaje anterior a la compra → FECHA_ANTERIOR_AL_PEDIDO; al minuto de la compra, sí", async () => {
    const p = await enviado();
    const [{ creado }] = await sql<{ creado: Date }>("select creado_en as creado from public.pedidos where id = $1", [p.id]);
    const minuto = new Date(Math.floor(creado.getTime() / 60_000) * 60_000);
    expect(codigoDe(await registrar(jefa, p, { avisado: new Date(minuto.getTime() - 1000).toISOString() }))).toBe(
      "FECHA_ANTERIOR_AL_PEDIDO",
    );
    expect(codigoDe(await registrar(jefa, p, { tipo: "defecto", avisado: "2026-01-02T10:00:00-06:00" }))).toBe(
      "FECHA_ANTERIOR_AL_PEDIDO",
    );
    const [{ n }] = await sql<{ n: number }>("select count(*)::int as n from public.devoluciones where pedido_id = $1", [p.id]);
    expect(n).toBe(0);
    expect(idDeDevolucion(await registrar(jefa, p, { avisado: minuto.toISOString() }))).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("reclamación por defecto: 15 días para responder y la nota como evidencia", async () => {
    const p = await enviado();
    await entregar(p.id);
    const avisado = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const id = idDeDevolucion(
      await registrar(jefa, p, { tipo: "defecto", avisado, nota: "Llegó con la caja rota; mandó 3 fotos" }),
    );
    const [d] = await sql<{ responder_antes_de: Date; evidencias: string; estado: string }>(
      "select responder_antes_de, evidencias, estado from public.devoluciones where id = $1",
      [id],
    );
    expect(d.estado).toBe("solicitada");
    expect(d.evidencias).toBe("Llegó con la caja rota; mandó 3 fotos");
    expect(d.responder_antes_de.getTime()).toBe(new Date(avisado).getTime() + 15 * 86_400_000);
    expect(codigoDe(await registrar(jefa, p, { tipo: "garantia", avisado }))).toBe("MOTIVO_INVALIDO");
  });

  it("almacén no registra devoluciones", async () => {
    const p = await enviado();
    expect(codigoDe(await registrar(almacen, p, { avisado: new Date().toISOString() }))).toBe(
      "ROL_INSUFICIENTE",
    );
  });

  it("marcar enviada guarda la guía de regreso; con fecha futura → AVISO_FUTURO", async () => {
    const p = await enviado();
    await entregar(p.id);
    const id = idDeDevolucion(await registrar(jefa, p, { avisado: new Date(Date.now() - 60_000).toISOString() }));
    const futuro = new Date(Date.now() + 3600_000).toISOString();
    expect(
      codigoDe(await auxiliar.sb.rpc("marcar_devolucion_enviada", { p_devolucion_id: id, p_guia: "EST123", p_enviado_en: futuro })),
    ).toBe("AVISO_FUTURO");
    datos(await auxiliar.sb.rpc("marcar_devolucion_enviada", { p_devolucion_id: id, p_guia: "EST123", p_enviado_en: null }));
    const [d] = await sql<{ guia_regreso: string; medio_regreso: string; enviado: boolean }>(
      "select guia_regreso, medio_regreso, enviado_en is not null as enviado from public.devoluciones where id = $1",
      [id],
    );
    expect(d).toEqual({ guia_regreso: "EST123", medio_regreso: "paqueteria", enviado: true });
  });

  // B7-ter T1 (D-a): «la mandó el…» no puede ser anterior a la compra (sin otro límite más fino: la dueña
  // puede registrar tarde lo que pasó antes). Al minuto de la compra sí vale (el panel captura minutos).
  it("marcar enviada con una fecha anterior a la compra → FECHA_ANTERIOR_AL_PEDIDO; al minuto de la compra, sí", async () => {
    const p = await enviado();
    await entregar(p.id);
    const id = idDeDevolucion(await registrar(jefa, p, { avisado: new Date(Date.now() - 60_000).toISOString() }));
    const [{ creado }] = await sql<{ creado: Date }>("select creado_en as creado from public.pedidos where id = $1", [p.id]);
    const minuto = new Date(Math.floor(creado.getTime() / 60_000) * 60_000);
    const marcar = (en: Date) =>
      auxiliar.sb.rpc("marcar_devolucion_enviada", { p_devolucion_id: id, p_guia: "EST124", p_enviado_en: en.toISOString() });
    expect(codigoDe(await marcar(new Date(minuto.getTime() - 1000)))).toBe("FECHA_ANTERIOR_AL_PEDIDO");
    const [antes] = await sql<{ enviado: boolean }>("select enviado_en is not null as enviado from public.devoluciones where id = $1", [id]);
    expect(antes.enviado).toBe(false);
    datos(await marcar(minuto));
    const [d] = await sql<{ enviado_en: Date }>("select enviado_en from public.devoluciones where id = $1", [id]);
    expect(d.enviado_en.getTime()).toBe(minuto.getTime());
  });

  it("5 códigos malos seguidos responden CODIGO_INVALIDO (sin excepción) y el correcto ya no sirve (n.º 4)", async () => {
    const p = await enviado();
    const { codigo, codigoId } = await codigoCancelacion(p);
    const malo = codigo === "999999" ? "888888" : "999999";
    // {ok:false} y no raise: con una excepción se deshace el intento y nunca llegaría a 5.
    for (let i = 0; i < 5; i++) expect(codigoDe(await solicitar(p, malo)), `intento ${i + 1}`).toBe("CODIGO_INVALIDO");
    expect(codigoDe(await solicitar(p, codigo)), "invalidado tras 5 fallos").toBe("CODIGO_INVALIDO");
    const [f] = await sql<{ intentos: number; invalidado: boolean }>(
      "select intentos, invalidado_en is not null as invalidado from public.codigos_acceso where id = $1",
      [codigoId],
    );
    expect(f).toEqual({ intentos: 5, invalidado: true });
    const [{ n }] = await sql<{ n: number }>(
      "select count(*)::int as n from public.devoluciones where pedido_id = $1",
      [p.id],
    );
    expect(n).toBe(0);
  });

  it("T21: tras la reversa de la pena (preventa_anticipo con lo de existencia ya enviado) la devolución abierta sigue pudiéndose marcar enviada", async () => {
    const p = await pedir([{ precio: 300 }, { precio: 400, preventa: true }]);
    await pagar(jefa, p.pagoId);
    await sql(
      "update public.pedidos set estado = 'enviado', existencia_enviada_en = now(), guia_existencia = 'GUIA-3E', guia_tracking = 'GUIA-3E' where id = $1",
      [p.id],
    );
    const { codigo } = await codigoCancelacion(p);
    const { devolucion_id } = datos<{ devolucion_id: string }>(await solicitar(p, codigo, [p.itemIds[0]]));
    // Lo que deja _revertir_pena_preventa (§D, n.º 20): vuelve a preventa_anticipo sin guía ni entrega.
    await sql(
      "update public.pedidos set estado = 'preventa_anticipo', guia_tracking = null, entregado_en = null where id = $1",
      [p.id],
    );

    datos(
      await auxiliar.sb.rpc("marcar_devolucion_enviada", { p_devolucion_id: devolucion_id, p_guia: "EST999", p_enviado_en: null }),
    );
    const [d] = await sql<{ estado: string; guia_regreso: string }>(
      "select estado, guia_regreso from public.devoluciones where id = $1",
      [devolucion_id],
    );
    expect(d).toEqual({ estado: "solicitada", guia_regreso: "EST999" });
  });

  describe("el aviso a la tienda de cada devolución no choca con otro del mismo pedido", () => {
    const porSesion = (rpc: string, p: PedidoPrueba, u: UsuarioPrueba, extra: Record<string, unknown> = {}) =>
      DB.rpc(rpc, { p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: null, ...extra });
    const avisosTienda = async (pedidoId: string) =>
      (await tiposDeAviso(pedidoId)).filter((t) => t === "tienda_cancelacion_clienta").length;

    it("rechazada la primera, la segunda devolución también avisa a la tienda", async () => {
      const u = await crearUsuario();
      const p = await pedir([{ precio: 300 }], { clienta: u });
      await pagar(jefa, p.pagoId);
      await enviar(p.id);
      const a = datos<{ devolucion_id: string }>(await porSesion("solicitar_devolucion", p, u));
      datos(
        await jefa.sb.rpc("rechazar_devolucion", {
          p_devolucion_id: a.devolucion_id,
          p_motivo: "incompleta",
          p_nota: "Faltó la caja (prueba 3e)",
        }),
      );

      const b = datos<{ devolucion_id: string }>(await porSesion("solicitar_devolucion", p, u));

      expect(b.devolucion_id).not.toBe(a.devolucion_id);
      expect(await avisosTienda(p.id)).toBe(2);
    });

    it("T21: devolución pedida, reversa de la pena y «Cancelar mi compra» total: la cancelación también avisa", async () => {
      const u = await crearUsuario();
      const p = await pedir([{ precio: 300 }, { precio: 400, preventa: true }], { clienta: u });
      await pagar(jefa, p.pagoId);
      await sql(
        "update public.pedidos set estado = 'enviado', existencia_enviada_en = now(), guia_existencia = 'GUIA-3E', guia_tracking = 'GUIA-3E' where id = $1",
        [p.id],
      );
      const { devolucion_id } = datos<{ devolucion_id: string }>(
        await porSesion("solicitar_devolucion", p, u, { p_item_ids: [p.itemIds[0]] }),
      );
      // Lo que deja _revertir_pena_preventa (§D, n.º 20): vuelve a preventa_anticipo sin guía ni entrega.
      await sql(
        "update public.pedidos set estado = 'preventa_anticipo', guia_tracking = null, entregado_en = null where id = $1",
        [p.id],
      );
      datos(
        await jefa.sb.rpc("marcar_devolucion_recibida", {
          p_devolucion_id: devolucion_id,
          p_nota: "Llegó sin usar",
          p_punto_entrega: null,
        }),
      );

      expect(datos<{ ok: boolean; total: boolean }>(await porSesion("cancelar_por_clienta", p, u))).toMatchObject({
        ok: true,
        total: true,
      });
      expect(await avisosTienda(p.id)).toBe(2);
    });
  });

  it("una clienta con cuenta pide la devolución con su sesión, sin código", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    const r = datos<{ ok: boolean }>(
      await DB.rpc("solicitar_devolucion", {
        p_numero: p.numero,
        p_token: null,
        p_auth_uid: u.userId,
        p_codigo: null,
        p_item_ids: [p.itemIds[0]],
      }),
    );
    expect(r.ok).toBe(true);
  });
});
