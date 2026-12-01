/**
 * 3e · Códigos de 6 dígitos para «Cancelar mi compra» y para confirmar una
 * compensación. Los genera la BD, caducan a los 15 min, se invalidan al pedir
 * otro, admiten 3 por hora y 5 intentos fallidos.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { codigoDe, datos, pedir, sql } from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();

describe.skipIf(!HAY_DB)("Códigos de 3e (0036 §E1)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  async function pedirCodigo(numero: string, token: string | null) {
    return DB.rpc("solicitar_codigo_cancelacion", {
      p_numero: numero,
      p_token: token,
      p_auth_uid: null,
    });
  }

  it("genera 6 dígitos para el correo del pedido y guarda solo el hash", async () => {
    const p = await pedir();
    const r = datos<{ enviar: boolean; para: string; codigo: string; codigo_id: string }>(
      await pedirCodigo(p.numero, p.token),
    );
    expect(r.enviar).toBe(true);
    expect(r.codigo).toMatch(/^\d{6}$/);
    expect(r.para).toMatch(/@saskesita\.test$/);
    const [fila] = await sql<{ proposito: string; minutos: number; en_claro: boolean }>(
      `select proposito,
              round(extract(epoch from (expira_en - creado_en)) / 60)::int as minutos,
              position($2::bytea in codigo_hash) > 0 as en_claro
         from public.codigos_acceso where id = $1`,
      [r.codigo_id, Buffer.from(r.codigo)],
    );
    expect(fila).toEqual({ proposito: "cancelar_compra", minutos: 15, en_claro: false });
  });

  it("sin acceso responde SIN_ACCESO", async () => {
    const p = await pedir();
    const r = await pedirCodigo(p.numero, "skp_token_que_no_existe");
    expect(codigoDe(r)).toBe("SIN_ACCESO");
  });

  it("pedir otro invalida el anterior y el cuarto en una hora responde DEMASIADOS_INTENTOS", async () => {
    const p = await pedir();
    const a = datos<{ codigo_id: string }>(await pedirCodigo(p.numero, p.token));
    datos(await pedirCodigo(p.numero, p.token));
    datos(await pedirCodigo(p.numero, p.token));
    const [viejo] = await sql<{ invalidado: boolean }>(
      "select invalidado_en is not null as invalidado from public.codigos_acceso where id = $1",
      [a.codigo_id],
    );
    expect(viejo.invalidado).toBe(true);
    expect(codigoDe(await pedirCodigo(p.numero, p.token))).toBe("DEMASIADOS_INTENTOS");
  });

  it("canjear: acierta una sola vez, cuenta fallos y al 5.º lo invalida", async () => {
    const p = await pedir();
    const r = datos<{ codigo: string; codigo_id: string }>(await pedirCodigo(p.numero, p.token));
    const canjear = async (codigo: string) =>
      (
        await sql<{ t: string | null }>(
          "select public._canjear_codigo_pedido($1, 'cancelar_compra', $2, null) as t",
          [p.id, codigo],
        )
      )[0].t;

    expect(await canjear("000000" === r.codigo ? "111111" : "000000")).toBeNull();
    expect(await canjear(r.codigo)).not.toBeNull();
    expect(await canjear(r.codigo), "un solo uso").toBeNull();

    const s = datos<{ codigo: string; codigo_id: string }>(await pedirCodigo(p.numero, p.token));
    const malo = s.codigo === "999999" ? "888888" : "999999";
    for (let i = 0; i < 5; i++) expect(await canjear(malo)).toBeNull();
    expect(await canjear(s.codigo), "invalidado tras 5 fallos").toBeNull();
  });

  it("canjear devuelve el creado_en del código (hora del aviso, COH-11) y no lanza con un código nulo", async () => {
    const p = await pedir();
    const r = datos<{ codigo: string; codigo_id: string }>(await pedirCodigo(p.numero, p.token));
    await sql("update public.codigos_acceso set creado_en = now() - interval '10 minutes' where id = $1", [
      r.codigo_id,
    ]);
    const canjear = (codigo: string | null) =>
      sql<{ t: Date | null; c: Date }>(
        `select public._canjear_codigo_pedido($1, 'cancelar_compra', $2, null) as t,
                (select creado_en from public.codigos_acceso where id = $3) as c`,
        [p.id, codigo, r.codigo_id],
      ).then((f) => f[0]);

    expect((await canjear(null)).t, "nulo: falla sin raise").toBeNull();
    const ok = await canjear(` ${r.codigo} `);
    expect(ok.t, "devuelve la hora de la solicitud, no now()").not.toBeNull();
    expect(ok.t!.getTime()).toBe(ok.c.getTime());
    expect(Date.now() - ok.t!.getTime()).toBeGreaterThan(9 * 60_000);
  });

  it("un código recién emitido lleva creado_en = hora de la solicitud (COH-11, reloj de la BD)", async () => {
    const p = await pedir();
    const reloj = async () => (await sql<{ t: Date }>("select clock_timestamp() as t"))[0].t.getTime();
    const antes = await reloj();
    const r = datos<{ codigo_id: string }>(await pedirCodigo(p.numero, p.token));
    const despues = await reloj();
    const [f] = await sql<{ c: Date }>("select creado_en as c from public.codigos_acceso where id = $1", [
      r.codigo_id,
    ]);
    expect(f.c.getTime()).toBeGreaterThanOrEqual(antes);
    expect(f.c.getTime()).toBeLessThanOrEqual(despues);
  });

  it("un código vencido no sirve y uno con otro contexto tampoco", async () => {
    const p = await pedir();
    const r = datos<{ codigo: string; codigo_id: string }>(await pedirCodigo(p.numero, p.token));
    await sql("update public.codigos_acceso set expira_en = now() - interval '1 second' where id = $1", [
      r.codigo_id,
    ]);
    const [v] = await sql<{ t: string | null }>(
      "select public._canjear_codigo_pedido($1, 'cancelar_compra', $2, null) as t",
      [p.id, r.codigo],
    );
    expect(v.t).toBeNull();

    const [c] = await sql<{ r: { codigo: string } }>(
      "select public._emitir_codigo_pedido($1, 'confirmar_compensacion', public._hash('contexto A')) as r",
      [p.id],
    );
    const [otro] = await sql<{ t: string | null }>(
      "select public._canjear_codigo_pedido($1, 'confirmar_compensacion', $2, public._hash('contexto B')) as t",
      [p.id, c.r.codigo],
    );
    expect(otro.t).toBeNull();
  });

  it("_opciones_devolucion: efectivo solo en contra entrega pagada en efectivo", async () => {
    const t = await pedir();
    const [r] = await sql<{ o: string[] }>("select public._opciones_devolucion($1) as o", [t.id]);
    expect(r.o).toEqual(["reembolso", "credito"]);
  });

  it("_opciones_devolucion: la contra entrega cobrada en efectivo suma «efectivo»", async () => {
    const t = await pedir([{ precio: 300 }], { metodo: "contra_entrega" });
    const opciones = async () =>
      (await sql<{ o: string[] }>("select public._opciones_devolucion($1) as o", [t.id]))[0].o;
    expect(await opciones(), "sin cobrar").toEqual(["reembolso", "credito"]);
    datos(await jefa.sb.rpc("registrar_pago_contra_entrega", { p_pedido_id: t.id }));
    expect(await opciones(), "cobrada").toEqual(["efectivo", "reembolso", "credito"]);
  });

  it("_devolver_hasta: 5.º día hábil a las 23:59:59 (Centro); sin entrega, null", async () => {
    const [r] = await sql<{ h: string | null; n: string | null }>(
      `select to_char(public._devolver_hasta('2026-09-14 12:00-06') at time zone 'America/Mexico_City',
                      'YYYY-MM-DD HH24:MI:SS') as h,
              public._devolver_hasta(null)::text as n`,
    );
    expect(r).toEqual({ h: "2026-09-22 23:59:59", n: null });
  });

  it("_bloquear_pedido devuelve el pedido, o una fila toda en null si no existe", async () => {
    const p = await pedir();
    const [ok] = await sql<{ id: string; numero: string }>(
      "select id, numero from public._bloquear_pedido($1)",
      [p.id],
    );
    expect(ok).toEqual({ id: p.id, numero: p.numero });
    const [nada] = await sql<{ id: string | null }>(
      "select id from public._bloquear_pedido('00000000-0000-0000-0000-000000000000')",
    );
    expect(nada.id).toBeNull();
  });
});
