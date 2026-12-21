/**
 * 3d · D6: el saldo se transfirió a tiempo pero el comprobante llegó tarde
 * (A.3 COH-27, RL-06; RLFPC 20 fr. VII). adjuntar_comprobante_panel (3b) llama
 * al hook ANTES de insertar el comprobante y solo si el pago está cerrado. Con
 * la fecha del estado de cuenta antes de la fecha límite, la pena se revierte y
 * el pago se reabre; la aprobación es la de siempre (aprobar_revision →
 * validar_pago_saldo). Sin pieza, «Registrar y compensar» devuelve anticipo +
 * saldo (§10 caso 28). Sin reversa, el pago se reabre como tardío (A.5).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante, enTransaccion, rpcComoPersonal, rpcServidor } from "../helpers/pedido-confiable";
import { compensacionesDe, pedidoDe, rondaDe, sql, type Fila } from "../helpers/pedido-y-pago";
import {
  codigoDe,
  confirmado,
  datos,
  entregarAvisosSaldo,
  fechaCentro,
  fijarRegla,
  pagoSaldo,
  preventaVerificada,
  renglonesDe,
  terminosConL2,
  vencerSaldo,
  vencerUno,
  type PedidoPreventa,
  type RenglonPrueba,
} from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";
import { CAUSA_PRUEBA } from "../helpers/compensaciones";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import type { Render } from "@/lib/avisos/plantillas/componer";

const HAY_DB = credencialesPresentes();
const MIXTO: RenglonPrueba[] = [{ precio: 300 }, { precio: 1000, preventa: true, stock: 1 }];

describe.skipIf(!HAY_DB)("3d · reversa de la pena (0036 §D6)", () => {
  let jefa: UsuarioPrueba;
  let l2: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    l2 = await terminosConL2(true);
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /**
   * Preventa vencida hace 4 días con la pena aplicada (o sin ella). La fecha
   * límite es vence_en + 3 de gracia = fin del día de ayer (hora del Centro).
   */
  async function vencida(
    opts: { pena?: boolean; renglones?: RenglonPrueba[]; antes?: (p: PedidoPreventa) => Promise<unknown> } = {},
  ): Promise<{ p: PedidoPreventa; pago: string }> {
    const p = await preventaVerificada(jefa, opts.renglones ?? [{ precio: 1000, preventa: true, stock: 1 }]);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    await opts.antes?.(p);
    const pago = (await pagoSaldo(p.id))!.id as string;
    const r = await confirmado(async (c) => {
      await vencerSaldo(pago, 4, c);
      if (opts.pena ?? true) {
        await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 }, c);
        await entregarAvisosSaldo(p.id, pago, undefined, c);
      }
      return vencerUno(p.id, pago, c);
    });
    expect(r).toBe("vencido");
    return { p, pago };
  }

  const revertir = async (pago: string, fecha: string) =>
    (await sql<{ r: Fila | null }>("select public._revertir_pena_preventa($1, $2::date) as r", [pago, fecha]))[0].r;

  it("a tiempo y con pieza: se revierte, el pago se reabre y al aprobar la ronda se entrega", async () => {
    const x = await vencida();

    const r = await revertir(x.pago, fechaCentro(-2));

    expect(r).toEqual({ ok: true, revertida: true, resultado: "entregar" });
    expect(await pedidoDe(x.p.id)).toMatchObject({
      estado: "preventa_anticipo",
      cancelado_origen: null,
      credito_devuelto: false,
    });
    const [ren] = await renglonesDe(x.p);
    expect(ren).toMatchObject({ cancelado_en: null, cancelacion_causa: null, saldo: 500, piezas_apartadas: 1 });
    expect(await inventarioDe(x.p.varianteIds[0]), "la pieza vuelve a apartarse").toEqual({
      stock_actual: 1,
      stock_reservado: 1,
    });
    expect(await pagoSaldo(x.p.id)).toMatchObject({ estado: "pendiente", cerrado_en: null, cerrado_motivo: null });
    const envio = (await compensacionesDe(x.p.id)).find((c) => c.causa === "envio_no_prestado");
    expect(envio, "el envío sí se presta").toMatchObject({ estado: "cancelada" });

    // La ronda entra como cualquier otra y la dueña la aprueba (aprobar_revision llama a validar_pago_saldo).
    await conComprobante(x.pago);
    expect((await pedidoDe(x.p.id)).estado).toBe("por_validar");
    datos(await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: x.pago, aprobar: true }));
    expect((await pedidoDe(x.p.id)).estado).toBe("pagado");
    expect(await inventarioDe(x.p.varianteIds[0]), "la pieza se vendió").toEqual({
      stock_actual: 0,
      stock_reservado: 0,
    });
  });

  it("a tiempo pero sin pieza: se revierte sin apartar y «Registrar y compensar» devuelve anticipo + saldo", async () => {
    const x = await vencida();
    await sql("update public.inventario set stock_actual = 0 where variante_id = $1", [x.p.varianteIds[0]]);

    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: true, resultado: "sin_pieza" });
    expect((await renglonesDe(x.p))[0]).toMatchObject({ cancelado_en: null, piezas_apartadas: 0, saldo: 500 });

    await conComprobante(x.pago);
    expect(codigoDe(await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: x.pago, aprobar: true }))).toBe(
      "SIN_STOCK",
    );
    // B3 T7 (0047): la fecha de la transferencia no puede ser anterior al pedido. En la
    // prueba el pedido nace hoy y su saldo venció hace 4 días; en la vida real es de antes.
    await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [x.p.id]);
    datos(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: x.pago,
        p_comprobante_ids: await rondaDe(x.pago),
        p_monto_recibido: 500,
        p_referencia: null,
        p_modo: "registrar_y_compensar",
        p_fecha_transferencia: fechaCentro(-2),
      }),
    );

    // Bolsa: anticipo 500 + envío 200 + saldo 500 (la de envío no prestado se canceló al revertir).
    const comp = (await compensacionesDe(x.p.id)).find((c) => c.causa === "cancelacion_con_pago");
    expect(comp).toMatchObject({ monto_de_pago: 1200, pago_id: x.pago, estado: "esperando_eleccion" });
    expect((await pedidoDe(x.p.id)).estado).toBe("cancelado");
    expect(await pagoSaldo(x.p.id)).toMatchObject({ estado: "aprobado" });
  });

  it("transferencia después de la fecha límite: no revierte; solo reabre el pago para el tardío", async () => {
    const x = await vencida();

    expect(await revertir(x.pago, fechaCentro(0))).toEqual({ ok: true, revertida: false, resultado: "tardio" });

    expect(await pedidoDe(x.p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "preventa_vencida" });
    expect((await renglonesDe(x.p))[0].cancelacion_causa).toBe("no_liquidado");
    expect(await pagoSaldo(x.p.id)).toMatchObject({ estado: "pendiente", cerrado_en: null });
  });

  it("sin pena (regla de saldo a favor) no hay nada que revertir: también entra como tardío", async () => {
    const x = await vencida({ pena: false });
    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: false, resultado: "tardio" });
    expect((await pedidoDe(x.p.id)).estado).toBe("cancelado");
  });

  it("mixto: lo de existencia no ha salido, así que la preventa vuelve y todo sale junto", async () => {
    const x = await vencida({ renglones: MIXTO });
    expect((await pedidoDe(x.p.id)).estado).toBe("pagado");

    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ resultado: "entregar" });

    expect((await pedidoDe(x.p.id)).estado).toBe("preventa_anticipo");
    const [, pre] = await renglonesDe(x.p);
    expect(pre).toMatchObject({ cancelado_en: null, saldo: 500, piezas_apartadas: 1 });
  });

  // El envío original ya se usó. El n.º 20 (enviado con la guía de lo de existencia) sí revierte: mixto-atrasado.test.ts.
  it("mixto que Logística ya envió con el envío original: no aplica y el pago sigue cerrado", async () => {
    const x = await vencida({ renglones: MIXTO });
    await sql("update public.pedidos set estado = 'enviado' where id = $1", [x.p.id]);

    expect(await revertir(x.pago, fechaCentro(-2))).toBeNull();
    expect(await pagoSaldo(x.p.id)).toMatchObject({ cerrado_motivo: "mixto_vencido" });
  });

  it("dos preventas, una pagada al 100 %: al revertir vuelve lo ya vendido y al aprobar cada pieza sale una sola vez", async () => {
    const x = await vencida({
      renglones: [
        { precio: 600, preventa: true, anticipoPct: 100 },
        { precio: 1000, preventa: true },
      ],
    });
    const [pagada, otra] = x.p.varianteIds;
    expect(await inventarioDe(pagada), "al vencer, la pagada se vendió").toEqual({ stock_actual: 9, stock_reservado: 0 });

    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: true, resultado: "entregar" });

    // Todo vuelve a como estaba al pasar a lista: las dos piezas apartadas.
    expect(await inventarioDe(pagada)).toEqual({ stock_actual: 10, stock_reservado: 1 });
    expect(await inventarioDe(otra)).toEqual({ stock_actual: 10, stock_reservado: 1 });
    expect((await renglonesDe(x.p)).map((r) => r.piezas_apartadas)).toEqual([1, 1]);

    await conComprobante(x.pago);
    datos(await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: x.pago, aprobar: true }));

    expect((await pedidoDe(x.p.id)).estado).toBe("pagado");
    expect(await inventarioDe(pagada), "la pagada sale una sola vez").toEqual({ stock_actual: 9, stock_reservado: 0 });
    expect(await inventarioDe(otra)).toEqual({ stock_actual: 9, stock_reservado: 0 });
    const [mov] = await sql<{ n: number }>(
      "select coalesce(sum(delta), 0)::int as n from public.movimientos_inventario where pedido_id = $1 and variante_id = $2",
      [x.p.id, pagada],
    );
    expect(mov.n, "el libro neto de la pagada es una sola salida").toBe(-1);
  });

  it("dos preventas, una pagada al 100 %: cancelar tras revertir deja el inventario completo, sin reponer dos veces", async () => {
    const x = await vencida({
      renglones: [
        { precio: 600, preventa: true, anticipoPct: 100 },
        { precio: 1000, preventa: true },
      ],
    });
    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ resultado: "entregar" });

    datos(
      await jefa.sb.rpc("cancelar_pedido_panel", {
        p_pedido_id: x.p.id,
        p_motivo: CAUSA_PRUEBA,
        p_destino: "ofrecer_eleccion",
        p_constancia: null,
      }),
    );

    for (const v of x.p.varianteIds) {
      expect(await inventarioDe(v)).toEqual({ stock_actual: 10, stock_reservado: 0 });
    }
  });

  // B5-bis T15 (1): _vencer_preventa (B5 T12, 3) vende solo lo que el inventario tiene de una pagada
  // sin su pieza apartada; al revertir solo vuelve lo que de verdad se vendió (venta_web de ese pedido).
  it("una pagada al 100 % sin su pieza (legado): revertir no regresa lo que no se vendió y cancelar no deja piezas fantasma", async () => {
    const x = await vencida({
      renglones: [
        { precio: 600, preventa: true, anticipoPct: 100, stock: 1 },
        { precio: 1000, preventa: true, stock: 1 },
      ],
      // Legado (relleno de la 0036): la pagada sin su pieza apartada; la única pieza la tiene otra clienta.
      antes: (p) => sql("update public.pedido_items set piezas_apartadas = 0 where id = $1", [p.itemIds[0]]),
    });
    const [pagada, otra] = x.p.varianteIds;
    expect(await inventarioDe(pagada), "al vencer no se vendió: no había pieza libre").toEqual({
      stock_actual: 1,
      stock_reservado: 1,
    });

    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: true, resultado: "entregar" });
    expect(await inventarioDe(pagada), "no vuelve una pieza que no se vendió").toEqual({
      stock_actual: 1,
      stock_reservado: 1,
    });
    expect((await renglonesDe(x.p)).map((r) => r.piezas_apartadas)).toEqual([0, 1]);

    datos(
      await jefa.sb.rpc("cancelar_pedido_panel", {
        p_pedido_id: x.p.id,
        p_motivo: CAUSA_PRUEBA,
        p_destino: "ofrecer_eleccion",
        p_constancia: null,
      }),
    );

    expect(await inventarioDe(pagada), "el inventario no gana piezas").toEqual({ stock_actual: 1, stock_reservado: 1 });
    expect(await inventarioDe(otra)).toEqual({ stock_actual: 1, stock_reservado: 0 });
    const [mov] = await sql<{ n: number }>(
      "select coalesce(sum(delta), 0)::int as n from public.movimientos_inventario where pedido_id = $1 and variante_id = $2",
      [x.p.id, pagada],
    );
    expect(mov.n, "el libro neto de la pagada queda en cero").toBe(0);
  });

  it("una pagada al 100 % que al vencer tomó una pieza libre: al revertir vuelve esa sola, apartada", async () => {
    const x = await vencida({
      renglones: [
        { precio: 600, preventa: true, anticipoPct: 100, cantidad: 2, stock: 2 },
        { precio: 1000, preventa: true, stock: 1 },
      ],
      // Legado: la pagada (2 piezas) sin apartado; una pieza la tiene otra clienta y la otra está libre.
      antes: async (p) => {
        await sql("update public.pedido_items set piezas_apartadas = 0 where id = $1", [p.itemIds[0]]);
        await sql("update public.inventario set stock_reservado = 1 where variante_id = $1", [p.varianteIds[0]]);
      },
    });
    const [pagada] = x.p.varianteIds;
    expect(await inventarioDe(pagada), "al vencer vendió la pieza libre").toEqual({ stock_actual: 1, stock_reservado: 1 });

    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: true });
    expect(await inventarioDe(pagada), "vuelve solo la que se vendió, apartada").toEqual({
      stock_actual: 2,
      stock_reservado: 2,
    });
    expect((await renglonesDe(x.p))[0].piezas_apartadas).toBe(1);
  });

  it("de punta a punta: adjuntar_comprobante_panel revierte la pena y deja la ronda por revisar", async () => {
    const x = await vencida();

    const r = await jefa.sb.rpc("adjuntar_comprobante_panel", {
      p_pago_id: x.pago,
      p_ruta: null,
      p_nota: "Lo vi en mi banco: transferencia a tiempo",
      p_sha256: null,
      p_fecha_transferencia: fechaCentro(-2),
    });

    expect(datos<Fila>(r).pena).toMatchObject({ revertida: true, resultado: "entregar" });
    expect((await pedidoDe(x.p.id)).estado, "la ronda espera a la dueña").toBe("por_validar");
    expect(await rondaDe(x.pago)).toHaveLength(1);
  });

  // B7-bis T1 (4; borrador legal §3.6 aviso 4, T&C 6.9): «Mi pedido» dice por qué se canceló la preventa,
  // con la regla que se APLICÓ y solo lo de las preventas que se cayeron. Antes no había nada: solo
  // «Tu pedido está cancelado.». Con la reversa de la pena ya no sale; con el tardío (sin reversa), sí.
  describe("«Mi pedido» · preventa_vencida (B7-bis T1, 4)", () => {
    const miPedido = async (p: PedidoPreventa) =>
      (await rpcServidor<{ estado: string; preventa_vencida: Fila | null } | null>("mi_pedido", {
        p_numero: p.numero,
        p_token: p.token,
        p_auth_uid: null,
      }))!;
    const graciaDe = async (pago: string) =>
      (
        await sql<{ g: string }>(
          `select to_jsonb(vence_en + make_interval(days => coalesce(public._plazo('gracia_liquidar_dias'), 3)::int)) #>> '{}' as g
             from public.pagos where id = $1`,
          [pago],
        )
      )[0].g;

    it("con la pena: el motivo con la regla aplicada, lo adelantado y la fecha límite; la reversa lo quita", async () => {
      const x = await vencida();
      const [ren] = await renglonesDe(x.p);
      const [{ nombre }] = await sql<{ nombre: string }>("select producto_nombre as nombre from public.pedido_items where id = $1", [
        x.p.itemIds[0],
      ]);
      const m = await miPedido(x.p);
      expect(m.estado).toBe("cancelado");
      expect(m.preventa_vencida).toEqual({
        productos: [nombre],
        gracia_hasta: await graciaDe(x.pago),
        regla: "retener",
        pena_tope: "todo_lo_adelantado",
        adelantado: 500,
        minimo: 500,
      });
      expect(ren).toMatchObject({ cancelacion_causa: "no_liquidado" });

      expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: true });
      expect((await miPedido(x.p)).preventa_vencida).toBeNull();
    });

    it("sin la pena: regla saldo_a_favor; con el tardío (sin reversa) sigue diciendo el motivo", async () => {
      const x = await vencida({ pena: false });
      expect((await miPedido(x.p)).preventa_vencida).toMatchObject({ regla: "saldo_a_favor", adelantado: 500 });

      const y = await vencida();
      expect(await revertir(y.pago, fechaCentro(0))).toMatchObject({ revertida: false, resultado: "tardio" });
      expect((await miPedido(y.p)).preventa_vencida).toMatchObject({ regla: "retener", adelantado: 500 });
    });

    // Revisión de T1 (ronda 2): la regla aplicada salía solo del aviso `vencida:`, y mantenimiento_diario
    // (0046) borra los avisos enviados hace más de 180 días (aviso de privacidad §5: «Registro de los
    // correos que te mandamos: 180 días»). Sin el aviso, «Mi pedido» decía «Lo que pagaste ($X) ya está
    // en tu saldo a favor. No caduca.» aunque se aplicó la pena. Ahora sale de lo que no se purga.
    it("sin el aviso del vencimiento (mantenimiento_diario lo borra a los 180 días): sigue la regla que se aplicó", async () => {
      const con = await vencida();
      const sin = await vencida({ pena: false });
      const claves = [`vencida:${con.p.id}`, `vencida:${sin.p.id}`];
      const tras = await enTransaccion(async (c) => {
        await c.query("update public.avisos set enviado_en = now() - interval '200 days' where clave_idem = any($1)", [
          claves,
        ]);
        await c.query("select public.mantenimiento_diario()");
        const { rows } = await c.query<{ n: number }>(
          "select count(*)::int as n from public.avisos where clave_idem = any($1)",
          [claves],
        );
        expect(rows[0].n, "mantenimiento_diario borró los dos avisos del vencimiento").toBe(0);
        const regla = async (p: PedidoPreventa) =>
          (
            await c.query<{ r: string | null }>(
              "select public.mi_pedido($1, $2, null) #>> '{preventa_vencida,regla}' as r",
              [p.numero, p.token],
            )
          ).rows[0].r;
        return { con: await regla(con.p), sin: await regla(sin.p) };
      });
      expect(tras).toEqual({ con: "retener", sin: "saldo_a_favor" });
    });

    it("mixto con una pagada al 100 %: solo nombra y cuenta la que se cayó", async () => {
      const x = await vencida({
        renglones: [
          { precio: 300 },
          { precio: 600, preventa: true, anticipoPct: 100 },
          { precio: 1000, preventa: true, stock: 1 },
        ],
      });
      const [{ nombre }] = await sql<{ nombre: string }>("select producto_nombre as nombre from public.pedido_items where id = $1", [
        x.p.itemIds[2],
      ]);
      const m = await miPedido(x.p);
      expect(m.estado).toBe("pagado");
      expect(m.preventa_vencida).toMatchObject({ productos: [nombre], adelantado: 500, minimo: 500 });

      // Revisión de T1: el correo del vencimiento dice lo mismo que la caja (§3.6: nombra y cuenta solo
      // la que se cayó). Antes nombraba también la pagada al 100 % y daba como pena $1,100.00.
      const [{ nombre: pagada }] = await sql<{ nombre: string }>(
        "select producto_nombre as nombre from public.pedido_items where id = $1",
        [x.p.itemIds[1]],
      );
      const [aviso] = await sql<{ tipo: "preventa_vencida" | "preventa_vencida_envio"; render: Render }>(
        "select a.tipo, public._render_aviso(a) as render from public.avisos a where a.clave_idem = 'vencida:' || $1",
        [x.p.id],
      );
      const correo = PLANTILLAS[aviso.tipo](aviso.render, "https://saskesita.test").parrafos.join(" ");
      expect(correo).toContain(`Cancelamos tu preventa de ${nombre} porque`);
      expect(correo).toContain("lo que adelantaste ($500.00) no se devuelve.");
      expect(correo).not.toContain(pagada);
      expect(correo).not.toContain("$1,100.00");
    });
  });
});
