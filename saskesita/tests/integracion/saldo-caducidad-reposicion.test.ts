/**
 * B2 · D/H03 (inv:postventa/F8/7) · Saldo a favor: qué fila consume cada
 * pedido y con qué caducidad, para reponerlo después a esa misma fila.
 *
 * - T2: crear_pedido anota en `saldo_consumos` cada saldo que consume, con la
 *   copia de su `expira_en`, en el orden en que lo gasta (`expira_en nulls
 *   last`, 0040:396-398). La suma de las filas es `pedidos.saldo_aplicado`.
 *
 * Los pedidos van por contra entrega (CP 39300, sin envío) para que el total
 * sea justo el precio. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { darSaldo, pedir, sql } from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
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
