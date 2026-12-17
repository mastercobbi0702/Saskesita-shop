/**
 * B2 · D/H03 (inv:postventa/F8/7) · Saldo a favor: qué fila consume cada
 * pedido y con qué caducidad, para reponerlo después a esa misma fila.
 *
 * - T2: crear_pedido anota en `saldo_consumos` cada saldo que consume, con la
 *   copia de su `expira_en`, en el orden en que lo gasta (`expira_en nulls
 *   last`, 0040:396-398). La suma de las filas es `pedidos.saldo_aplicado`.
 * - T3: al vencer, cancelar o compensar, el saldo usado vuelve con SU
 *   caducidad (D2): el que no caducaba sigue sin caducar; el que tenía fecha la
 *   conserva, con piso de hoy + 30 días. Primero lo más favorable (D3). Una
 *   compensación (una sola fila) toma lo más favorable de su parte (D4).
 *
 * Los pedidos de T2 van por contra entrega (CP 39300, sin envío) para que el
 * total sea justo el precio. Los de T3 son de $300 por transferencia, con saldo
 * parcial: queda pago pendiente y pueden vencer. Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  crearAdmin,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import {
  darSaldo,
  datos,
  pagar,
  pedidoDe,
  pedir,
  sql,
  type PedidoPrueba,
} from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import {
  bolsaCuadra,
  enTransaccion,
  vencerPago,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

interface Saldo {
  id: string;
  monto: string;
  estado: string;
  expira_en: string | null;
}

interface Consumo {
  saldo_id: string | null;
  monto: string;
  expira_en: string | null;
  repuesto: string;
}

/** Siembra un saldo con `darSaldo` y le fija su caducidad (null = no caduca). */
async function saldoCon(
  clienta: UsuarioPrueba,
  monto: number,
  dias: number | null,
): Promise<string> {
  await darSaldo(clienta.clienteId!, monto);
  // El trigger de 3a pone hoy + 1 año al insertar; aquí se fija cada caso.
  const [s] = await sql<{ id: string }>(
    `update public.saldos_a_favor
        set expira_en = case when $3::int is null then null
                             else (now() at time zone 'America/Mexico_City')::date + $3::int end
      where id = (select id from public.saldos_a_favor
                   where cliente_id = $1 and monto = $2 and estado = 'disponible'
                   order by creado_en desc, id desc limit 1)
      returning id`,
    [clienta.clienteId, monto, dias],
  );
  return s.id;
}

async function saldosDe(clienteId: string): Promise<Saldo[]> {
  return sql<Saldo>(
    `select id, monto::text as monto, estado::text as estado, expira_en::text as expira_en
       from public.saldos_a_favor where cliente_id = $1`,
    [clienteId],
  );
}

async function consumosDe(pedidoId: string): Promise<Consumo[]> {
  return sql<Consumo>(
    `select saldo_id, monto::text as monto, expira_en::text as expira_en, repuesto::text as repuesto
       from public.saldo_consumos where pedido_id = $1 order by id`,
    [pedidoId],
  );
}

async function enDiasCentro(n: number): Promise<string> {
  const [r] = await sql<{ d: string }>(
    "select ((now() at time zone 'America/Mexico_City')::date + $1::int)::text as d",
    [n],
  );
  return r.d;
}

describe.skipIf(!HAY_DB)("crear_pedido anota cada saldo que consume", () => {
  beforeAll(async () => {
    await asegurarConfig();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("gasta 50 (vence en 10 días) y 70 (en 200) y los anota con su caducidad; el que no caduca queda intacto", async () => {
    const clienta = await crearUsuario();
    const sinFecha = await saldoCon(clienta, 30, null);
    const lejano = await saldoCon(clienta, 70, 200);
    const pronto = await saldoCon(clienta, 50, 10);

    const p = await pedir([{ precio: 120 }], {
      clienta,
      usarSaldo: true,
      metodo: "contra_entrega",
    });

    expect(await consumosDe(p.id)).toEqual([
      {
        saldo_id: pronto,
        monto: "50.00",
        expira_en: await enDiasCentro(10),
        repuesto: "0.00",
      },
      {
        saldo_id: lejano,
        monto: "70.00",
        expira_en: await enDiasCentro(200),
        repuesto: "0.00",
      },
    ]);
    const [cuadre] = await sql<{ aplicado: string; consumido: string }>(
      `select p.saldo_aplicado::text as aplicado,
              (select coalesce(sum(c.monto), 0) from public.saldo_consumos c where c.pedido_id = p.id)::text as consumido
         from public.pedidos p where p.id = $1`,
      [p.id],
    );
    expect(cuadre).toEqual({ aplicado: "120.00", consumido: "120.00" });

    const saldos = await saldosDe(clienta.clienteId!);
    const de = (id: string) => saldos.find((s) => s.id === id);
    expect(de(sinFecha)).toMatchObject({
      estado: "disponible",
      monto: "30.00",
      expira_en: null,
    });
    expect(de(pronto)?.estado).toBe("usado");
    expect(de(lejano)?.estado).toBe("usado");
  });

  it("si toma solo una parte de una fila, anota la parte y la fila conserva el resto", async () => {
    const clienta = await crearUsuario();
    const fila = await saldoCon(clienta, 100, 10);

    const p = await pedir([{ precio: 60 }], {
      clienta,
      usarSaldo: true,
      metodo: "contra_entrega",
    });

    expect(await consumosDe(p.id)).toEqual([
      {
        saldo_id: fila,
        monto: "60.00",
        expira_en: await enDiasCentro(10),
        repuesto: "0.00",
      },
    ]);
    expect(
      (await saldosDe(clienta.clienteId!)).find((s) => s.id === fila),
    ).toMatchObject({
      estado: "disponible",
      monto: "40.00",
    });
  });

  it("sin usar saldo no anota nada", async () => {
    const clienta = await crearUsuario();
    await saldoCon(clienta, 100, 10);

    const p = await pedir([{ precio: 60 }], {
      clienta,
      usarSaldo: false,
      metodo: "contra_entrega",
    });

    expect(await consumosDe(p.id)).toEqual([]);
  });
});

// ─── T3 · Reponer el saldo usado con su caducidad (D/H03) ───────────────────

const OPC = "{reembolso,credito}";
const CLABE = "012180001234567899";

type Consulta = <T = Record<string, unknown>>(
  texto: string,
  params?: unknown[],
) => Promise<T[]>;

/** Consultas dentro de la transacción de `enTransaccion`. */
const enTx =
  (c: Client): Consulta =>
  async <T>(texto: string, params: unknown[] = []) =>
    (await c.query(texto, params)).rows as T[];

/**
 * Las filas de saldo 'otro' que nacieron del pedido (reposiciones y
 * compensaciones), como «monto · caducidad», ordenadas.
 */
async function repuestas(
  pedidoId: string,
  q: Consulta = sql,
): Promise<string[]> {
  const filas = await q<{ f: string }>(
    `select coalesce(monto_original, monto)::text || ' · ' || coalesce(expira_en::text, 'sin caducidad') as f
       from public.saldos_a_favor where pedido_origen_id = $1 and origen = 'otro'`,
    [pedidoId],
  );
  return filas.map((f) => f.f).sort();
}

async function enUnAnio(): Promise<string> {
  const [r] = await sql<{ d: string }>(
    "select (((now() at time zone 'America/Mexico_City')::date + interval '1 year')::date)::text as d",
  );
  return r.d;
}

/**
 * Clienta con esos saldos ([monto, días o null = no caduca]) y un pedido de
 * $300 por transferencia que los usa todos: queda pago pendiente.
 */
async function pedidoConSaldos(
  saldos: [number, number | null][],
): Promise<{ clienta: UsuarioPrueba; p: PedidoPrueba }> {
  const clienta = await crearUsuario();
  for (const [monto, dias] of saldos) await saldoCon(clienta, monto, dias);
  const p = await pedir([{ precio: 300 }], { clienta, usarSaldo: true });
  return { clienta, p };
}

describe.skipIf(!HAY_DB)("T3 · el saldo usado vuelve con su caducidad", () => {
  let jefa: UsuarioPrueba;
  let d200: string;
  let anio: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    d200 = await enDiasCentro(200);
    anio = await enUnAnio();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it.each([
    {
      caso: "1 · sin caducidad: vuelve sin caducidad",
      dias: null,
      vuelveA: null,
    },
    {
      caso: "2 · vence en 200 días: vuelve con esa fecha",
      dias: 200,
      vuelveA: 200,
    },
    {
      caso: "3 · vence en 5 días: vuelve con piso de 30 días (D2)",
      dias: 5,
      vuelveA: 30,
    },
  ])("vence el pago · $caso", async ({ dias, vuelveA }) => {
    const { p } = await pedidoConSaldos([[100, dias]]);
    const esperada =
      vuelveA === null ? "sin caducidad" : await enDiasCentro(vuelveA);
    await vencerPago(p.pagoId);
    await sql("select public.liberar_reservas_vencidas()");

    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect(await repuestas(p.id)).toEqual([`100.00 · ${esperada}`]);
  });

  it("4 · la clienta cancela: 30 sin caducidad y 70 a 200 días vuelven cada uno con la suya y la bolsa cuadra", async () => {
    const { clienta, p } = await pedidoConSaldos([
      [30, null],
      [70, 200],
    ]);
    datos(
      await admin().rpc("cancelar_por_clienta", {
        p_numero: p.numero,
        p_token: null,
        p_auth_uid: clienta.userId,
        p_codigo: null,
        p_item_ids: null,
      }),
    );

    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect(await repuestas(p.id)).toEqual([
      "30.00 · sin caducidad",
      `70.00 · ${d200}`,
    ]);
    expect((await bolsaCuadra(p.id)).ok).toBe(true);
    const [c] = await sql<{ aplicado: string; otro: string; repuesto: string }>(
      `select p.saldo_aplicado::text as aplicado,
              (select coalesce(sum(coalesce(s.monto_original, s.monto)), 0) from public.saldos_a_favor s
                where s.pedido_origen_id = p.id and s.origen = 'otro')::text as otro,
              (select coalesce(sum(k.repuesto), 0) from public.saldo_consumos k where k.pedido_id = p.id)::text as repuesto
         from public.pedidos p where p.id = $1`,
      [p.id],
    );
    expect(c).toEqual({
      aplicado: "100.00",
      otro: "100.00",
      repuesto: "100.00",
    });
  });

  it("5 · _reponer_saldo_usado: primero lo más favorable (D3); lo que no tiene consumos vence al año", async () => {
    const { clienta, p } = await pedidoConSaldos([
      [30, null],
      [70, 200],
    ]);
    await enTransaccion(async (c) => {
      const q = enTx(c);
      const reponer = (monto: number) =>
        c.query("select public._reponer_saldo_usado($1, $2, $3)", [
          p.id,
          clienta.clienteId,
          monto,
        ]);

      await reponer(40);
      expect(await repuestas(p.id, q)).toEqual(
        ["30.00 · sin caducidad", `10.00 · ${d200}`].sort(),
      );
      await reponer(60);
      expect(await repuestas(p.id, q)).toEqual(
        ["30.00 · sin caducidad", `10.00 · ${d200}`, `60.00 · ${d200}`].sort(),
      );
      await reponer(10);
      expect(await repuestas(p.id, q)).toEqual(
        [
          "30.00 · sin caducidad",
          `10.00 · ${d200}`,
          `60.00 · ${d200}`,
          `10.00 · ${anio}`,
        ].sort(),
      );
      // Nunca se repone de más: repuesto <= monto en cada consumo.
      expect(
        await q(
          `select monto::text as monto, repuesto::text as repuesto, repuesto <= monto as ok
             from public.saldo_consumos where pedido_id = $1 order by id`,
          [p.id],
        ),
      ).toEqual([
        { monto: "70.00", repuesto: "70.00", ok: true },
        { monto: "30.00", repuesto: "30.00", ok: true },
      ]);
    });
  });

  it("6 · reponer_credito_pedido dos veces no crea filas de más (credito_devuelto)", async () => {
    const { p } = await pedidoConSaldos([
      [30, null],
      [70, 200],
    ]);
    await enTransaccion(async (c) => {
      await c.query("select public.reponer_credito_pedido($1)", [p.id]);
      await c.query("select public.reponer_credito_pedido($1)", [p.id]);
      expect(await repuestas(p.id, enTx(c))).toEqual([
        "30.00 · sin caducidad",
        `70.00 · ${d200}`,
      ]);
      const { rows } = await c.query(
        "select credito_devuelto from public.pedidos where id = $1",
        [p.id],
      );
      expect(rows[0].credito_devuelto).toBe(true);
    });
  });

  it("7 · pedido sin consumos (anterior a la 0046): una fila a un año, como hasta hoy", async () => {
    const { p } = await pedidoConSaldos([[100, 200]]);
    await enTransaccion(async (c) => {
      await c.query("delete from public.saldo_consumos where pedido_id = $1", [
        p.id,
      ]);
      await c.query("select public.reponer_credito_pedido($1)", [p.id]);
      expect(await repuestas(p.id, enTx(c))).toEqual([`100.00 · ${anio}`]);
    });
  });

  it("8 · _emitir_credito: la parte de saldo conserva su caducidad; con dinero, un año; la bandera queda como estaba", async () => {
    const sinFecha = await pedidoConSaldos([[100, null]]);
    const conFecha = await pedidoConSaldos([[100, 200]]);
    const conPago = await pedidoConSaldos([[100, 200]]);
    const sinFechaConPago = await pedidoConSaldos([[100, null]]);
    await pagar(jefa, conPago.p.pagoId);
    await pagar(jefa, sinFechaConPago.p.pagoId);

    await enTransaccion(async (c) => {
      const bandera = async () =>
        (
          await c.query(
            "select coalesce(current_setting('saskesita.saldo_sin_caducidad', true), '') as b",
          )
        ).rows[0].b as string;
      const emitir = async (
        pedidoId: string,
        dePago: number,
        deSaldo: number,
      ) => {
        const id = (
          await c.query(
            `select public._crear_compensacion($1, 'cancelacion_con_pago', '${OPC}', $2, $3) as id`,
            [pedidoId, dePago, deSaldo],
          )
        ).rows[0].id;
        await c.query("select public._emitir_credito($1)", [id]);
        const { rows } = await c.query(
          `select s.monto_original::text || ' · ' || coalesce(s.expira_en::text, 'sin caducidad') as f,
                  (select coalesce(sum(k.repuesto), 0) from public.saldo_consumos k
                    where k.pedido_id = $2)::text as repuesto
             from public.compensaciones k join public.saldos_a_favor s on s.id = k.saldo_id
            where k.id = $1`,
          [id, pedidoId],
        );
        return rows[0] as { f: string; repuesto: string };
      };

      const antes = await bandera();
      expect(await emitir(sinFecha.p.id, 0, 100)).toEqual({
        f: "100.00 · sin caducidad",
        repuesto: "100.00",
      });
      expect(await bandera(), "la bandera regresa a su valor").toBe(antes);

      await c.query(
        "select set_config('saskesita.saldo_sin_caducidad', 'off', true)",
      );
      expect(await emitir(conFecha.p.id, 0, 100)).toEqual({
        f: `100.00 · ${d200}`,
        repuesto: "100.00",
      });
      expect(await bandera(), "la bandera regresa a su valor").toBe("off");

      // D4: con dinero de por medio, un año (nunca menos que la fecha original)…
      expect(await emitir(conPago.p.id, 50, 100)).toEqual({
        f: `150.00 · ${anio}`,
        repuesto: "100.00",
      });
      // …salvo que alguna parte del saldo usado no caducara: entonces la fila no caduca.
      expect(await emitir(sinFechaConPago.p.id, 50, 100)).toEqual({
        f: "150.00 · sin caducidad",
        repuesto: "100.00",
      });
      expect(await bandera()).toBe("off");
    });
  });

  it.each([
    { caso: "vencía en 200 días", dias: 200 },
    { caso: "no caducaba", dias: null },
  ])(
    "9 y 10 · reembolso y luego saldo a favor ($caso): la parte de saldo conserva su caducidad y el crédito completado no nace vencido",
    async ({ dias }) => {
      const { p } = await pedidoConSaldos([[100, dias]]);
      await pagar(jefa, p.pagoId);
      const [{ id }] = await sql<{ id: string }>(
        `select public._crear_compensacion($1, 'cancelacion_con_pago', '${OPC}', 50, 100) as id`,
        [p.id],
      );
      const registrar = (opcion: "reembolso" | "credito") =>
        jefa.sb.rpc("registrar_eleccion_compensacion", {
          p_id: id,
          p_opcion: opcion,
          p_clabe: opcion === "reembolso" ? CLABE : null,
          p_titular: opcion === "reembolso" ? "Ana Pérez López" : null,
          p_banco: opcion === "reembolso" ? "BBVA" : null,
          p_telefono_coincide: true,
          p_nota: "Por WhatsApp desde el teléfono del pedido",
        });
      const saldo = async () =>
        (
          await sql<{
            id: string;
            monto: string;
            estado: string;
            expira_en: string | null;
          }>(
            `select s.id, s.monto::text as monto, s.estado::text as estado, s.expira_en::text as expira_en
               from public.compensaciones k join public.saldos_a_favor s on s.id = k.saldo_id
              where k.id = $1`,
            [id],
          )
        )[0];

      // 9 · reembolso: lo pagado con saldo vuelve como saldo, con su caducidad.
      expect(
        datos<{ estado: string }>(await registrar("reembolso")).estado,
      ).toBe("por_transferir");
      const s = await saldo();
      expect(s).toMatchObject({
        monto: "100.00",
        estado: "disponible",
        expira_en: dias === null ? null : d200,
      });

      // 10 · la clienta ya lo usó y la fecha pasó; cambia a saldo a favor: lo nuevo no nace vencido.
      await sql(
        `update public.saldos_a_favor
            set estado = 'usado',
                expira_en = case when expira_en is null then null
                                 else (now() at time zone 'America/Mexico_City')::date - 10 end
          where id = $1`,
        [s.id],
      );
      expect(datos<{ estado: string }>(await registrar("credito")).estado).toBe(
        "credito_emitido",
      );
      expect(await saldo()).toEqual({
        id: s.id,
        monto: "50.00",
        estado: "disponible",
        expira_en: dias === null ? null : anio,
      });
    },
  );
});
