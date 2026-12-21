/**
 * 3e · §9.6: la clienta elige reembolso (código atado a la CLABE), saldo a
 * favor, efectivo, esperar o abonar al saldo.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import type { Render } from "@/lib/avisos/plantillas/componer";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { cancelarComo, crearPedidoMercadoPago, idsDe } from "../helpers/pedido-y-pago";
import { comoPostgres, comoServicio, comoUsuario, enTransaccion } from "../helpers/pedido-confiable";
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
const CLABE_A = "012180001234567899";
const CLABE_B = "012180009876543215";
const CLABE_INVALIDA = "012180001234567890";

describe.skipIf(!HAY_DB)("elegir_compensacion (0036 §E8)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Pedido pagado y cancelado por la clienta: deja una compensación revocacion. */
  async function revocacion(clienta?: UsuarioPrueba): Promise<{ p: PedidoPrueba; c: Comp }> {
    const p = await pedir([{ precio: 400 }], { clienta });
    await pagar(jefa, p.pagoId);
    if (clienta) {
      datos(
        await DB.rpc("cancelar_por_clienta", {
          p_numero: p.numero, p_token: null, p_auth_uid: clienta.userId, p_codigo: null, p_item_ids: null,
        }),
      );
    } else {
      const { codigo } = await codigoCancelacion(p);
      datos(
        await DB.rpc("cancelar_por_clienta", {
          p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_codigo: codigo, p_item_ids: null,
        }),
      );
    }
    const [c] = await compensacionesDe(p.id);
    return { p, c };
  }

  function pedirCodigo(p: PedidoPrueba, compId: string, opcion: string, clabe: string | null, sesion?: UsuarioPrueba) {
    return DB.rpc("solicitar_codigo_confirmacion", {
      p_numero: p.numero,
      p_token: sesion ? null : p.token,
      p_auth_uid: sesion?.userId ?? null,
      p_compensacion_id: compId,
      p_opcion: opcion,
      p_clabe: clabe,
    });
  }

  function elegir(
    p: PedidoPrueba,
    compId: string,
    opcion: string,
    o: { codigo?: string | null; clabe?: string | null; titular?: string | null; sesion?: UsuarioPrueba } = {},
  ) {
    return DB.rpc("elegir_compensacion", {
      p_numero: p.numero,
      p_token: o.sesion ? null : p.token,
      p_auth_uid: o.sesion?.userId ?? null,
      p_compensacion_id: compId,
      p_opcion: opcion,
      p_codigo: o.codigo ?? null,
      p_clabe: o.clabe ?? null,
      p_titular: o.titular !== undefined ? o.titular : o.clabe ? "Ana Pérez López" : null,
      p_banco: o.clabe ? "BBVA" : null,
    });
  }

  it("reembolso por enlace: el código dice monto y CLABE y la compensación queda por transferir", async () => {
    const { p, c } = await revocacion();
    const k = datos<{ enviar: boolean; codigo: string; monto: number; clabe_ultimos4: string }>(
      await pedirCodigo(p, c.id, "reembolso", CLABE_A),
    );
    expect(k).toMatchObject({ enviar: true, monto: c.monto_de_pago, clabe_ultimos4: "7899" });

    const r = datos<{ ok: boolean; estado: string }>(await elegir(p, c.id, "reembolso", { codigo: k.codigo, clabe: CLABE_A }));

    expect(r).toMatchObject({ ok: true, estado: "por_transferir" });
    const [d] = await compensacionesDe(p.id);
    expect(d).toMatchObject({
      opcion_elegida: "reembolso",
      medio_devolucion: "transferencia",
      monto_transferir: c.monto_de_pago,
      elegido_por: "clienta_enlace",
    });
    const [plazo] = await sql<{ ok: boolean }>(
      `select transferir_antes_de = public._mas_dias_habiles(greatest(elegido_en, disponible_desde), 5, true) as ok
         from public.compensaciones where id = $1`,
      [c.id],
    );
    expect(plazo.ok).toBe(true);
    const [cta] = await sql<{ clabe: string; clabe_ultimos4: string; titular: string }>(
      "select clabe, clabe_ultimos4, titular from public.compensacion_cuentas where compensacion_id = $1",
      [c.id],
    );
    expect(cta).toEqual({ clabe: CLABE_A, clabe_ultimos4: "7899", titular: "Ana Pérez López" });
    expect(await tiposDeAviso(p.id)).toEqual(
      expect.arrayContaining(["reembolso_registrado", "tienda_reembolso_por_transferir"]),
    );
    expect(await i7Rotos()).toEqual([]);
  });

  it("el código está atado a la CLABE: con otra CLABE → CODIGO_INVALIDO", async () => {
    const { p, c } = await revocacion();
    const k = datos<{ codigo: string }>(await pedirCodigo(p, c.id, "reembolso", CLABE_A));
    expect(codigoDe(await elegir(p, c.id, "reembolso", { codigo: k.codigo, clabe: CLABE_B }))).toBe("CODIGO_INVALIDO");
    expect((await compensacionesDe(p.id))[0].estado).toBe("esperando_eleccion");
  });

  it("5 códigos malos seguidos responden CODIGO_INVALIDO (sin excepción) y el correcto ya no sirve (n.º 4)", async () => {
    const { p, c } = await revocacion();
    const k = datos<{ codigo: string; codigo_id: string }>(await pedirCodigo(p, c.id, "reembolso", CLABE_A));
    const malo = k.codigo === "999999" ? "888888" : "999999";
    // {ok:false} y no raise: con una excepción se deshace el intento y nunca llegaría a 5.
    for (let i = 0; i < 5; i++) {
      expect(codigoDe(await elegir(p, c.id, "reembolso", { codigo: malo, clabe: CLABE_A })), `intento ${i + 1}`).toBe(
        "CODIGO_INVALIDO",
      );
    }
    expect(codigoDe(await elegir(p, c.id, "reembolso", { codigo: k.codigo, clabe: CLABE_A })), "invalidado tras 5 fallos").toBe(
      "CODIGO_INVALIDO",
    );
    const [f] = await sql<{ intentos: number; invalidado: boolean }>(
      "select intentos, invalidado_en is not null as invalidado from public.codigos_acceso where id = $1",
      [k.codigo_id],
    );
    expect(f).toEqual({ intentos: 5, invalidado: true });
    expect((await compensacionesDe(p.id))[0].estado).toBe("esperando_eleccion");
  });

  it("CLABE inválida → CLABE_INVALIDA, sin mandar código", async () => {
    const { p, c } = await revocacion();
    expect(codigoDe(await pedirCodigo(p, c.id, "reembolso", CLABE_INVALIDA))).toBe("CLABE_INVALIDA");
    expect(codigoDe(await elegir(p, c.id, "reembolso", { codigo: "123456", clabe: CLABE_INVALIDA }))).toBe("CLABE_INVALIDA");
  });

  /** Pago tardío de Mercado Pago tras «Cancelar mi compra» (D11, 3b): todo lo cobrado entró por MP. */
  async function conMercadoPago(): Promise<{ p: PedidoPrueba; c: Comp }> {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const mp = await idsDe(await crearPedidoMercadoPago(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }])));
    await cancelarComo(mp.id, "clienta");
    datos(await DB.rpc("confirmar_pago_externo", { p_numero: mp.numero, p_referencia: `mp-d12-${mp.id}` }));
    const p = { id: mp.id, numero: mp.numero, token: String(mp.respuesta.token) } as PedidoPrueba;
    const [c] = await compensacionesDe(mp.id);
    return { p, c };
  }

  it("D12: lo cobrado por Mercado Pago se devuelve por Mercado Pago, sin CLABE", async () => {
    const { p, c } = await conMercadoPago();

    const k = datos<{ codigo: string; clabe_ultimos4: string | null }>(await pedirCodigo(p, c.id, "reembolso", null));
    expect(k.clabe_ultimos4).toBeNull();
    datos(await elegir(p, c.id, "reembolso", { codigo: k.codigo }));
    const [d] = await compensacionesDe(p.id);
    expect(d).toMatchObject({ estado: "por_transferir", opcion_elegida: "reembolso", medio_devolucion: "mercadopago" });
    expect(await sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [c.id])).toHaveLength(0);
    expect(datos(await elegir(p, c.id, "reembolso", { codigo: k.codigo })), "idempotente").toMatchObject({ ya_elegida: true });

    // En un pedido pagado por transferencia, sin CLABE sigue siendo CLABE_INVALIDA.
    const { p: t, c: ct } = await revocacion();
    expect(codigoDe(await pedirCodigo(t, ct.id, "reembolso", null))).toBe("CLABE_INVALIDA");
  });

  // Mapa §3.2 y §10 (H3 del preflight): con reembolso_por = 'mercadopago' la CLABE ni se pide ni se
  // guarda, llegue o no, sea válida o basura; el código atado a la elección sirve con o sin ella.
  it.each([
    ["la misma CLABE al pedir y al elegir", CLABE_A, CLABE_A],
    ["CLABE al pedir y ninguna al elegir", CLABE_A, null],
    ["ninguna al pedir y CLABE al elegir", null, CLABE_A],
    ["otra CLABE al elegir", CLABE_A, CLABE_B],
    ["una CLABE basura al pedir y al elegir", CLABE_INVALIDA, CLABE_INVALIDA],
  ])("D12 con CLABE (%s): sigue por Mercado Pago y no se guarda", async (_caso, alPedir, alElegir) => {
    const { p, c } = await conMercadoPago();

    const k = datos<{ enviar: boolean; codigo: string; clabe_ultimos4: string | null }>(
      await pedirCodigo(p, c.id, "reembolso", alPedir),
    );
    expect(k).toMatchObject({ enviar: true, clabe_ultimos4: null });
    // Sin titular: en Mercado Pago no hace falta.
    const r = datos<{ ok: boolean; estado: string }>(
      await elegir(p, c.id, "reembolso", { codigo: k.codigo, clabe: alElegir, titular: null }),
    );

    expect(r).toMatchObject({ ok: true, estado: "por_transferir" });
    const [d] = await compensacionesDe(p.id);
    expect(d).toMatchObject({ medio_devolucion: "mercadopago", monto_transferir: c.monto_de_pago });
    expect(await sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [c.id])).toHaveLength(0);
    expect(
      datos(await elegir(p, c.id, "reembolso", { codigo: k.codigo, clabe: CLABE_B, titular: null })),
      "idempotente con cualquier CLABE",
    ).toMatchObject({ ya_elegida: true });
    expect(await i7Rotos()).toEqual([]);
  });

  it("con sesión, el reembolso también exige el código", async () => {
    const u = await crearUsuario();
    const { p, c } = await revocacion(u);
    expect(codigoDe(await elegir(p, c.id, "reembolso", { clabe: CLABE_A, sesion: u }))).toBe("CODIGO_INVALIDO");
  });

  it("saldo a favor con sesión y sin código: se emite al momento", async () => {
    const u = await crearUsuario();
    const { p, c } = await revocacion(u);

    const r = datos<{ estado: string }>(await elegir(p, c.id, "credito", { sesion: u }));

    expect(r.estado).toBe("credito_emitido");
    const [d] = await compensacionesDe(p.id);
    expect(d.monto_credito).toBe(c.monto_de_pago);
    const [s] = await sql<{ cliente_id: string; monto: string }>(
      "select cliente_id, monto from public.saldos_a_favor where id = $1",
      [d.saldo_id],
    );
    expect(s).toEqual({ cliente_id: u.clienteId, monto: c.monto_de_pago.toFixed(2) });
    expect(await tiposDeAviso(p.id)).toContain("credito_emitido");
  });

  it("invitada que elige saldo a favor por enlace: queda pendiente de cuenta", async () => {
    const { p, c } = await revocacion();
    const k = datos<{ codigo: string }>(await pedirCodigo(p, c.id, "credito", null));
    const r = datos<{ estado: string }>(await elegir(p, c.id, "credito", { codigo: k.codigo }));
    expect(r.estado).toBe("credito_pendiente_cuenta");
    expect((await compensacionesDe(p.id))[0].saldo_id).toBeNull();
  });

  // B7-bis T1 (2): la invitada que elige saldo a favor por WhatsApp (la dueña lo registra) queda en
  // credito_pendiente_cuenta. Antes no le salía ningún correo: credito_emitido solo salía con la
  // cuenta. Ahora sale, y le dice cómo reclamarlo en «Mi pedido».
  it("invitada que elige saldo a favor por WhatsApp: queda pendiente de cuenta y le sale el correo de cómo reclamarlo", async () => {
    const { p, c } = await revocacion();
    const porWhatsApp = () =>
      jefa.sb.rpc("registrar_eleccion_compensacion", {
        p_id: c.id,
        p_opcion: "credito",
        p_clabe: null,
        p_titular: null,
        p_banco: null,
        p_telefono_coincide: true,
        p_nota: "Prefiere saldo a favor, lo dijo por WhatsApp",
      });
    const r = datos<{ ok: boolean; estado: string }>(await porWhatsApp());
    expect(r).toMatchObject({ ok: true, estado: "credito_pendiente_cuenta" });

    const avisos = await sql<{ premisa: boolean; render: Render }>(
      `select public._premisa_aviso(a) as premisa, public._render_aviso(a) as render
         from public.avisos a where a.pedido_id = $1 and a.tipo = 'credito_emitido'`,
      [p.id],
    );
    expect(avisos).toHaveLength(1);
    expect(avisos[0].premisa).toBe(true);
    const texto = PLANTILLAS.credito_emitido(avisos[0].render, "https://saskesitashop.com.mx").parrafos.join(" ");
    expect(texto).toContain(`Te dimos ${"$"}${c.monto_de_pago.toFixed(2)} de saldo a favor.`);
    expect(texto).toContain(
      "Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido».",
    );
    // Repetir el registro no encola otro.
    datos(await porWhatsApp());
    expect((await tiposDeAviso(p.id)).filter((t) => t === "credito_emitido")).toHaveLength(1);
  });

  it("doble clic y clics simultáneos: una sola elección", async () => {
    const u = await crearUsuario();
    const { p, c } = await revocacion(u);
    const rs = await Promise.all([
      elegir(p, c.id, "credito", { sesion: u }),
      elegir(p, c.id, "credito", { sesion: u }),
    ]);
    const ya = rs.map((r) => datos<{ ya_elegida?: boolean }>(r).ya_elegida === true);
    expect(ya.sort()).toEqual([false, true]);
    const saldos = await sql<{ n: number }>(
      "select count(*)::int as n from public.saldos_a_favor where cliente_id = $1 and pedido_origen_id = $2",
      [u.clienteId, p.id],
    );
    expect(saldos[0].n).toBe(1);
  });

  it("de por transferir a saldo a favor: la parte pagada con saldo ya devuelta se completa en el mismo saldo", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 200);
    const p = await pedir([{ precio: 1000 }], { clienta: u, usarSaldo: true });
    await pagar(jefa, p.pagoId);
    const [{ id }] = await sql<{ id: string }>(
      "select public._crear_compensacion($1, 'cancelacion_con_pago', array['reembolso','credito'], 300, 100) as id",
      [p.id],
    );
    const k = datos<{ codigo: string }>(await pedirCodigo(p, id, "reembolso", CLABE_A, u));
    datos(await elegir(p, id, "reembolso", { codigo: k.codigo, clabe: CLABE_A, sesion: u }));
    const [enTransferencia] = (await compensacionesDe(p.id)).filter((x) => x.id === id);
    expect(enTransferencia).toMatchObject({ monto_transferir: 300, monto_credito: 100 });
    expect(enTransferencia.saldo_id).not.toBeNull();

    const r = datos<{ estado: string }>(await elegir(p, id, "credito", { sesion: u }));

    expect(r.estado).toBe("credito_emitido");
    const [s] = await sql<{ monto: string }>("select monto from public.saldos_a_favor where id = $1", [
      enTransferencia.saldo_id,
    ]);
    expect(Number(s.monto)).toBe(400);
    const cuentas = await sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [id]);
    expect(cuentas).toHaveLength(0);
    expect(await i7Rotos()).toEqual([]);
  });

  it("de por transferir a saldo a favor con la parte de saldo ya gastada: solo la diferencia queda disponible", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 200);
    const p = await pedir([{ precio: 1000 }], { clienta: u, usarSaldo: true });
    await pagar(jefa, p.pagoId);
    const [{ id }] = await sql<{ id: string }>(
      "select public._crear_compensacion($1, 'cancelacion_con_pago', array['reembolso','credito'], 300, 100) as id",
      [p.id],
    );
    const k = datos<{ codigo: string }>(await pedirCodigo(p, id, "reembolso", CLABE_A, u));
    datos(await elegir(p, id, "reembolso", { codigo: k.codigo, clabe: CLABE_A, sesion: u }));
    const [antes] = (await compensacionesDe(p.id)).filter((x) => x.id === id);
    // Así lo deja crear_pedido al gastarlo completo (0034): estado 'usado', monto intacto.
    await sql("update public.saldos_a_favor set estado = 'usado' where id = $1", [antes.saldo_id]);

    datos(await elegir(p, id, "credito", { sesion: u }));

    const [s] = await sql<{ monto: string; estado: string; monto_original: string }>(
      "select monto, estado, monto_original from public.saldos_a_favor where id = $1",
      [antes.saldo_id],
    );
    expect({ monto: Number(s.monto), estado: s.estado, original: Number(s.monto_original) }).toEqual({
      monto: 300,
      estado: "disponible",
      original: 400,
    });
    expect(await i7Rotos()).toEqual([]);
  });

  it("«Prefiero esperar» solo en retraso, sin código; marca el renglón", async () => {
    const p = await pedir([{ precio: 1000, preventa: true }]);
    await pagar(jefa, p.pagoId);
    const [{ id }] = await sql<{ id: string }>(
      `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'],
              500, 0, null, array[$2::uuid]) as id`,
      [p.id, p.itemIds[0]],
    );
    const r = datos<{ estado: string }>(await elegir(p, id, "esperar"));
    expect(r.estado).toBe("sin_efecto");
    const [item] = await sql<{ espera: boolean }>(
      "select espera_elegida_en is not null as espera from public.pedido_items where id = $1",
      [p.itemIds[0]],
    );
    expect(item.espera).toBe(true);

    const otra = await revocacion();
    expect(codigoDe(await elegir(otra.p, otra.c.id, "esperar"))).toBe("OPCION_NO_DISPONIBLE");
  });

  it("§9.7: elegir compensación por retraso cancela el renglón; si era lo único, cae el pedido", async () => {
    const p = await pedir([{ precio: 1000, preventa: true }]);
    await pagar(jefa, p.pagoId);
    const [{ id }] = await sql<{ id: string }>(
      `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'],
              500, 0, null, array[$2::uuid]) as id`,
      [p.id, p.itemIds[0]],
    );
    const k = datos<{ codigo: string }>(await pedirCodigo(p, id, "credito", null));
    datos(await elegir(p, id, "credito", { codigo: k.codigo }));
    const [r] = await sql<{ causa: string; estado: string; origen: string }>(
      `select i.cancelacion_causa as causa, pe.estado, pe.cancelado_origen as origen
         from public.pedido_items i join public.pedidos pe on pe.id = i.pedido_id where i.id = $1`,
      [p.itemIds[0]],
    );
    expect(r).toEqual({ causa: "retraso", estado: "cancelado", origen: "retraso" });
    expect(await i7Rotos()).toEqual([]);
    // Re-revisión de 3b: _bolsa_caida (dentro de _cancelar_pedido_interno) no debe dejar sin efecto
    // la oferta que la clienta está eligiendo.
    const [oferta] = await sql<{ estado: string }>("select estado from public.compensaciones where id = $1", [id]);
    expect(["credito_emitido", "credito_pendiente_cuenta"]).toContain(oferta.estado);
  });

  it("§9.7 total: la oferta elegida cuenta en Kp y el envío no prestado es lo que queda de R (R15)", async () => {
    const p = await pedir([{ precio: 1000, preventa: true }]);
    await pagar(jefa, p.pagoId);
    const [{ r }] = await sql<{ r: string }>("select r from public._bolsa($1)", [p.id]);
    const R = Number(r);
    const oferta = R - 100;
    const [{ id }] = await sql<{ id: string }>(
      `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'],
              $3, 0, null, array[$2::uuid]) as id`,
      [p.id, p.itemIds[0], oferta],
    );
    const k = datos<{ codigo: string }>(await pedirCodigo(p, id, "credito", null));
    datos(await elegir(p, id, "credito", { codigo: k.codigo }));

    const cs = await compensacionesDe(p.id);
    expect(cs.find((x) => x.id === id)).toMatchObject({ estado: "credito_pendiente_cuenta", monto_de_pago: oferta });
    const envio = cs.find((x) => x.causa === "envio_no_prestado");
    expect(envio, "envío no prestado").toMatchObject({ monto_de_pago: R - oferta, estado: "esperando_eleccion" });
    expect(await i7Rotos()).toEqual([]);
  });

  it("efectivo solo si se pagó en efectivo contra entrega", async () => {
    const u = await crearUsuario();
    const { p, c } = await revocacion(u);
    expect(codigoDe(await elegir(p, c.id, "efectivo", { sesion: u }))).toBe("OPCION_NO_DISPONIBLE");
  });

  it("un día inhábil agregado por la administradora no alarga transferir_antes_de", async () => {
    const { p, c } = await revocacion();
    // El día inhábil es global: se agrega, se elige y se lee dentro de una transacción que se deshace.
    // Antes se cometía (y se borraba al final): en ese rato, las suites que corren a la par calculaban
    // sus plazos con un día de más (corrida de cierre de B7-bis: el devolver_hasta de
    // devolucion-mixto-atrasado salió un día después que el de su propia lectura).
    await enTransaccion(async (t) => {
      const uno = async <T>(texto: string, params: unknown[] = []) => (await t.query(texto, params)).rows[0] as T;
      const { dia } = await uno<{ dia: string }>(
        "select to_char((public._mas_dias_habiles(now(), 1) at time zone 'America/Mexico_City')::date, 'YYYY-MM-DD') as dia",
      );
      await comoUsuario(t, jefa.userId);
      await t.query("select public.agregar_dia_inhabil($1::date, $2)", [dia, "Vacaciones (prueba 3e)"]);
      await comoServicio(t);
      const { k } = await uno<{ k: { codigo: string } }>(
        "select public.solicitar_codigo_confirmacion($1, $2, null, $3, 'reembolso', $4) as k",
        [p.numero, p.token, c.id, CLABE_A],
      );
      const { r } = await uno<{ r: { ok: boolean } }>(
        "select public.elegir_compensacion($1, $2, null, $3, 'reembolso', $4, $5, 'Ana Pérez López', 'BBVA') as r",
        [p.numero, p.token, c.id, k.codigo, CLABE_A],
      );
      expect(r.ok, JSON.stringify(r)).toBe(true);
      await comoPostgres(t);
      const plazo = await uno<{ solo_fijos: boolean; con_agregados: boolean }>(
        `select transferir_antes_de = public._mas_dias_habiles(elegido_en, 5, true) as solo_fijos,
                transferir_antes_de = public._mas_dias_habiles(elegido_en, 5, false) as con_agregados
           from public.compensaciones where id = $1`,
        [c.id],
      );
      expect(plazo).toEqual({ solo_fijos: true, con_agregados: false });
    });
  });

  it("pago de más en un anticipo: «abonarlo al saldo» sube el anticipo y baja el saldo (A.5, RL-23)", async () => {
    const p = await pedir([{ precio: 1000, preventa: true }]);
    const { data: pago } = await DB.from("pagos").select("monto").eq("id", p.pagoId).single();
    await pagar(jefa, p.pagoId, Number(pago!.monto) + 100);
    const exc = (await compensacionesDe(p.id)).find((x) => x.causa === "excedente")!;
    expect(exc.opciones).toContain("abonar_saldo");

    const k = datos<{ codigo: string }>(await pedirCodigo(p, exc.id, "abonar_saldo", null));
    const r = datos<{ estado: string }>(await elegir(p, exc.id, "abonar_saldo", { codigo: k.codigo }));

    expect(r.estado).toBe("sin_efecto");
    const [item] = await sql<{ anticipo_monto: string; saldo_monto: string }>(
      "select anticipo_monto, saldo_monto from public.pedido_items where id = $1",
      [p.itemIds[0]],
    );
    expect(item).toEqual({ anticipo_monto: "600.00", saldo_monto: "400.00" });
    expect(await i7Rotos()).toEqual([]);
  });
});
