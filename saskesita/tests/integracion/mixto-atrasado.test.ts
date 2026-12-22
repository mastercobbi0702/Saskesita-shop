/**
 * 3d · D9: mixto con la preventa atrasada (A.1.1, decisión 7; I8 con su excepción).
 * La clienta elige que se le mande ya lo de existencia pagando el envío extra;
 * sale solo después de pagarlo y sin cambiar el estado del pedido.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";
import {
  avisosDePedido,
  compensacionesDe,
  pedidoDe,
  revertido,
  rondaDe,
  sql,
  type Fila,
} from "../helpers/pedido-y-pago";
import {
  atrasar,
  codigoDe,
  comoSesion,
  confirmado,
  datos,
  entregarAvisosSaldo,
  fechaCentro,
  fijarRegla,
  pagosDe,
  pagoSaldo,
  preventaVerificada,
  renglonesDe,
  terminosConL2,
  vencerSaldo,
  vencerUno,
  type PedidoPreventa,
} from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
let nRef = 0;

describe.skipIf(!HAY_DB)("3d · mixto con la preventa atrasada (0036 §D9)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;
  let l2: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
    l2 = await terminosConL2(true);
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Mixto (existencia $300 + preventa $1,000) con el anticipo verificado; atrasado salvo que se diga. */
  async function mixto(atrasado = true): Promise<PedidoPreventa> {
    const p = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);
    if (atrasado) await atrasar([p.itemIds[1]], 1);
    return p;
  }
  const pedirEnvio = (p: PedidoPreventa, token = p.token) =>
    DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: token, p_auth_uid: null });

  /** La clienta sube su comprobante del cargo y la dueña lo aprueba (3b). */
  async function pagarCargo(pagoId: string, monto = 200) {
    await conComprobante(pagoId);
    datos(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: pagoId,
        p_comprobante_ids: await rondaDe(pagoId),
        p_monto_recibido: monto,
        p_referencia: `${MARCA}-extra-${nRef++}`,
      }),
    );
  }

  it("antes de la llegada prometida responde MIXTO_NO_ATRASADO", async () => {
    const p = await mixto(false);
    expect(codigoDe(await pedirEnvio(p))).toBe("MIXTO_NO_ATRASADO");
  });

  it("dos clics: un solo cargo de 48 h con la tarifa por piezas y su aviso", async () => {
    const p = await mixto();

    const a = datos<Fila>(await pedirEnvio(p));
    const b = datos<Fila>(await pedirEnvio(p));

    expect(a).toMatchObject({ ok: true, monto: 200, aprobado: false });
    expect(b).toMatchObject({ ok: true, ya_existe: true, pago_id: a.pago_id });
    expect(await pagosDe(p.id, "envio_extra")).toHaveLength(1);
    const [g] = await sql<{ ok: boolean }>(
      "select abs(extract(epoch from (vence_en - creado_en)) - 48 * 3600) < 5 as ok from public.pagos where id = $1",
      [a.pago_id],
    );
    expect(g.ok).toBe(true);
    const aviso = (await avisosDePedido(p.id)).find((x) => x.clave_idem === `extra:${a.pago_id}`);
    expect(aviso).toMatchObject({ tipo: "envio_extra_pendiente", datos: { pago_id: a.pago_id, monto: 200 } });
  });

  it("sin pagarlo no sale nada a logística (I8)", async () => {
    const p = await mixto();
    datos(await pedirEnvio(p));
    expect(
      codigoDe(
        await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA123456" }),
      ),
    ).toBe("EXISTENCIA_NO_LISTA");
  });

  it("pagado: Logística envía lo de existencia sin tocar la preventa, el inventario ni el estado", async () => {
    const p = await mixto();
    const cargo = datos<Fila>(await pedirEnvio(p)).pago_id as string;
    const antes = await inventarioDe(p.varianteIds[0]);

    await pagarCargo(cargo);

    const pe = await pedidoDe(p.id);
    expect(pe.estado, "el cargo no cambia el estado del pedido (I8)").toBe("preventa_anticipo");
    expect(pe.existencia_lista_envio_en).not.toBeNull();
    expect(await pagosDe(p.id, "envio_extra")).toMatchObject([{ estado: "aprobado" }]);
    expect(await inventarioDe(p.varianteIds[0]), "no se vuelve a descontar lo de existencia").toEqual(antes);
    expect((await renglonesDe(p))[1]).toMatchObject({ llegada_registrada_en: null, cancelado_en: null });

    const r = datos(
      await auxiliar.sb.rpc("enviar_lo_de_existencia", {
        p_pedido_id: p.id,
        p_paqueteria: "estafeta",
        p_guia: "GUIA123456",
      }),
    );
    expect(r).toMatchObject({ ok: true });
    const despues = await pedidoDe(p.id);
    expect(despues).toMatchObject({ guia_existencia: "GUIA123456", estado: "preventa_anticipo" });
    expect(despues.existencia_enviada_en).not.toBeNull();
    const aviso = (await avisosDePedido(p.id)).find((x) => x.clave_idem === `exist:${p.id}`);
    expect(aviso).toMatchObject({ tipo: "existencia_enviada", datos: { paqueteria: "estafeta" } });
    expect(
      datos(await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "OTRA12345" })),
    ).toMatchObject({ ok: true, ya_enviado: true, guia: "GUIA123456" });
  });

  it("vence sin pagar: se cierra, el pedido sigue vivo y se puede volver a pedir", async () => {
    const p = await mixto();
    const viejo = datos<Fila>(await pedirEnvio(p)).pago_id as string;
    await sql("update public.pagos set vence_en = now() - interval '1 hour' where id = $1", [viejo]);

    const nuevo = datos<Fila>(await pedirEnvio(p));

    expect(nuevo.pago_id).not.toBe(viejo);
    const pagos = await pagosDe(p.id, "envio_extra");
    expect(pagos.find((x) => x.id === viejo)).toMatchObject({ cerrado_motivo: "envio_extra_vencido" });
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
  });

  it("la preventa llega con el cargo pagado y sin enviar: envio_no_prestado y todo sale junto", async () => {
    const p = await mixto();
    const cargo = datos<Fila>(await pedirEnvio(p)).pago_id as string;
    await pagarCargo(cargo);

    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));

    const comp = (await compensacionesDe(p.id)).find((c) => c.causa === "envio_no_prestado");
    expect(comp).toMatchObject({ pago_id: cargo, monto_de_pago: 200, estado: "esperando_eleccion" });
    expect((await pedidoDe(p.id)).existencia_lista_envio_en).toBeNull();
  });

  it("si el cargo se aprueba cuando la preventa ya llegó, también se compensa", async () => {
    const p = await mixto();
    const cargo = datos<Fila>(await pedirEnvio(p)).pago_id as string;
    await conComprobante(cargo); // ronda abierta: la llegada no puede cerrarlo
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));

    datos(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: cargo,
        p_comprobante_ids: await rondaDe(cargo),
        p_monto_recibido: 200,
        p_referencia: `${MARCA}-extra-${nRef++}`,
      }),
    );

    expect((await compensacionesDe(p.id)).find((c) => c.causa === "envio_no_prestado")).toMatchObject({
      pago_id: cargo,
      monto_de_pago: 200,
    });
    expect((await pedidoDe(p.id)).existencia_lista_envio_en).toBeNull();
  });

  it("con envio_extra_lo_paga_clienta en false: el cargo nace en $0 y se aprueba solo", async () => {
    const p = await mixto();

    const r = await revertido(async (c) => {
      await c.query(
        `update public.configuracion set valor = jsonb_set(valor, '{envio_extra_lo_paga_clienta}', 'false'::jsonb)
          where clave = 'plazos'`,
      );
      const cargo = (await c.query<{ r: Fila }>("select public._crear_cargo_envio_extra($1) as r", [p.id])).rows[0].r;
      const pe = (
        await c.query<Fila>("select existencia_lista_envio_en is not null as lista from public.pedidos where id = $1", [p.id])
      ).rows[0];
      const pago = (
        await c.query<Fila>("select estado::text as estado from public.pagos where id = $1", [cargo.pago_id])
      ).rows[0];
      return { cargo, pe, pago };
    });

    expect(r.cargo).toMatchObject({ ok: true, monto: 0, aprobado: true });
    expect(r.pago).toEqual({ estado: "aprobado" });
    expect(r.pe).toEqual({ lista: true });
  });

  it("panel: por WhatsApp con la fecha del mensaje, nunca futura, y queda la constancia", async () => {
    const p = await mixto();
    const pedirPanel = (origen: string, avisado: string) =>
      auxiliar.sb.rpc("enviar_existencia_mixto", {
        p_pedido_id: p.id,
        p_origen: origen,
        p_avisado_en: avisado,
        p_nota: "Pidió por WhatsApp que se le mande ya",
      });

    expect(codigoDe(await pedirPanel("whatsapp", new Date(Date.now() + 3600_000).toISOString()))).toBe("AVISO_FUTURO");
    expect(codigoDe(await pedirPanel("telefono", new Date().toISOString()))).toBe("MOTIVO_INVALIDO");
    const r = datos<Fila>(await pedirPanel("whatsapp", new Date(Date.now() - 3600_000).toISOString()));

    expect(r).toMatchObject({ ok: true, monto: 200 });
    const [b] = await sql<{ datos: Fila }>(
      "select datos_despues as datos from public.auditoria_pedidos where registro_id = $1 and accion = 'PEDIR_ENVIO_EXISTENCIA'",
      [p.id],
    );
    expect(b.datos).toMatchObject({ origen: "whatsapp", pago_id: r.pago_id });
  });

  // B7-quater T1 ([7]): «Cuándo lo pidió (vacío = ahora)» llega nulo: la hora la pone la BASE (now()), no
  // el reloj de la computadora de la dueña, que adelantado daba AVISO_FUTURO.
  it("panel: sin «Cuándo lo pidió» (nulo) la hora es ahora, con el reloj de la base", async () => {
    const p = await mixto();
    const [{ antes }] = await sql<{ antes: Date }>("select now() as antes");
    const r = datos<Fila>(
      await auxiliar.sb.rpc("enviar_existencia_mixto", {
        p_pedido_id: p.id,
        p_origen: "correo",
        p_avisado_en: null as unknown as string,
        p_nota: "Pidió por correo que se le mande ya",
      }),
    );
    const [{ despues }] = await sql<{ despues: Date }>("select now() as despues");
    expect(r).toMatchObject({ ok: true });
    const [b] = await sql<{ avisado: Date }>(
      `select (datos_despues->>'avisado_en')::timestamptz as avisado from public.auditoria_pedidos
        where registro_id = $1 and accion = 'PEDIR_ENVIO_EXISTENCIA'`,
      [p.id],
    );
    expect(b.avisado.getTime()).toBeGreaterThanOrEqual(antes.getTime());
    expect(b.avisado.getTime()).toBeLessThanOrEqual(despues.getTime());
  });

  // Residual 3c·10 (H1 del preflight): el cargo y el saldo no deben convivir, porque
  // _pago_vigente solo muestra uno y el cargo quedaría escondido o huérfano.
  it("preventa ya lista (legado) con saldo pendiente: MIXTO_NO_ATRASADO y no nace cargo", async () => {
    const p = await mixto();
    await sql("update public.pedidos set preventa_lista_en = now() - interval '2 days' where id = $1", [p.id]);
    await sql(
      `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
       values ($1, 'transferencia_manual', 500, 'pendiente', 'saldo')`,
      [p.id],
    );

    expect(codigoDe(await pedirEnvio(p))).toBe("MIXTO_NO_ATRASADO");
    expect(await pagosDe(p.id, "envio_extra")).toHaveLength(0);
  });

  it("con el cargo pendiente en revisión y la preventa ya llegada, no se vuelve a ofrecer", async () => {
    const p = await mixto();
    const cargo = datos<Fila>(await pedirEnvio(p)).pago_id as string;
    await conComprobante(cargo); // ronda abierta: la llegada no puede cerrarlo
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));

    expect(codigoDe(await pedirEnvio(p))).toBe("MIXTO_NO_ATRASADO");
    expect(await pagosDe(p.id, "envio_extra")).toHaveLength(1);
  });

  // Revisión final de 3d: lo de existencia ya salió con el envío extra y después se cae la
  // preventa. La clienta pagó dos envíos y recibió uno: el original no se prestó (COH-03).
  async function existenciaEnviada(): Promise<PedidoPreventa> {
    const p = await mixto();
    await pagarCargo(datos<Fila>(await pedirEnvio(p)).pago_id as string);
    datos(
      await auxiliar.sb.rpc("enviar_lo_de_existencia", {
        p_pedido_id: p.id,
        p_paqueteria: "estafeta",
        p_guia: "GUIA123456",
      }),
    );
    return p;
  }
  const vivas = async (pedidoId: string, causa: string) =>
    (await compensacionesDe(pedidoId)).filter(
      (c) => c.causa === causa && !["cancelada", "sin_efecto"].includes(c.estado as string),
    );
  /** Llega la preventa y su saldo vence (pena opcional), todo en una transacción. */
  async function llegaYVence(p: PedidoPreventa, pena: boolean): Promise<string> {
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const pago = (await pagoSaldo(p.id))!.id as string;
    return confirmado(async (c) => {
      await vencerSaldo(pago, 4, c);
      if (pena) {
        await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 }, c);
        await entregarAvisosSaldo(p.id, pago, undefined, c);
      }
      return vencerUno(p.id, pago, c);
    });
  }

  it("lo de existencia ya salió y el proveedor cancela la preventa: el envío original se compensa sin bono", async () => {
    const p = await existenciaEnviada();

    datos(
      await jefa.sb.rpc("cancelar_preventa_renglones", {
        p_pedido_id: p.id,
        p_item_ids: [p.itemIds[1]],
        p_causa: "proveedor",
        p_motivo: "El proveedor ya no lo surte",
      }),
    );

    expect(await vivas(p.id, "proveedor")).toMatchObject([{ monto_de_pago: 500 }]);
    const envio = await vivas(p.id, "envio_no_prestado");
    expect(envio).toMatchObject([
      { pago_id: null, monto_de_pago: 200, estado: "esperando_eleccion", opciones: ["reembolso", "credito"] },
    ]);
    expect(envio[0].bono_pct ?? 0).toBe(0);
    const aviso = (await avisosDePedido(p.id)).find((x) => x.clave_idem === `comp_of:${envio[0].id}`);
    expect(aviso).toMatchObject({ tipo: "compensacion_ofrecida" });
  });

  it("lo de existencia ya salió y la preventa vence con pena: nace envio_no_prestado por el envío original", async () => {
    const p = await existenciaEnviada();

    expect(await llegaYVence(p, true)).toBe("vencido");

    expect(await vivas(p.id, "no_liquidado")).toHaveLength(0);
    expect(await vivas(p.id, "envio_no_prestado")).toMatchObject([
      { pago_id: null, monto_de_pago: 200, opciones: ["reembolso", "credito"] },
    ]);
  });

  it("lo de existencia ya salió y la preventa vence sin pena: el envío original va al saldo a favor", async () => {
    const p = await existenciaEnviada();

    expect(await llegaYVence(p, false)).toBe("vencido");

    expect(await vivas(p.id, "no_liquidado")).toMatchObject([{ monto_de_pago: 700, sin_caducidad: true }]);
  });

  // N.º 20 de «Cambios propuestos al mapa»: si ya no queda nada por mandar, el pedido no vuelve a
  // la cola de envío; T12 sigue con T14 (pagado → enviado) en la misma transacción.
  /** Cambios de estado del pedido en la bitácora (trg_audit_pedidos), del más viejo al más nuevo. */
  const cambiosDeEstado = async (pedidoId: string) =>
    (
      await sql<{ paso: string }>(
        `select (datos_antes ->> 'estado') || '>' || (datos_despues ->> 'estado') as paso
           from public.auditoria_pedidos
          where registro_id = $1 and accion = 'UPDATE'
            and datos_antes ->> 'estado' is distinct from datos_despues ->> 'estado'
          order by id`,
        [pedidoId],
      )
    ).map((f) => f.paso);
  const avisoVencida = async (pedidoId: string) =>
    (await avisosDePedido(pedidoId)).find((x) => x.clave_idem === `vencida:${pedidoId}`);
  const cancelarPorProveedor = async (p: PedidoPreventa) =>
    datos(
      await jefa.sb.rpc("cancelar_preventa_renglones", {
        p_pedido_id: p.id,
        p_item_ids: [p.itemIds[1]],
        p_causa: "proveedor",
        p_motivo: "El proveedor ya no lo surte",
      }),
    );

  it("lo de existencia ya salió y el proveedor cancela la preventa: pasa a enviado con su guía (T12 → T14)", async () => {
    const p = await existenciaEnviada();

    await cancelarPorProveedor(p);

    expect(await pedidoDe(p.id)).toMatchObject({ estado: "enviado", guia_tracking: "GUIA123456" });
    expect((await cambiosDeEstado(p.id)).slice(-2)).toEqual(["preventa_anticipo>pagado", "pagado>enviado"]);
  });

  it("lo de existencia ya salió y la preventa vence: pasa a enviado y el aviso lo dice (existencia_enviada)", async () => {
    const p = await existenciaEnviada();

    expect(await llegaYVence(p, true)).toBe("vencido");

    expect(await pedidoDe(p.id)).toMatchObject({ estado: "enviado", guia_tracking: "GUIA123456" });
    expect((await cambiosDeEstado(p.id)).slice(-2)).toEqual(["preventa_anticipo>pagado", "pagado>enviado"]);
    expect(await avisoVencida(p.id)).toMatchObject({
      tipo: "preventa_vencida_envio",
      datos: { regla: "retener", existencia_enviada: true },
    });
  });

  // A.3 sin excepción: el envío original no se usó (por eso nació envio_no_prestado), así que la
  // transferencia a tiempo revierte la pena; el pedido vuelve a esperar la preventa (enviado → preventa_anticipo).
  // Igual si la dueña ya lo marcó «En reparto» o «Entregado» con la misma guía: el ciclo de envío empieza limpio.
  it.each([
    { desde: "enviado", panel: [] as string[] },
    { desde: "en_reparto", panel: ["en_reparto"] },
    { desde: "entregado", panel: ["en_reparto", "entregado"] },
  ])("lo de existencia ya salió, vence con pena y la transferencia fue a tiempo: se revierte de punta a punta (desde $desde)", async ({ desde, panel }) => {
    const p = await existenciaEnviada();
    // La transferencia es de hace 2 días: la compra fue antes (B7-ter T1, D-a).
    await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [p.id]);
    expect(await llegaYVence(p, true)).toBe("vencido");
    const pago = (await pagoSaldo(p.id))!.id as string;
    // El panel avanza el pedido con un update directo (acciones-envios; _pedidos_escritura_directa).
    for (const estado of panel) {
      const u = await jefa.sb.from("pedidos").update({ estado }).eq("id", p.id);
      expect(u.error, u.error?.message).toBeNull();
    }
    expect(await pedidoDe(p.id)).toMatchObject({ estado: desde, guia_tracking: "GUIA123456" });
    if (desde === "entregado") expect((await pedidoDe(p.id)).entregado_en).not.toBeNull();
    expect(await vivas(p.id, "envio_no_prestado")).toHaveLength(1);

    const r = await jefa.sb.rpc("adjuntar_comprobante_panel", {
      p_pago_id: pago,
      p_ruta: null,
      p_nota: "Lo vi en mi banco: transferencia a tiempo",
      p_sha256: null,
      p_fecha_transferencia: fechaCentro(-2),
    });

    expect(datos<Fila>(r).pena).toMatchObject({ revertida: true, resultado: "entregar" });
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "por_validar", guia_tracking: null, entregado_en: null });
    expect((await cambiosDeEstado(p.id)).slice(-2)).toEqual([`${desde}>preventa_anticipo`, "preventa_anticipo>por_validar"]);
    expect(await vivas(p.id, "envio_no_prestado"), "el envío original sí se presta").toHaveLength(0);
    expect((await renglonesDe(p))[1]).toMatchObject({ cancelado_en: null, saldo: 500, piezas_apartadas: 1 });

    datos(await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: pago, aprobar: true }));
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "pagado", guia_tracking: null, entregado_en: null });
    expect(await pagoSaldo(p.id)).toMatchObject({ estado: "aprobado" });
    expect(await vivas(p.id, "envio_no_prestado")).toHaveLength(0);
  });

  // B7-ter T1 (D-d; T&C 6.9): la preventa no vuelve (el envío original ya se usó), pero el saldo que la
  // clienta transfirió entra como tardío para registrarlo y devolverlo («Registrar el pago y compensar»;
  // preventa-revertir-pena.test.ts). Antes el pago seguía cerrado y ese dinero no tenía salida.
  it("lo de existencia ya salió y vence con pena, pero Logística ya puso otra guía: no se revierte; el saldo entra como tardío", async () => {
    const p = await existenciaEnviada();
    expect(await llegaYVence(p, true)).toBe("vencido");
    const pago = (await pagoSaldo(p.id))!.id as string;
    await sql("update public.pedidos set guia_tracking = 'OTRA-GUIA' where id = $1", [p.id]);

    const [{ r }] = await sql<{ r: Fila | null }>("select public._revertir_pena_preventa($1, $2::date) as r", [
      pago,
      fechaCentro(-2),
    ]);

    expect(r).toEqual({ ok: true, revertida: false, resultado: "tardio" });
    expect(await pagoSaldo(p.id)).toMatchObject({ estado: "pendiente", cerrado_en: null, cerrado_motivo: null });
    expect((await renglonesDe(p))[1].cancelado_en, "la preventa no vuelve").not.toBeNull();
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "enviado", guia_tracking: "OTRA-GUIA" });
  });

  it("lo de existencia no ha salido: la preventa se cae y el pedido sigue en pagado (cancelación y vencimiento)", async () => {
    const cancelado = await mixto(false);
    await cancelarPorProveedor(cancelado);
    expect(await pedidoDe(cancelado.id)).toMatchObject({ estado: "pagado", guia_tracking: null });

    const vencido = await mixto(false);
    expect(await llegaYVence(vencido, true)).toBe("vencido");
    expect(await pedidoDe(vencido.id)).toMatchObject({ estado: "pagado", guia_tracking: null });
    expect(await avisoVencida(vencido.id)).toMatchObject({
      tipo: "preventa_vencida_envio",
      datos: { existencia_enviada: false },
    });
  });

  it("lo de existencia ya salió y la clienta revoca la preventa (núcleo de 3e): se compensa el envío original, no el extra", async () => {
    const p = await existenciaEnviada();

    const [{ r }] = await sql<{ r: Fila }>(
      "select public._cancelar_renglones_preventa($1, $2::uuid[], 'revocacion', 'La clienta canceló su preventa') as r",
      [p.id, [p.itemIds[1]]],
    );

    expect(r).toMatchObject({ ok: true, total: false });
    expect(await vivas(p.id, "revocacion")).toMatchObject([{ monto_de_pago: 500 }]);
    // Una sola: la del envío original (pago_id null); el envío extra sí se prestó (A.1.1).
    const envio = await vivas(p.id, "envio_no_prestado");
    expect(envio).toMatchObject([{ pago_id: null, monto_de_pago: 200, opciones: ["reembolso", "credito"] }]);
    expect(envio[0].bono_pct ?? 0).toBe(0);
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "enviado", guia_tracking: "GUIA123456" });
  });

  // Términos 6.14: aunque el envío extra no le costara (lo absorbe la tienda), el envío
  // original que pagó no se prestó y se compensa completo.
  it("envío extra en $0 y la preventa cae: igual se compensa el envío original", async () => {
    const p = await mixto();

    const r = await revertido(async (c) => {
      await c.query(
        `update public.configuracion set valor = jsonb_set(valor, '{envio_extra_lo_paga_clienta}', 'false'::jsonb)
          where clave = 'plazos'`,
      );
      const cargo = (await c.query<{ r: Fila }>("select public._crear_cargo_envio_extra($1) as r", [p.id])).rows[0].r;
      await comoSesion(c, auxiliar.userId);
      await c.query("select public.enviar_lo_de_existencia($1, 'estafeta', 'GUIA123456')", [p.id]);
      await c.query(
        "select public._cancelar_renglones_preventa($1, $2::uuid[], 'proveedor', 'El proveedor ya no lo surte')",
        [p.id, [p.itemIds[1]]],
      );
      const envio = (
        await c.query<Fila>(
          `select pago_id, monto_de_pago::float8 as monto_de_pago from public.compensaciones
            where pedido_id = $1 and causa = 'envio_no_prestado'`,
          [p.id],
        )
      ).rows;
      return { cargo, envio };
    });

    expect(r.cargo).toMatchObject({ ok: true, monto: 0, aprobado: true });
    expect(r.envio).toEqual([{ pago_id: null, monto_de_pago: 200 }]);
  });

  it("sin acceso al pedido responde SIN_ACCESO", async () => {
    const p = await mixto();
    expect(codigoDe(await pedirEnvio(p, "skp_token_que_no_existe"))).toBe("SIN_ACCESO");
  });
});
