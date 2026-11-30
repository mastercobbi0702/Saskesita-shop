/**
 * 3a · Fechas en hora del Centro, días hábiles (A.2), días inhábiles fijos y
 * términos inmutables (A.3). Todo lo que toca datos globales corre en
 * enTransaccion y se deshace. Se SALTA sin Supabase local.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  comoPostgres,
  comoServicio,
  comoUsuario,
  consultaPg,
  enTransaccion,
  errorSql,
} from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const iso = (v: unknown) => new Date(v as string).toISOString();

describe.skipIf(!HAY_DB)("3a · fechas, días hábiles y términos", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let clienta: UsuarioPrueba;

  beforeAll(async () => {
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    clienta = await crearUsuario();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("la semilla trae 11 días fijos por año de 2026 a 2028, con los lunes móviles en lunes", async () => {
    const porAnio = await consultaPg<{ anio: number; n: number; fijos: number }>(
      `select extract(year from fecha)::int as anio, count(*)::int as n, count(*) filter (where fijo)::int as fijos
         from public.dias_inhabiles where fecha between '2026-01-01' and '2028-12-31' and fijo
        group by 1 order by 1`,
    );
    expect(porAnio).toEqual([
      { anio: 2026, n: 11, fijos: 11 },
      { anio: 2027, n: 11, fijos: 11 },
      { anio: 2028, n: 11, fijos: 11 },
    ]);
    const lunes = await consultaPg<{ fecha: string; dow: number }>(
      `select fecha::text, extract(isodow from fecha)::int as dow from public.dias_inhabiles
        where motivo like '%lunes%' order by fecha`,
    );
    expect(lunes).toHaveLength(9);
    expect(lunes.every((l) => l.dow === 1), JSON.stringify(lunes)).toBe(true);
    const [s] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.dias_inhabiles where fecha in ('2026-09-16','2026-11-16','2027-03-25','2028-04-14')",
    );
    expect(s.n).toBe(4);
  });

  it("_fin_de_dia, _fin_de_mes y _vence_contra_entrega", async () => {
    const [r] = await consultaPg<Record<string, unknown>>(
      `select public._fin_de_dia('2026-09-14 10:00-06') as manana,
              public._fin_de_dia('2026-09-14 23:30-06') as noche,
              public._fin_de_mes('2027-02-10')::text as feb_27,
              public._fin_de_mes('2028-02-10')::text as feb_28,
              public._fin_de_mes('2026-12-31')::text as dic,
              public._vence_contra_entrega('2026-11-27 18:00-06') as ce`,
    );
    expect(iso(r.manana)).toBe("2026-09-15T05:59:59.000Z");
    expect(iso(r.noche)).toBe("2026-09-15T05:59:59.000Z");
    expect(r.feb_27).toBe("2027-02-28");
    expect(r.feb_28).toBe("2028-02-29");
    expect(r.dic).toBe("2026-12-31");
    // 72 h corridas, aunque caiga en fin de semana: lunes 30 a las 18:00 del Centro (= 00:00 Z del 1 de dic).
    expect(iso(r.ce)).toBe("2026-12-01T00:00:00.000Z");
  });

  it("días hábiles: el día del hecho no cuenta; brinca fin de semana y el 16 de septiembre", async () => {
    const [r] = await consultaPg<Record<string, unknown>>(
      `select public.dias_habiles_entre('2026-09-14 10:00-06', '2026-09-18 12:00-06') as semana,
              public.dias_habiles_entre('2026-11-27 10:00-06', '2026-11-30 09:00-06') as fin_semana,
              public.dias_habiles_entre('2026-09-14 10:00-06', '2026-09-14 20:00-06') as mismo_dia,
              public._mas_dias_habiles('2026-09-14 10:00-06', 3) as tres,
              public._mas_dias_habiles('2026-11-13 18:00-06', 1) as revolucion,
              public._mas_dias_habiles('2026-09-14 10:00-06', 0) as cero`,
    );
    expect(r.semana).toBe(3); // 15, 17 y 18 (el 16 es festivo)
    expect(r.fin_semana).toBe(1); // solo el lunes 30
    expect(r.mismo_dia).toBe(0);
    expect(iso(r.tres)).toBe("2026-09-19T05:59:59.000Z"); // viernes 18, 23:59:59 del Centro
    expect(iso(r.revolucion)).toBe("2026-11-18T05:59:59.000Z"); // sáb, dom y lunes 16 no cuentan
    expect(iso(r.cero)).toBe("2026-09-15T05:59:59.000Z");
  });

  it("_mas_dias_habiles no se cicla: NULL da NULL; infinito y p_n fuera de rango fallan", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local statement_timeout = '3s'");
      const { rows } = await c.query(
        "select public._mas_dias_habiles(null, 3) as t, public._mas_dias_habiles(null, 3, true) as u",
      );
      expect(rows[0]).toEqual({ t: null, u: null });
      const malos = ["'infinity', 3", "'-infinity', 3", "'2026-09-14 10:00-06', null", "'2026-09-14 10:00-06', -1", "'2026-09-14 10:00-06', 367"];
      for (const args of malos) {
        const e = await errorSql(c, `select public._mas_dias_habiles(${args})`);
        expect(e, args).toMatch(/fuera de rango/);
      }
    });
  });

  it("dias_habiles_entre es del personal: la clienta no lo usa (ni como oráculo de los días de vacaciones)", async () => {
    await enTransaccion(async (c) => {
      const q = "select public.dias_habiles_entre('2026-09-14 10:00-06', '2026-09-18 12:00-06') as n";
      await comoUsuario(c, clienta.userId);
      expect(await errorSql(c, q)).toMatch(/ROL_INSUFICIENTE/);
      for (const u of [aux, jefa]) {
        await comoUsuario(c, u.userId);
        expect((await c.query(q)).rows[0].n).toBe(3);
      }
      await comoServicio(c);
      expect(await errorSql(c, q)).toBeNull();
    });
  });

  it("un día agregado alarga el plazo de la clienta, no el de la tienda (p_solo_fijos)", async () => {
    await enTransaccion(async (c) => {
      await comoUsuario(c, jefa.userId);
      await c.query("select public.agregar_dia_inhabil('2026-09-15', $1)", [`${MARCA}-vacaciones`]);
      await comoPostgres(c);
      const { rows } = await c.query(
        `select public._mas_dias_habiles('2026-09-14 10:00-06', 3) as clienta,
                public._mas_dias_habiles('2026-09-14 10:00-06', 3, true) as tienda,
                public.dias_habiles_entre('2026-09-14 10:00-06', '2026-09-18 12:00-06') as entre,
                public.dias_habiles_entre('2026-09-14 10:00-06', '2026-09-18 12:00-06', true) as entre_fijos`,
      );
      expect(iso(rows[0].clienta)).toBe("2026-09-22T05:59:59.000Z"); // 17, 18 y lunes 21
      expect(iso(rows[0].tienda)).toBe("2026-09-19T05:59:59.000Z");
      expect(rows[0].entre).toBe(2);
      expect(rows[0].entre_fijos).toBe(3);
      const bitacora = await c.query(
        "select accion from public.auditoria_pedidos where tabla = 'dias_inhabiles' and datos_despues ->> 'motivo' = $1",
        [`${MARCA}-vacaciones`],
      );
      expect(bitacora.rows).toEqual([{ accion: "INSERT" }]);
    });
  });

  it("agregar_dia_inhabil: solo la administradora, con motivo, y no pisa un día fijo", async () => {
    await enTransaccion(async (c) => {
      await comoUsuario(c, aux.userId);
      expect(await errorSql(c, "select public.agregar_dia_inhabil('2029-03-07', 'Vacaciones')")).toMatch(
        /ROL_INSUFICIENTE/,
      );
      await comoUsuario(c, jefa.userId);
      expect(await errorSql(c, "select public.agregar_dia_inhabil('2029-03-07', 'x')")).toMatch(/MOTIVO_INVALIDO/);
      expect(await errorSql(c, "select public.agregar_dia_inhabil('2026-09-16', $1)", [`${MARCA}-encima`])).toBeNull();
      await comoPostgres(c);
      const { rows } = await c.query("select motivo, fijo from public.dias_inhabiles where fecha = '2026-09-16'");
      expect(rows[0].fijo).toBe(true);
      expect(rows[0].motivo).not.toContain(MARCA);
    });
  });

  it("los días fijos no se borran ni se editan fuera de una migración (DIA_FIJO_INMUTABLE)", async () => {
    await enTransaccion(async (c) => {
      await comoServicio(c);
      expect(await errorSql(c, "delete from public.dias_inhabiles where fecha = '2026-09-16'")).toMatch(
        /DIA_FIJO_INMUTABLE/,
      );
      expect(
        await errorSql(c, "update public.dias_inhabiles set motivo = 'otro' where fecha = '2026-09-16'"),
      ).toMatch(/DIA_FIJO_INMUTABLE/);
      expect(
        await errorSql(c, "insert into public.dias_inhabiles (fecha, motivo, fijo) values ('2029-03-08', $1, true)", [
          `${MARCA}-fijo`,
        ]),
      ).toMatch(/DIA_FIJO_INMUTABLE/);
      expect(
        await errorSql(c, "insert into public.dias_inhabiles (fecha, motivo) values ('2029-03-09', $1)", [
          `${MARCA}-libre`,
        ]),
      ).toBeNull();
      expect(await errorSql(c, "delete from public.dias_inhabiles where fecha = '2029-03-09'")).toBeNull();
    });
  });

  it("publicar_terminos guarda el texto con su sha256; las versiones son inmutables y crecientes", async () => {
    await enTransaccion(async (c) => {
      const texto = "Términos de prueba de la fase 3.";
      await comoUsuario(c, aux.userId);
      expect(
        await errorSql(c, "select public.publicar_terminos('900.0', $1, true)", [texto]),
      ).toMatch(/ROL_INSUFICIENTE/);
      await comoUsuario(c, jefa.userId);
      const { rows } = await c.query("select public.publicar_terminos('900.0', $1, true) as r", [texto]);
      expect(rows[0].r).toMatchObject({
        ok: true,
        version: "900.0",
        sha256: createHash("sha256").update(texto).digest("hex"),
      });
      for (const [v, t] of [
        ["900.0", texto],
        ["899.9", texto],
        ["901", texto],
        ["901.0", "  "],
      ]) {
        expect(await errorSql(c, "select public.publicar_terminos($1, $2, false)", [v, t]), v).toMatch(
          /VERSION_INVALIDA/,
        );
      }
      await c.query("select public.publicar_terminos('900.1', 'Términos 900.1', false)");
      await comoPostgres(c);
      expect(await errorSql(c, "update public.terminos_versiones set texto = 'x' where version = '900.0'")).toMatch(
        /TERMINOS_INMUTABLES/,
      );
      expect(await errorSql(c, "delete from public.terminos_versiones where version = '900.0'")).toMatch(
        /TERMINOS_INMUTABLES/,
      );
      const r = await c.query(
        `select public.obtener_terminos() as vigente, public.obtener_terminos('900.0') as vieja,
                public.obtener_terminos('9.9') as nada,
                public.obtener_config_publica() ->> 'terminos_version_vigente' as config`,
      );
      expect(r.rows[0].vigente).toMatchObject({ version: "900.1", incluye_pena_l2: false, texto: "Términos 900.1" });
      expect(r.rows[0].vieja).toMatchObject({ version: "900.0", incluye_pena_l2: true, texto });
      expect(r.rows[0].nada).toBeNull();
      expect(r.rows[0].config).toBe("900.1");
    });
  });

  it("la versión tiene tope de 6 dígitos por parte: un número enorme no rompe el orden (::int[])", async () => {
    await enTransaccion(async (c) => {
      await comoUsuario(c, jefa.userId);
      for (const v of ["1000000.0", "1.1000000", "99999999999.0"]) {
        expect(await errorSql(c, "select public.publicar_terminos($1, 'Términos', false)", [v]), v).toMatch(
          /VERSION_INVALIDA/,
        );
      }
      await comoPostgres(c);
      expect(
        await errorSql(
          c,
          "insert into public.terminos_versiones (version, texto, sha256, incluye_pena_l2) values ('99999999999.0', 'x', repeat('0', 64), false)",
        ),
      ).toMatch(/chk_terminos_version/);
      await comoUsuario(c, jefa.userId);
      expect(await errorSql(c, "select public.publicar_terminos('999999.999999', 'Términos', false)")).toBeNull();
      await comoPostgres(c);
      const { rows } = await c.query("select public.obtener_config_publica() ->> 'terminos_version_vigente' as v");
      expect(rows[0].v).toBe("999999.999999");
    });
  });

  it("obtener_terminos es pública (anon)", async () => {
    const { data, error } = await anonimo().rpc("obtener_terminos", { p_version: "0.0" });
    expect(error, error?.message).toBeNull();
    expect(data).toBeNull();
  });
});
