/**
 * 3e · Panel de compensaciones (§3.6, A.5): elección por WhatsApp con
 * constancia, transferencia con espera de 24 h, efectivo, reabrir y cancelar.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { cancelarComo, crearPedidoMercadoPago, idsDe } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";
import {
  codigoCancelacion,
  codigoDe,
  compensacionesDe,
  darSaldo,
  datos,
  i7Rotos,
  pagar,
  pedir,
  sql,
  tiposDeAviso,
  type Comp,
  type PedidoPrueba,
} from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();
const CLABE = "012180001234567899";
const OTRA_CLABE = "012180009876543215";

describe.skipIf(!HAY_DB)("Compensaciones desde el panel (0036 §E10)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  async function revocacion(o: { clienta?: UsuarioPrueba; metodo?: "contra_entrega" } = {}): Promise<{ p: PedidoPrueba; c: Comp }> {
    const p = await pedir([{ precio: 400 }], { clienta: o.clienta, metodo: o.metodo });
    if (o.metodo === "contra_entrega") {
      datos(await jefa.sb.rpc("registrar_pago_contra_entrega", { p_pedido_id: p.id }));
    } else {
      await pagar(jefa, p.pagoId);
    }
    const { codigo } = await codigoCancelacion(p);
    datos(await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_codigo: codigo, p_item_ids: null,
    }));
    const [c] = await compensacionesDe(p.id);
    return { p, c };
  }

  const registrar = (
    quien: UsuarioPrueba,
    id: string,
    opcion: string,
    o: { tel?: boolean; nota?: string; clabe?: string | null } = {},
  ) =>
    quien.sb.rpc("registrar_eleccion_compensacion", {
      p_id: id,
      p_opcion: opcion,
      p_clabe: o.clabe ?? (opcion === "reembolso" ? CLABE : null),
      p_titular: opcion === "reembolso" ? "Ana Pérez López" : null,
      p_banco: opcion === "reembolso" ? "BBVA" : null,
      p_telefono_coincide: o.tel ?? true,
      p_nota: o.nota ?? "Por WhatsApp desde el teléfono del pedido: «quiero mi reembolso»",
    });

  const transferida = (
    id: string,
    o: { ref?: string | null; ruta?: string | null; medio?: string; entregado?: string | null; punto?: string | null; nota?: string | null } = {},
  ) =>
    jefa.sb.rpc("marcar_compensacion_transferida", {
      p_id: id,
      p_referencia: o.ref === undefined ? "SPEI-778899" : o.ref,
      p_ruta: o.ruta ?? null,
      p_medio: o.medio ?? "transferencia",
      p_entregado_en: o.entregado ?? null,
      p_punto_entrega: o.punto ?? null,
      p_nota: o.nota ?? null,
    });

  it("elección por WhatsApp: constancia, 24 h de espera y después «Marcar transferido»", async () => {
    const { p, c } = await revocacion();

    const r = datos<{ estado: string }>(await registrar(jefa, c.id, "reembolso"));

    expect(r.estado).toBe("por_transferir");
    const [d] = await compensacionesDe(p.id);
    expect(d.elegido_por).toBe("tienda_whatsapp");
    expect(d.constancia).toMatchObject({ medio: "whatsapp", telefono_coincide: true });
    const espera = new Date(d.disponible_desde!).getTime() - new Date(d.elegido_en!).getTime();
    expect(Math.round(espera / 3600_000)).toBe(24);

    expect(codigoDe(await transferida(c.id))).toBe("DISPONIBLE_DESDE_FUTURO");
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [c.id]);
    expect(codigoDe(await transferida(c.id, { ref: "12" }))).toBe("CONSTANCIA_REQUERIDA");
    expect(codigoDe(await transferida(c.id, { ruta: `${c.id}/00000000-0000-0000-0000-000000000000.pdf` }))).toBe(
      "RUTA_INVALIDA",
    );
    datos(await transferida(c.id));
    const [t] = await compensacionesDe(p.id);
    expect(t).toMatchObject({ estado: "transferido", referencia: "SPEI-778899" });
    expect(t.transferido_en).not.toBeNull();
    expect(datos<{ ya_transferida: boolean }>(await transferida(c.id)).ya_transferida).toBe(true);
    expect(await tiposDeAviso(p.id)).toContain("reembolso_transferido");
    expect(await i7Rotos()).toEqual([]);
  });

  it("sin teléfono que coincida o sin nota no se registra; la auxiliar no puede", async () => {
    const { c } = await revocacion();
    expect(codigoDe(await registrar(jefa, c.id, "reembolso", { tel: false }))).toBe("TELEFONO_NO_COINCIDE");
    expect(codigoDe(await registrar(jefa, c.id, "reembolso", { nota: "ok" }))).toBe("CONSTANCIA_REQUERIDA");
    expect(codigoDe(await registrar(auxiliar, c.id, "reembolso"))).toBe("ROL_INSUFICIENTE");
    expect(codigoDe(await registrar(await crearUsuario(), c.id, "reembolso"))).toBe("ROL_INSUFICIENTE");
    expect((await compensacionesDe((await sql<{ pedido_id: string }>("select pedido_id from public.compensaciones where id = $1", [c.id]))[0].pedido_id))[0])
      .toMatchObject({ estado: "esperando_eleccion", constancia: null });
  });

  it("D12: un pago con Mercado Pago se registra sin CLABE y se marca con el folio; el efectivo no se intercambia", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const mp = await idsDe(await crearPedidoMercadoPago(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }])));
    await cancelarComo(mp.id, "clienta");
    datos(await DB.rpc("confirmar_pago_externo", { p_numero: mp.numero, p_referencia: `mp-d12p-${mp.id}` }));
    const [c] = await compensacionesDe(mp.id);

    datos(await jefa.sb.rpc("registrar_eleccion_compensacion", {
      p_id: c.id, p_opcion: "reembolso", p_clabe: null, p_titular: null, p_banco: null,
      p_telefono_coincide: true, p_nota: "Por WhatsApp desde el teléfono del pedido: «quiero mi reembolso»",
    }));
    expect((await compensacionesDe(mp.id))[0]).toMatchObject({ estado: "por_transferir", medio_devolucion: "mercadopago" });
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [c.id]);

    expect(codigoDe(await transferida(c.id, {
      medio: "efectivo", entregado: new Date().toISOString(), punto: "Zócalo de Acapulco", nota: "En persona",
    }))).toBe("OPCION_NO_DISPONIBLE");
    datos(await transferida(c.id, { medio: "mercadopago", ref: `mp-d12p-${mp.id}` }));
    expect((await compensacionesDe(mp.id))[0]).toMatchObject({
      estado: "transferido", medio_devolucion: "mercadopago", referencia: `mp-d12p-${mp.id}`,
    });
  });

  it("rebotó: «Reabrir» borra la CLABE y la clienta puede cambiar a saldo a favor", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 400 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    datos(await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: null,
    }));
    const [c] = await compensacionesDe(p.id);
    datos(await registrar(jefa, c.id, "reembolso"));
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [c.id]);
    datos(await transferida(c.id));

    expect(codigoDe(await jefa.sb.rpc("reabrir_compensacion", { p_id: c.id, p_motivo: "x" }))).toBe("MOTIVO_INVALIDO");
    datos(await jefa.sb.rpc("reabrir_compensacion", { p_id: c.id, p_motivo: "El banco la rechazó: cuenta cancelada" }));

    const [d] = await compensacionesDe(p.id);
    expect(d).toMatchObject({ estado: "esperando_eleccion", opcion_elegida: null, monto_transferir: null, constancia: null });
    expect(await sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [c.id])).toHaveLength(0);
    expect(await tiposDeAviso(p.id)).toContain("reembolso_devuelto");
    expect(datos<{ ya_reabierta: boolean }>(
      await jefa.sb.rpc("reabrir_compensacion", { p_id: c.id, p_motivo: "El banco la rechazó: cuenta cancelada" }),
    ).ya_reabierta).toBe(true);

    const r = datos<{ estado: string }>(await DB.rpc("elegir_compensacion", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_compensacion_id: c.id, p_opcion: "credito",
      p_codigo: null, p_clabe: null, p_titular: null, p_banco: null,
    }));
    expect(r.estado).toBe("credito_emitido");
    expect(await i7Rotos()).toEqual([]);
  });

  // B5 T13 (1): la clave del aviso a la tienda distingue cada elección. Con la clave fija
  // 'tienda_reemb:<id>', la segunda elección (otra CLABE tras el rebote) no le llegaba a la tienda.
  it("rebotó y vuelve a elegir reembolso con otra CLABE: la tienda recibe otro «Reembolso por transferir»", async () => {
    const p = await pedir([{ precio: 400 }]);
    await pagar(jefa, p.pagoId);
    const { codigo } = await codigoCancelacion(p);
    datos(await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_codigo: codigo, p_item_ids: null,
    }));
    const [c] = await compensacionesDe(p.id);
    const avisosTienda = () =>
      sql<{ clave_idem: string; datos: { compensacion_id: string } }>(
        `select clave_idem, datos from public.avisos
          where pedido_id = $1 and tipo = 'tienda_reembolso_por_transferir' order by id`,
        [p.id],
      );

    datos(await registrar(jefa, c.id, "reembolso"));
    expect(await avisosTienda()).toHaveLength(1);
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [c.id]);
    datos(await transferida(c.id));
    datos(await jefa.sb.rpc("reabrir_compensacion", { p_id: c.id, p_motivo: "El banco la rechazó: cuenta cancelada" }));

    datos(await registrar(jefa, c.id, "reembolso", { clabe: OTRA_CLABE }));
    const [d] = await compensacionesDe(p.id);
    expect(d).toMatchObject({ estado: "por_transferir", opcion_elegida: "reembolso" });
    const [cuenta] = await sql<{ clabe: string }>(
      "select clabe from public.compensacion_cuentas where compensacion_id = $1",
      [c.id],
    );
    expect(cuenta.clabe).toBe(OTRA_CLABE);
    const tienda = await avisosTienda();
    expect(tienda, "un aviso a la tienda por cada elección").toHaveLength(2);
    expect(new Set(tienda.map((a) => a.clave_idem)).size).toBe(2);
    expect(tienda.map((a) => a.datos.compensacion_id)).toEqual([c.id, c.id]);
    expect(await i7Rotos()).toEqual([]);
  });

  it("contra entrega en efectivo: se entrega en un punto con fecha y nota, sin CLABE", async () => {
    const { p, c } = await revocacion({ metodo: "contra_entrega" });
    expect(c.opciones).toEqual(["efectivo", "reembolso", "credito"]);
    datos(await registrar(jefa, c.id, "efectivo", { nota: "Prefiere efectivo; la vemos en el Zócalo" }));
    const hace = new Date(Date.now() - 3600_000).toISOString();

    // B7-ter T1 (D-a): «se entregó el…» no puede ser anterior a la compra (el pedido se hizo hace un momento).
    expect(
      codigoDe(await transferida(c.id, { medio: "efectivo", entregado: hace, punto: "Zócalo de Acapulco", nota: "Entregado en mano" })),
    ).toBe("FECHA_ANTERIOR_AL_PEDIDO");
    await sql("update public.pedidos set creado_en = creado_en - interval '2 hours' where id = $1", [p.id]);

    expect(codigoDe(await transferida(c.id, { medio: "transferencia" }))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await transferida(c.id, { medio: "efectivo", punto: "Zócalo de Acapulco", nota: "Entregado en mano" }))).toBe(
      "AVISO_FUTURO",
    );
    expect(codigoDe(await transferida(c.id, { medio: "efectivo", entregado: hace, punto: "Mi casa", nota: "Entregado en mano" }))).toBe(
      "PUNTO_INVALIDO",
    );
    datos(await transferida(c.id, { medio: "efectivo", ref: null, entregado: hace, punto: "Zócalo de Acapulco", nota: "Entregado en mano" }));

    const [d] = await compensacionesDe(p.id);
    expect(d).toMatchObject({ estado: "transferido", medio_devolucion: "efectivo", punto_entrega: "Zócalo de Acapulco" });
    expect(new Date(d.entregado_efectivo_en!).toISOString()).toBe(hace);
    expect(await sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [c.id])).toHaveLength(0);
  });

  it("D12: con Mercado Pago llegue o no una CLABE, no se pide titular ni se guarda; sin Mercado Pago el titular sigue exigiéndose", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const mp = await idsDe(await crearPedidoMercadoPago(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }])));
    await cancelarComo(mp.id, "clienta");
    datos(await DB.rpc("confirmar_pago_externo", { p_numero: mp.numero, p_referencia: `mp-d12t-${mp.id}` }));
    const [c] = await compensacionesDe(mp.id);

    datos(await jefa.sb.rpc("registrar_eleccion_compensacion", {
      p_id: c.id, p_opcion: "reembolso", p_clabe: CLABE, p_titular: null, p_banco: null,
      p_telefono_coincide: true, p_nota: "Por WhatsApp desde el teléfono del pedido: «quiero mi reembolso»",
    }));
    expect((await compensacionesDe(mp.id))[0]).toMatchObject({ estado: "por_transferir", medio_devolucion: "mercadopago" });
    expect(await sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [c.id])).toHaveLength(0);

    const { c: t } = await revocacion();
    expect(codigoDe(await jefa.sb.rpc("registrar_eleccion_compensacion", {
      p_id: t.id, p_opcion: "reembolso", p_clabe: CLABE, p_titular: null, p_banco: null,
      p_telefono_coincide: true, p_nota: "Por WhatsApp desde el teléfono del pedido: «quiero mi reembolso»",
    }))).toBe("CLABE_INVALIDA");
  });

  it("por WhatsApp también se elige el saldo a favor, con constancia y sin espera", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 400 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    datos(await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: null,
    }));
    const [c] = await compensacionesDe(p.id);

    expect(datos<{ estado: string }>(await registrar(jefa, c.id, "credito")).estado).toBe("credito_emitido");
    const [d] = await compensacionesDe(p.id);
    expect(d).toMatchObject({ elegido_por: "tienda_whatsapp", disponible_desde: null });
    expect(d.constancia).toMatchObject({ medio: "whatsapp", telefono_coincide: true });
    expect(await i7Rotos()).toEqual([]);
  });

  it("si el núcleo no aplica la elección ({ok:false}), no queda constancia de una elección que no ocurrió", async () => {
    // Preventa con $500 de más en el anticipo y un pago de saldo ya creado (≤ el excedente):
    // «abonarlo al saldo» no es posible (OPCION_NO_DISPONIBLE desde _aplicar_eleccion).
    const p = await pedir([{ precio: 1000, preventa: true }]);
    const { data: pago } = await DB.from("pagos").select("monto").eq("id", p.pagoId).single();
    await pagar(jefa, p.pagoId, Number(pago!.monto) + 500);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const exc = (await compensacionesDe(p.id)).find((x) => x.causa === "excedente")!;
    expect(exc.opciones).toContain("abonar_saldo");

    expect(codigoDe(await registrar(jefa, exc.id, "abonar_saldo"))).toBe("OPCION_NO_DISPONIBLE");
    expect((await compensacionesDe(p.id)).find((x) => x.id === exc.id)).toMatchObject({
      estado: "esperando_eleccion", constancia: null, elegido_por: null,
    });
  });

  it("el comprobante de la transferencia: solo un archivo subido para esa compensación", async () => {
    const { p, c } = await revocacion();
    datos(await registrar(jefa, c.id, "reembolso"));
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [c.id]);
    const ruta = `${c.id}/${randomUUID()}.pdf`;
    const ajena = `${randomUUID()}/${randomUUID()}.pdf`;
    const subir = (r: string) =>
      DB.storage.from("reembolsos").upload(r, new Blob(["%PDF-1.4 prueba 3e"], { type: "application/pdf" }), { contentType: "application/pdf" });
    expect((await subir(ruta)).error).toBeNull();
    expect((await subir(ajena)).error).toBeNull();
    try {
      expect(codigoDe(await transferida(c.id, { ruta: ajena }))).toBe("RUTA_INVALIDA");
      expect((await compensacionesDe(p.id))[0].estado).toBe("por_transferir");
      datos(await transferida(c.id, { ruta }));
      const [f] = await sql<{ ruta_comprobante_transferencia: string }>(
        "select ruta_comprobante_transferencia from public.compensaciones where id = $1", [c.id]);
      expect(f.ruta_comprobante_transferencia).toBe(ruta);
    } finally {
      await DB.storage.from("reembolsos").remove([ruta, ajena]);
    }
  });

  it("cancelar tras devolver la parte pagada con saldo: ese saldo sigue siendo de la clienta, sin doble devolución", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 100);
    const p = await pedir([{ precio: 500 }], { clienta: u, usarSaldo: true });
    await pagar(jefa, p.pagoId);
    // Una compensación con parte pagada con saldo (las que crea 3b/3d al cancelar ya reponen el saldo aparte).
    const [{ id }] = await sql<{ id: string }>(
      "select public._crear_compensacion($1, 'cancelacion_con_pago', array['reembolso','credito'], 200, 100) as id",
      [p.id],
    );
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ id, monto_de_pago: 200, monto_de_saldo: 100 });
    datos(await registrar(jefa, c.id, "reembolso"));
    expect((await compensacionesDe(p.id))[0].saldo_id).not.toBeNull();

    datos(await jefa.sb.rpc("cancelar_compensacion", { p_id: c.id, p_nota: "La clienta ya no quiere nada (prueba)" }));

    expect((await compensacionesDe(p.id))[0]).toMatchObject({ estado: "cancelada", saldo_id: null });
    expect(await sql<{ monto: number }>(
      "select monto::float8 as monto from public.saldos_a_favor where pedido_origen_id = $1 and cliente_id = $2",
      [p.id, u.clienteId],
    )).toEqual([{ monto: 100 }]);
    expect(await i7Rotos()).toEqual([]);
  });

  it("cancelar una compensación abierta; transferida ya no se cancela", async () => {
    const { p, c } = await revocacion();
    expect(codigoDe(await jefa.sb.rpc("cancelar_compensacion", { p_id: c.id, p_nota: "x" }))).toBe("CONSTANCIA_REQUERIDA");
    datos(await jefa.sb.rpc("cancelar_compensacion", { p_id: c.id, p_nota: "Duplicada por error (prueba)" }));
    expect((await compensacionesDe(p.id))[0].estado).toBe("cancelada");
    expect(datos<{ ya_cancelada: boolean }>(
      await jefa.sb.rpc("cancelar_compensacion", { p_id: c.id, p_nota: "Duplicada por error (prueba)" }),
    ).ya_cancelada).toBe(true);

    const otra = await revocacion();
    datos(await registrar(jefa, otra.c.id, "reembolso"));
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [otra.c.id]);
    datos(await transferida(otra.c.id));
    expect(codigoDe(await jefa.sb.rpc("cancelar_compensacion", { p_id: otra.c.id, p_nota: "Ya no aplica, prueba" }))).toBe(
      "OPCION_NO_DISPONIBLE",
    );
  });

  it("la clienta y la dueña eligen a la vez: un solo resultado coherente y sin doble devolución", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 400 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    datos(await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: null,
    }));
    const [c] = await compensacionesDe(p.id);

    const [cl, du] = await Promise.all([
      DB.rpc("elegir_compensacion", {
        p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_compensacion_id: c.id, p_opcion: "credito",
        p_codigo: null, p_clabe: null, p_titular: null, p_banco: null,
      }),
      registrar(jefa, c.id, "reembolso"),
    ]);

    // Si la dueña llega primero, la clienta todavía puede cambiar a saldo a favor (§1.5:
    // por_transferir → credito_emitido); si llega primero la clienta, la dueña recibe OPCION_NO_DISPONIBLE.
    expect(codigoDe(cl) === undefined || codigoDe(du) === undefined).toBe(true);
    const [d] = await compensacionesDe(p.id);
    const saldos = await sql<{ n: number }>(
      "select count(*)::int as n from public.saldos_a_favor where pedido_origen_id = $1 and cliente_id = $2",
      [p.id, u.clienteId],
    );
    const cuentas = await sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [c.id]);
    if (d.estado === "credito_emitido") {
      expect(saldos[0].n).toBe(1);
      expect(cuentas).toHaveLength(0);
    } else {
      expect(d.estado).toBe("por_transferir");
      expect(saldos[0].n).toBe(0);
      expect(cuentas).toHaveLength(1);
    }
    expect(await i7Rotos()).toEqual([]);
  });
});
