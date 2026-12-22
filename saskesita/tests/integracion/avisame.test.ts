/**
 * Fase 4 · «Avísame» en la BD (Sección 3 §7): alta solo de servidor, disparo
 * cuando el disponible pasa de ≤ 0 a > 0, un aviso vivo por persona, 48 h,
 * premisa «sigue comprable» (en preventas, con cierre y cupo de la fase 5 solo
 * si existen), render con el correo de la clienta, «avisada» al salir el
 * correo, baja con token y demanda para el panel. Lo global va en
 * transacciones que se deshacen; la siembra lleva la MARCA.
 */
import { Client as PgClient, type Client } from "pg";
import { DB_URL } from "../helpers/limpieza";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  comoPostgres,
  comoServicio,
  comoUsuario,
  consultaPg,
  crearPedidoPrueba,
  enTransaccion,
  errorSql,
} from "../helpers/pedido-confiable";
import { entregar, enviar, pagar } from "../helpers/compensaciones";
import { crearVariante, inventarioDe, limpiarTodo } from "../helpers/siembra";

const correo = (n: string) => `${MARCA}-avisame-${n}@saskesita.test`;

async function suscribir(c: Client, tipo: string, objetivo: string, email: string): Promise<string> {
  await comoServicio(c);
  const r = await c.query<{ r: string }>("select public.suscribir_avisame($1, $2::uuid, $3) as r", [
    tipo,
    objetivo,
    email,
  ]);
  await comoPostgres(c);
  return r.rows[0].r;
}

/** Enciende o apaga la fase 3 dentro de la transacción (se deshace al final). */
async function fijarActivo(c: Client, activo: boolean): Promise<void> {
  await c.query(
    "update public.configuracion set valor = jsonb_set(valor, '{activo}', to_jsonb($1::boolean)) where clave = 'pedido_confiable'",
    [activo],
  );
}

async function idDe(c: Client, email: string): Promise<string> {
  return (await c.query<{ id: string }>("select id from public.avisame where email = $1", [email])).rows[0].id;
}

interface Aviso {
  id: string;
  clave_idem: string;
  caduca_en: Date;
  descartado_en: Date | null;
  ultimo_error: string | null;
  datos: Record<string, unknown>;
}
async function avisosDe(c: Client, avisameId: string): Promise<Aviso[]> {
  return (
    await c.query<Aviso>(
      `select id, clave_idem, caduca_en, descartado_en, ultimo_error, datos from public.avisos
        where tipo = 'avisame_disponible' and datos->>'avisame_id' = $1 order by id`,
      [avisameId],
    )
  ).rows;
}

const ponerStock = (c: Client, varianteId: string, n: number) =>
  c.query("update public.inventario set stock_actual = $2 where variante_id = $1", [varianteId, n]);

describe.skipIf(!credencialesPresentes())("Integración · Avísame (0039)", () => {
  let agotada = "";
  let conPiezas = "";
  let preventa = "";
  let contado = "";
  /** ¿Ya está en la base local la migración de la fase 5 (cierre y cupo de las preventas)? */
  let conFase5 = false;

  beforeAll(async () => {
    conFase5 = (
      await consultaPg<{ r: boolean }>("select to_regprocedure('public.preventa_resumen(uuid[])') is not null as r")
    )[0].r;
    const a = await crearVariante({ precio: 300, stock: 0 });
    agotada = a.varianteId;
    contado = a.productoId;
    conPiezas = (await crearVariante({ precio: 300, stock: 4 })).varianteId;
    preventa = (await crearVariante({ precio: 900, esPreventa: true })).productoId;
  });
  afterAll(async () => {
    await limpiarTodo();
  });

  it("alta: valida correo, objetivo y tipo; no duplica y responde igual", async () => {
    await enTransaccion(async (c) => {
      expect(await suscribir(c, "reposicion", agotada, "no-es-correo")).toBe("invalido");
      expect(await suscribir(c, "reposicion", "00000000-0000-4000-8000-000000000000", correo("a"))).toBe(
        "no_disponible",
      );
      expect(await suscribir(c, "inventado", agotada, correo("a"))).toBe("tipo_invalido");
      expect(await suscribir(c, "reposicion", agotada, `  ${correo("a").toUpperCase()} `)).toBe("ok");
      expect(await suscribir(c, "reposicion", agotada, correo("a"))).toBe("ok");
      const filas = await c.query("select email from public.avisame where email = $1", [correo("a")]);
      expect(filas.rowCount).toBe(1);
    });
  });

  it("con piezas responde «disponible» y no apunta a nadie", async () => {
    await enTransaccion(async (c) => {
      expect(await suscribir(c, "reposicion", conPiezas, correo("b"))).toBe("disponible");
      expect((await c.query("select 1 from public.avisame where email = $1", [correo("b")])).rowCount).toBe(0);
    });
  });

  it("preventa: lugar y reapertura solo en productos de preventa", async () => {
    await enTransaccion(async (c) => {
      expect(await suscribir(c, "preventa_lugar", preventa, correo("c"))).toBe("ok");
      expect(await suscribir(c, "preventa_reabre", preventa, correo("c"))).toBe("ok");
      expect(await suscribir(c, "preventa_lugar", contado, correo("c"))).toBe("no_disponible");
      expect(await suscribir(c, "reposicion", preventa, correo("c"))).toBe("no_disponible");
    });
  });

  it("preventa sin la fase 5: no hay cierre ni cupo que revisar, así que no se manda nada (S22)", async (ctx) => {
    if (conFase5) ctx.skip();
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await suscribir(c, "preventa_lugar", preventa, correo("c2"));
      const id = await idDe(c, correo("c2"));
      const disparo = await c.query<{ n: number }>("select public._disparar_avisame_preventa($1::uuid) as n", [
        preventa,
      ]);
      expect(disparo.rows[0].n).toBe(0);
      expect(await avisosDe(c, id)).toEqual([]);
    });
  });

  // Se activa sola cuando la migración de la fase 5 está en la base local (la fase 5 corre este archivo).
  it("con la fase 5: avisa una vez si la preventa sigue abierta y nada si ya cerró (contrato con la fase 5)", async (ctx) => {
    if (!conFase5) ctx.skip();
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await suscribir(c, "preventa_lugar", preventa, correo("c3"));
      await suscribir(c, "preventa_reabre", preventa, correo("c4"));
      const lugar = await idDe(c, correo("c3"));
      const reabre = await idDe(c, correo("c4"));
      const disparo = () => c.query("select public._disparar_avisame_preventa($1::uuid)", [preventa]);
      // El trigger de la fase 5 ya dispara el gancho al mover el cierre; el disparo explícito no debe duplicar.
      const cierre = (cuando: Date) =>
        c.query("update public.productos set preventa_cierre_en = $2::timestamptz where id = $1", [
          preventa,
          cuando.toISOString(),
        ]);

      // Cerrada (también «cierra antes»): ni «lugar» ni «reabre» reciben nada.
      await cierre(new Date(Date.now() - 3_600_000));
      await disparo();
      expect(await avisosDe(c, lugar)).toEqual([]);
      expect(await avisosDe(c, reabre)).toEqual([]);

      // Abierta: un aviso por persona, y disparar otra vez no lo duplica.
      await cierre(new Date(Date.now() + 86_400_000));
      await disparo();
      await disparo();
      expect(await avisosDe(c, lugar)).toHaveLength(1);
      expect(await avisosDe(c, reabre)).toHaveLength(1);
    });
  });

  it("el disponible sube de 0: un aviso por persona, que caduca a las 48 h", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await suscribir(c, "reposicion", agotada, correo("d"));
      const id = await idDe(c, correo("d"));
      await ponerStock(c, agotada, 2);
      const [aviso, ...otros] = await avisosDe(c, id);
      expect(otros).toEqual([]);
      expect(aviso.descartado_en).toBeNull();
      expect(aviso.datos).toEqual({ avisame_id: id });
      expect(aviso.clave_idem).toMatch(new RegExp(`^avisame:${id}:\\d+$`));
      const horas = (aviso.caduca_en.getTime() - Date.now()) / 3_600_000;
      expect(horas).toBeGreaterThan(47.9);
      expect(horas).toBeLessThanOrEqual(48);
      // Sube otra vez sin pasar por 0, o baja a 0 y vuelve a subir con el aviso vivo: no duplica.
      await ponerStock(c, agotada, 5);
      await ponerStock(c, agotada, 0);
      await ponerStock(c, agotada, 1);
      expect(await avisosDe(c, id)).toHaveLength(1);
    });
  });

  it("si la tienda se apaga después del alta, el aviso nace descartado y se reintenta en la siguiente subida", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await suscribir(c, "reposicion", agotada, correo("e"));
      const id = await idDe(c, correo("e"));
      await fijarActivo(c, false);
      await ponerStock(c, agotada, 1);
      expect((await avisosDe(c, id))[0].ultimo_error).toBe("inactivo");
      await ponerStock(c, agotada, 0);
      // Un aviso descartado no cuenta como encolado (lo usa _disparar_avisame_preventa para contar).
      const directo = await c.query<{ r: string | null }>("select public._avisame_encolar($1::uuid) as r", [id]);
      expect(directo.rows[0].r).toBeNull();
      expect(await avisosDe(c, id)).toHaveLength(2);
      // Encendida otra vez, la siguiente subida crea un aviso vivo nuevo (clave distinta en la misma transacción).
      await fijarActivo(c, true);
      await ponerStock(c, agotada, 1);
      const avisos = await avisosDe(c, id);
      expect(avisos).toHaveLength(3);
      expect(new Set(avisos.map((a) => a.clave_idem)).size).toBe(3);
      expect(avisos[2].descartado_en).toBeNull();
    });
  });

  it("premisa y render: sigue comprable, correo de la clienta y sin datos personales en `datos`", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await suscribir(c, "reposicion", agotada, correo("f"));
      const id = await idDe(c, correo("f"));
      await ponerStock(c, agotada, 3);
      const [aviso] = await avisosDe(c, id);
      const r = await c.query<{
        premisa: boolean;
        render: {
          para: string[];
          tienda: { whatsapp: string | null };
          pedido: unknown;
          datos: Record<string, string>;
        };
      }>(
        "select public._premisa_aviso(a) as premisa, public._render_aviso(a) as render from public.avisos a where a.id = $1",
        [aviso.id],
      );
      expect(r.rows[0].premisa).toBe(true);
      const render = r.rows[0].render;
      expect(render.para).toEqual([correo("f")]);
      expect(render.tienda.whatsapp).toBeNull();
      expect(render.pedido).toBeNull();
      expect(render.datos).toMatchObject({ avisame_id: id, tipo_avisame: "reposicion", variante: "U · Rosa" });
      expect(render.datos.producto).toContain(MARCA);
      expect(render.datos.slug).toMatch(new RegExp(`^${MARCA}-p`));
      expect(render.datos.baja_token).toMatch(/^[0-9a-f-]{36}$/);
      expect(JSON.stringify(aviso.datos)).not.toContain("@");
      // Se vendió antes de salir el correo: la premisa se rompe.
      await ponerStock(c, agotada, 0);
      const despues = await c.query<{ premisa: boolean }>(
        "select public._premisa_aviso(a) as premisa from public.avisos a where a.id = $1",
        [aviso.id],
      );
      expect(despues.rows[0].premisa).toBe(false);
    });
  });

  it("al salir el correo queda avisada y ya no se le vuelve a escribir", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await suscribir(c, "reposicion", agotada, correo("g"));
      const id = await idDe(c, correo("g"));
      await ponerStock(c, agotada, 1);
      const [aviso] = await avisosDe(c, id);
      await comoServicio(c);
      await c.query("select public.marcar_aviso($1, 'ok')", [aviso.id]);
      await comoPostgres(c);
      const fila = await c.query<{ avisado_en: Date | null }>("select avisado_en from public.avisame where id = $1", [id]);
      expect(fila.rows[0].avisado_en).not.toBeNull();
      await ponerStock(c, agotada, 0);
      await ponerStock(c, agotada, 2);
      expect(await avisosDe(c, id)).toHaveLength(1);
      // Ya avisada, puede volver a apuntarse (otra fila pendiente).
      expect(await suscribir(c, "reposicion", agotada, correo("g"))).toBe("disponible");
    });
  });

  it("baja: borra la suscripción con su token; un token desconocido no hace nada", async () => {
    await enTransaccion(async (c) => {
      await suscribir(c, "reposicion", agotada, correo("h"));
      const token = (
        await c.query<{ baja_token: string }>("select baja_token from public.avisame where email = $1", [correo("h")])
      ).rows[0].baja_token;
      await comoServicio(c);
      expect((await c.query<{ r: boolean }>("select public.baja_avisame($1::uuid) as r", [token])).rows[0].r).toBe(true);
      expect((await c.query<{ r: boolean }>("select public.baja_avisame($1::uuid) as r", [token])).rows[0].r).toBe(false);
      await comoPostgres(c);
      expect((await c.query("select 1 from public.avisame where email = $1", [correo("h")])).rowCount).toBe(0);
    });
  });

  describe("demanda para el panel", () => {
    let almacen: UsuarioPrueba;
    let auxiliar: UsuarioPrueba;
    let clienta: UsuarioPrueba;
    beforeAll(async () => {
      almacen = await crearAdmin("almacen");
      auxiliar = await crearAdmin("auxiliar");
      clienta = await crearUsuario();
    });

    it("la ve el personal de inventario, con cuántas esperan y cuántas faltan de avisar", async () => {
      await enTransaccion(async (c) => {
        await suscribir(c, "reposicion", agotada, correo("i1"));
        await suscribir(c, "reposicion", agotada, correo("i2"));
        await comoUsuario(c, almacen.userId);
        const r = await c.query<{ objetivo_id: string; en_espera: string; sin_avisar: string; disponible: number }>(
          "select * from public.demanda_avisame() where objetivo_id = $1",
          [agotada],
        );
        expect(r.rows[0]).toMatchObject({ en_espera: "2", sin_avisar: "2", disponible: 0 });
      });
    });

    it("la auxiliar y la clienta no", async () => {
      await enTransaccion(async (c) => {
        for (const u of [auxiliar, clienta]) {
          await comoUsuario(c, u.userId);
          expect(await errorSql(c, "select * from public.demanda_avisame()")).toMatch(/ROL_INSUFICIENTE/);
          await comoPostgres(c);
        }
      });
    });
  });

  // B5 T5 · bug:avisame-reactivar (D7, 0049 «Avísame»): el aviso solo se encola cuando la
  // pieza se puede comprar, y también al reactivar el producto o la variante.
  describe("B5 T5 · reactivar el producto o la variante (0049)", () => {
    let jefa: UsuarioPrueba;
    beforeAll(async () => {
      jefa = await crearAdmin();
    });

    /** Repone como lo hace la dueña en Inventario: `ajustar_inventario` con su sesión. */
    async function reponer(c: Client, varianteId: string, piezas: number): Promise<void> {
      await comoUsuario(c, jefa.userId);
      await c.query("select public.ajustar_inventario($1::uuid, $2, 'reabasto', 'Reposición de prueba B5 T5')", [
        varianteId,
        piezas,
      ]);
      await comoPostgres(c);
    }
    const estadoProducto = (c: Client, productoId: string, estado: "activo" | "inactivo") =>
      c.query("update public.productos set estado = $2 where id = $1", [productoId, estado]);
    const vivos = async (c: Client, avisameId: string) =>
      (await avisosDe(c, avisameId)).filter((a) => a.descartado_en === null);
    const avisadoEn = async (c: Client, avisameId: string) =>
      (await c.query<{ avisado_en: Date | null }>("select avisado_en from public.avisame where id = $1", [avisameId]))
        .rows[0].avisado_en;

    it("reponer con el producto inactivo no gasta el aviso; reactivarlo sí avisa", async () => {
      await enTransaccion(async (c) => {
        await fijarActivo(c, true);
        expect(await suscribir(c, "reposicion", agotada, correo("t5a"))).toBe("ok");
        const id = await idDe(c, correo("t5a"));
        await estadoProducto(c, contado, "inactivo");
        await reponer(c, agotada, 2);
        expect(await avisosDe(c, id)).toEqual([]);

        await estadoProducto(c, contado, "activo");
        expect(await avisosDe(c, id)).toHaveLength(1);
        expect(await vivos(c, id)).toHaveLength(1);
        expect(await avisadoEn(c, id)).toBeNull();
      });
    });

    it("reactivar la variante avisa", async () => {
      await enTransaccion(async (c) => {
        await fijarActivo(c, true);
        expect(await suscribir(c, "reposicion", agotada, correo("t5b"))).toBe("ok");
        const id = await idDe(c, correo("t5b"));
        await c.query("update public.variantes set activo = false where id = $1", [agotada]);
        await reponer(c, agotada, 2);
        expect(await avisosDe(c, id)).toEqual([]);

        await c.query("update public.variantes set activo = true where id = $1", [agotada]);
        expect(await avisosDe(c, id)).toHaveLength(1);
        expect(await vivos(c, id)).toHaveLength(1);
        expect(await avisadoEn(c, id)).toBeNull();
      });
    });

    it("reactivar sin piezas no avisa", async () => {
      await enTransaccion(async (c) => {
        await fijarActivo(c, true);
        expect(await suscribir(c, "reposicion", agotada, correo("t5c"))).toBe("ok");
        const id = await idDe(c, correo("t5c"));
        await estadoProducto(c, contado, "inactivo");
        await estadoProducto(c, contado, "activo");
        await c.query("update public.variantes set activo = false where id = $1", [agotada]);
        await c.query("update public.variantes set activo = true where id = $1", [agotada]);
        expect(await avisosDe(c, id)).toEqual([]);
      });
    });

    it("no duplica: con un aviso vivo, apagar y volver a activar no crea otro", async () => {
      await enTransaccion(async (c) => {
        await fijarActivo(c, true);
        expect(await suscribir(c, "reposicion", agotada, correo("t5d"))).toBe("ok");
        const id = await idDe(c, correo("t5d"));
        await reponer(c, agotada, 2);
        expect(await vivos(c, id)).toHaveLength(1);

        await estadoProducto(c, contado, "inactivo");
        await estadoProducto(c, contado, "activo");
        await c.query("update public.variantes set activo = false where id = $1", [agotada]);
        await c.query("update public.variantes set activo = true where id = $1", [agotada]);
        expect(await avisosDe(c, id)).toHaveLength(1);
        expect(await vivos(c, id)).toHaveLength(1);
      });
    });

    it("de existencia a preventa y de vuelta: en preventa no avisa; al volver a existencia, un aviso vivo", async () => {
      await enTransaccion(async (c) => {
        await fijarActivo(c, true);
        expect(await suscribir(c, "reposicion", agotada, correo("t5f"))).toBe("ok");
        const id = await idDe(c, correo("t5f"));

        // Activo y en preventa: las piezas que llegan no se compran de existencia.
        await c.query(
          `update public.productos set es_preventa = true, anticipo_pct = 50,
                  fecha_estimada_llegada = current_date + 60
            where id = $1`,
          [contado],
        );
        await reponer(c, agotada, 2);
        expect(await avisosDe(c, id)).toEqual([]);

        // De vuelta a existencia, con las piezas ya en el inventario: un aviso, vivo.
        await c.query(
          `update public.productos set es_preventa = false, anticipo_pct = null, fecha_estimada_llegada = null
            where id = $1`,
          [contado],
        );
        expect(await avisosDe(c, id)).toHaveLength(1);
        expect(await vivos(c, id)).toHaveLength(1);
        expect(await avisadoEn(c, id)).toBeNull();
      });
    });

    it("de borrador a activo con piezas avisa una vez", async () => {
      await enTransaccion(async (c) => {
        await fijarActivo(c, true);
        expect(await suscribir(c, "reposicion", agotada, correo("t5g"))).toBe("ok");
        const id = await idDe(c, correo("t5g"));
        await c.query("update public.productos set estado = 'borrador' where id = $1", [contado]);
        await reponer(c, agotada, 2);
        expect(await avisosDe(c, id)).toEqual([]);

        await estadoProducto(c, contado, "activo");
        expect(await avisosDe(c, id)).toHaveLength(1);
        expect(await vivos(c, id)).toHaveLength(1);
        expect(await avisadoEn(c, id)).toBeNull();
      });
    });

    it("preventa reactivada avisa a quien esperaba lugar", async () => {
      await enTransaccion(async (c) => {
        await fijarActivo(c, true);
        expect(await suscribir(c, "preventa_reabre", preventa, correo("t5e"))).toBe("ok");
        const id = await idDe(c, correo("t5e"));
        await estadoProducto(c, preventa, "inactivo");
        // Cupo disponible y sin cierre; mover el cupo con el producto inactivo no avisa (no se puede apartar).
        await c.query(
          "update public.productos set preventa_cupo = 5, preventa_cierre_en = null where id = $1",
          [preventa],
        );
        expect(await avisosDe(c, id)).toEqual([]);

        await estadoProducto(c, preventa, "activo");
        expect(await avisosDe(c, id)).toHaveLength(1);
        expect(await vivos(c, id)).toHaveLength(1);
        expect(await avisadoEn(c, id)).toBeNull();
      });
    });

    it("los disparos son internos: nadie los ejecuta por la API (R3)", async () => {
      const filas = await consultaPg<{ firma: string; definer: boolean; config: string[]; alguien: boolean }>(
        `select p.proname::text as firma, p.prosecdef as definer, p.proconfig as config,
                has_function_privilege('anon', p.oid, 'execute')
                  or has_function_privilege('authenticated', p.oid, 'execute')
                  or has_function_privilege('service_role', p.oid, 'execute') as alguien
           from pg_proc p
          where p.oid = any (array['public._avisame_por_inventario()', 'public._avisame_por_producto()',
                                   'public._avisame_por_variante()']::regprocedure[])
          order by 1`,
      );
      expect(filas).toEqual(
        ["_avisame_por_inventario", "_avisame_por_producto", "_avisame_por_variante"].map((firma) => ({
          firma,
          definer: true,
          config: ['search_path=""'],
          alguien: false,
        })),
      );
    });
  });

  // B5-bis T15 (5): si la reactivación del producto y la reposición van en dos transacciones a la
  // vez, ninguno de los dos disparos ve la pieza comprable y nadie encola. El cron de avisos
  // (disparar_avisos, cada 5 minutos) barre las suscripciones sin avisar que ya se pueden comprar y
  // no tienen un aviso vivo. Lo global va en una transacción que se deshace.
  describe("B5-bis T15 · el cron de avisos barre «Avísame» (carrera de dos disparos)", () => {
    const vivos = async (c: Client, avisameId: string) =>
      (await avisosDe(c, avisameId)).filter((a) => a.descartado_en === null);
    /** Pone piezas sin que corra ningún disparo, como si la carrera los hubiera perdido. */
    async function reponerSinDisparo(c: Client, varianteId: string, n: number): Promise<void> {
      await c.query("set local session_replication_role = replica");
      await ponerStock(c, varianteId, n);
      await c.query("set local session_replication_role = origin");
    }
    const cronDeAvisos = (c: Client) => c.query("select public.disparar_avisos()");
    async function preparar(c: Client): Promise<void> {
      await fijarActivo(c, true);
      await c.query(
        "update public.configuracion set valor = jsonb_set(coalesce(valor, '{}'::jsonb), '{pausado}', 'false') where clave = 'avisos'",
      );
    }

    it("encola el aviso que nadie encoló, una sola vez (idempotente)", async () => {
      await enTransaccion(async (c) => {
        await preparar(c);
        expect(await suscribir(c, "reposicion", agotada, correo("t15a"))).toBe("ok");
        const id = await idDe(c, correo("t15a"));
        await reponerSinDisparo(c, agotada, 2);
        expect(await avisosDe(c, id), "la carrera: ningún disparo encoló").toEqual([]);

        await cronDeAvisos(c);
        expect(await vivos(c, id)).toHaveLength(1);
        await cronDeAvisos(c);
        await cronDeAvisos(c);
        expect(await avisosDe(c, id), "no duplica").toHaveLength(1);
      });
    });

    it("no encola si la pieza no se puede comprar ni con la tienda apagada (no deja avisos descartados)", async () => {
      await enTransaccion(async (c) => {
        await preparar(c);
        expect(await suscribir(c, "reposicion", agotada, correo("t15b"))).toBe("ok");
        const id = await idDe(c, correo("t15b"));
        await cronDeAvisos(c);
        expect(await avisosDe(c, id), "sin piezas").toEqual([]);

        await reponerSinDisparo(c, agotada, 2);
        await fijarActivo(c, false);
        await cronDeAvisos(c);
        await cronDeAvisos(c);
        expect(await avisosDe(c, id), "tienda apagada: ni siquiera nace descartado").toEqual([]);

        await fijarActivo(c, true);
        await cronDeAvisos(c);
        expect(await vivos(c, id), "al encender, sí").toHaveLength(1);
      });
    });

    it("si el barrido falla, los demás avisos se siguen despachando y queda la incidencia", async () => {
      await enTransaccion(async (c) => {
        await preparar(c);
        expect(await suscribir(c, "reposicion", agotada, correo("t15e"))).toBe("ok");
        await reponerSinDisparo(c, agotada, 2);
        // Un fallo dentro del barrido (dentro de la transacción que se deshace).
        await c.query("set local lock_timeout = '5s'");
        await c.query(
          `create or replace function public._avisame_comprable(p_a public.avisame) returns boolean
             language plpgsql stable security definer set search_path = '' as $f$
           begin raise exception 'FALLO_DE_PRUEBA_T15'; end $f$`,
        );
        await c.query(
          `insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en)
           values (null, 'prueba', 'tienda', '{}'::jsonb, 'prueba-t15-' || gen_random_uuid(), now() + interval '1 day')`,
        );
        await c.query("delete from vault.secrets where name in ('saskesita_cron_secret', 'saskesita_url_avisos')");

        await cronDeAvisos(c);

        const { rows } = await c.query<{ error: string }>(
          "select error from public.procesos_incidencias where proceso = 'disparar_avisos' and creado_en = now() order by id",
        );
        // El barrido deja su incidencia y el despacho sigue hasta el final (aquí, sin secretos de Vault).
        expect(rows.map((r) => r.error)).toEqual(["BARRIDO_AVISAME: FALLO_DE_PRUEBA_T15", "FALTAN_SECRETOS_VAULT"]);
      });
    });

    // B6 T10 (4): el barrido nuevo y un disparo (inventario, producto o variante) a la vez podían encolar
    // la misma suscripción con claves distintas: dos correos. _avisame_encolar toma un candado por
    // suscripción (pg_advisory_xact_lock) antes de revisar si ya hay un aviso vivo.
    it("dos encolados a la vez de la misma suscripción se forman: el segundo espera al primero", async () => {
      const b = new PgClient({ connectionString: DB_URL });
      await b.connect();
      try {
        await enTransaccion(async (c) => {
          await preparar(c);
          expect(await suscribir(c, "reposicion", agotada, correo("t10a"))).toBe("ok");
          const id = await idDe(c, correo("t10a"));
          const { rows } = await c.query<{ v: string | null }>("select public._avisame_encolar($1) as v", [id]);
          expect(rows[0].v, "el primero encola").not.toBeNull();
          expect(await vivos(c, id)).toHaveLength(1);

          await b.query("begin");
          await b.query("set local lock_timeout = '20s'");
          let listo = false;
          const segundo = b
            .query<{ v: string | null }>("select public._avisame_encolar($1) as v", [id])
            .then((r) => {
              listo = true;
              return r.rows[0].v;
            });
          await new Promise((r) => setTimeout(r, 800));
          expect(listo, "el segundo espera a que termine el primero").toBe(false);
          // Termina el primero (aquí se deshace: la suscripción ya no existe para el segundo).
          await c.query("rollback");
          await c.query("begin");
          expect(await segundo, "ya no hay nada que encolar").toBeNull();
        });
      } finally {
        await b.query("rollback").catch(() => undefined);
        await b.end();
      }
    });

    it("el barrido no espera ni duplica: se salta la suscripción que otro está encolando y la toma en la siguiente pasada", async () => {
      const otro = new PgClient({ connectionString: DB_URL });
      await otro.connect();
      try {
        await enTransaccion(async (c) => {
          await preparar(c);
          expect(await suscribir(c, "reposicion", agotada, correo("t10b"))).toBe("ok");
          const id = await idDe(c, correo("t10b"));
          await reponerSinDisparo(c, agotada, 2);
          // Otra transacción está encolando esa misma suscripción (tiene su candado).
          await otro.query("begin");
          await otro.query("select pg_advisory_xact_lock(hashtext($1::text))", [id]);
          await c.query("set local lock_timeout = '3s'");

          await cronDeAvisos(c);
          expect(await avisosDe(c, id), "se la salta, sin esperar").toEqual([]);

          await otro.query("rollback");
          await cronDeAvisos(c);
          expect(await vivos(c, id), "en la siguiente pasada, una").toHaveLength(1);
        });
      } finally {
        await otro.query("rollback").catch(() => undefined);
        await otro.end();
      }
    });

    // B7 T0 (2): cada suscripción que el barrido encola guarda su candado consultivo hasta el fin de la
    // transacción; con miles a la vez (el rezago al encender) agotaría la memoria de candados y fallaría en
    // cada corrida. Tope de 200 por corrida, en orden de id; el resto sale en las siguientes.
    it("el barrido encola a lo más 200 por corrida, en orden de id, y la siguiente sigue con el resto", async () => {
      await enTransaccion(async (c) => {
        await preparar(c);
        await reponerSinDisparo(c, agotada, 2);
        // 205 suscripciones con ids que van antes que cualquier otra de la base (esas son al azar).
        const ids = Array.from({ length: 205 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
        await c.query(
          `insert into public.avisame (id, tipo, variante_id, email)
           select x.id::uuid, 'reposicion', $2::uuid, $3 || x.n || '@saskesita.test'
             from unnest($1::text[]) with ordinality as x(id, n)`,
          [ids, agotada, `${MARCA}-avisame-tope-`],
        );
        const encoladas = async () =>
          (
            await c.query<{ id: string }>(
              `select a.id::text as id from public.avisame a
                where a.id = any($1::uuid[])
                  and exists (select 1 from public.avisos av
                               where av.tipo = 'avisame_disponible' and av.datos->>'avisame_id' = a.id::text
                                 and av.descartado_en is null)
                order by a.id`,
              [ids],
            )
          ).rows.map((r) => r.id);

        await cronDeAvisos(c);
        expect(await encoladas(), "la primera corrida: las primeras 200").toEqual(ids.slice(0, 200));
        await cronDeAvisos(c);
        expect(await encoladas(), "la siguiente: las 5 que faltaban").toEqual(ids);
        const { rows } = await c.query<{ n: number }>(
          "select count(*)::int as n from public.avisos where tipo = 'avisame_disponible' and datos->>'avisame_id' = any($1)",
          [ids],
        );
        expect(rows[0].n, "cada una, una sola vez").toBe(205);
      });
    });

    // B7 T0 (2): sin `pg_try_advisory_xact_lock`, el barrido esperaría el candado de la suscripción que
    // otro está encolando: con lock_timeout se caería entero (incidencia y nadie encolado en esa corrida).
    it("el barrido se salta, sin esperar, la suscripción con el candado tomado y encola las demás en la misma corrida", async () => {
      const otro = new PgClient({ connectionString: DB_URL });
      await otro.connect();
      try {
        await enTransaccion(async (c) => {
          await preparar(c);
          for (const n of ["t0-tomada", "t0-libre"]) expect(await suscribir(c, "reposicion", agotada, correo(n))).toBe("ok");
          const [tomada, libre] = [await idDe(c, correo("t0-tomada")), await idDe(c, correo("t0-libre"))];
          await reponerSinDisparo(c, agotada, 2);
          await otro.query("begin");
          await otro.query("select pg_advisory_xact_lock(hashtext($1::text))", [tomada]);
          await c.query("set local lock_timeout = '2s'");

          // B7-bis T2: sin medir el tiempo (en una máquina cargada daba más de 1.5 s sin esperar nada).
          // Si esperara el candado, con lock_timeout de 2 s el barrido se caería: la libre no saldría y
          // habría una incidencia. Las tres aserciones de abajo lo prueban.
          await cronDeAvisos(c);
          expect(await vivos(c, libre), "la libre sale en esta misma corrida").toHaveLength(1);
          expect(await avisosDe(c, tomada), "la tomada, en la siguiente").toEqual([]);
          const { rows } = await c.query<{ n: number }>(
            `select count(*)::int as n from public.procesos_incidencias
              where proceso = 'disparar_avisos' and error like 'BARRIDO_AVISAME%' and creado_en = now()`,
          );
          expect(rows[0].n, "sin incidencia").toBe(0);
        });
      } finally {
        await otro.query("rollback").catch(() => undefined);
        await otro.end();
      }
    });

    // B7 T0 (2): la prueba de arriba («se forman») deshace al primero; aquí el primero CONFIRMA. El segundo
    // espera el candado y, con su propia foto de la tabla (cada consulta de _avisame_encolar ve lo ya
    // confirmado), encuentra el aviso vivo y no encola otro. Va fuera de una transacción que se deshace
    // (hay que confirmar): siembra con la MARCA y borra al final; la tienda se enciende solo dentro de la
    // transacción del primero y vuelve a como estaba antes de confirmar.
    it("con confirmación: el primero encola y confirma; el segundo, al tomar el candado, ve el aviso vivo y no duplica", async () => {
      const [{ id }] = await consultaPg<{ id: string }>(
        "insert into public.avisame (tipo, variante_id, email) values ('reposicion', $1, $2) returning id",
        [agotada, correo("t0-confirma")],
      );
      const a = new PgClient({ connectionString: DB_URL });
      const b = new PgClient({ connectionString: DB_URL });
      await a.connect();
      await b.connect();
      try {
        await a.query("begin");
        const { rows: conf } = await a.query<{ valor: unknown }>(
          "select valor from public.configuracion where clave = 'pedido_confiable' for update",
        );
        await fijarActivo(a, true);
        const { rows } = await a.query<{ v: string | null }>("select public._avisame_encolar($1) as v", [id]);
        expect(rows[0].v, "el primero encola").not.toBeNull();
        await a.query("update public.configuracion set valor = $1 where clave = 'pedido_confiable'", [conf[0].valor]);

        await b.query("begin");
        await b.query("set local lock_timeout = '20s'");
        let listo = false;
        const segundo = b
          .query<{ v: string | null }>("select public._avisame_encolar($1) as v", [id])
          .then((r) => {
            listo = true;
            return r.rows[0].v;
          });
        await new Promise((r) => setTimeout(r, 800));
        expect(listo, "el segundo espera el candado del primero").toBe(false);

        await a.query("commit");
        expect(await segundo, "ve el aviso vivo: no encola otro").toBeNull();
        await b.query("commit");
        const avisos = await consultaPg<{ descartado_en: Date | null }>(
          "select descartado_en from public.avisos where tipo = 'avisame_disponible' and datos->>'avisame_id' = $1",
          [id],
        );
        expect(avisos, "uno solo, vivo").toEqual([{ descartado_en: null }]);
      } finally {
        await a.query("rollback").catch(() => undefined);
        await b.query("rollback").catch(() => undefined);
        await a.end();
        await b.end();
        await consultaPg("delete from public.avisos where tipo = 'avisame_disponible' and datos->>'avisame_id' = $1", [id]);
        await consultaPg("delete from public.avisame where id = $1", [id]);
      }
    });

    // B7 T0 (2): los candados de _avisame_encolar se toman siempre en el mismo orden (por id) en los cuatro
    // disparos y en el barrido: dos disparos sobre las mismas suscripciones no se bloquean en cruz.
    it("los disparos y el barrido recorren las suscripciones en orden de id", async () => {
      const filas = await consultaPg<{ nombre: string; src: string }>(
        `select p.proname as nombre, p.prosrc as src from pg_proc p
          where p.oid = any (array['public._avisame_por_inventario()', 'public._avisame_por_producto()',
                                   'public._avisame_por_variante()', 'public._disparar_avisame_preventa(uuid)',
                                   'public.disparar_avisos()']::regprocedure[])
          order by 1`,
      );
      expect(filas).toHaveLength(5);
      for (const f of filas) expect(f.src, f.nombre).toMatch(/from public\.avisame a[\s\S]*?order by a\.id/);
    });

    it("la incidencia BARRIDO_AVISAME no se repite si ya hay una igual en la última hora", async () => {
      await enTransaccion(async (c) => {
        await preparar(c);
        await c.query("set local lock_timeout = '5s'");
        await c.query(
          `create or replace function public._avisame_comprable(p_a public.avisame) returns boolean
             language plpgsql stable security definer set search_path = '' as $f$
           begin raise exception 'FALLO_DE_PRUEBA_T10'; end $f$`,
        );
        expect(await suscribir(c, "reposicion", agotada, correo("t10c"))).toBe("ok");
        await cronDeAvisos(c);
        await cronDeAvisos(c);
        await cronDeAvisos(c);
        const barrido = async () =>
          (
            await c.query<{ n: number }>(
              `select count(*)::int as n from public.procesos_incidencias
                where proceso = 'disparar_avisos' and error = 'BARRIDO_AVISAME: FALLO_DE_PRUEBA_T10'`,
            )
          ).rows[0].n;
        expect(await barrido(), "una sola en la hora").toBe(1);
        // Pasada la hora, vuelve a avisar.
        await c.query(
          `update public.procesos_incidencias set creado_en = now() - interval '61 minutes'
            where proceso = 'disparar_avisos' and error = 'BARRIDO_AVISAME: FALLO_DE_PRUEBA_T10'`,
        );
        await cronDeAvisos(c);
        expect(await barrido()).toBe(2);
      });
    });

    it("vuelve a encolar tras un aviso caído por la premisa, pero no tras un fallo que no se arregla solo", async () => {
      await enTransaccion(async (c) => {
        await preparar(c);
        for (const n of ["t15c", "t15d"]) expect(await suscribir(c, "reposicion", agotada, correo(n))).toBe("ok");
        const [premisa, fallo] = [await idDe(c, correo("t15c")), await idDe(c, correo("t15d"))];
        for (const [id, error] of [
          [premisa, "premisa"],
          [fallo, "sin_destinatario"],
        ]) {
          const { rows } = await c.query<{ aviso: string }>(
            `select public._encolar_aviso(null, 'avisame_disponible', 'clienta',
                      jsonb_build_object('avisame_id', $1::uuid), 'avisame:' || $1 || ':t15',
                      now() + interval '48 hours') as aviso`,
            [id],
          );
          await c.query("update public.avisos set descartado_en = now(), ultimo_error = $2 where id = $1", [
            rows[0].aviso,
            error,
          ]);
        }
        await reponerSinDisparo(c, agotada, 2);

        await cronDeAvisos(c);
        expect(await vivos(c, premisa), "la premisa ya se cumple: se encola otra vez").toHaveLength(1);
        expect(await avisosDe(c, fallo), "sin destinatario: no se reintenta cada 5 minutos").toHaveLength(1);
        expect(await vivos(c, fallo)).toEqual([]);
      });
    });
  });

  // B5 T6 · inv:catalogo/CAT-07/7, inv:panel/P9/6, inv:faltantes/FX-06/2: reponer como lo
  // hace la dueña (Inventario, devolución recibida, reserva liberada) dispara «Avísame».
  // Lo global (tienda encendida, liberar_reservas_vencidas) va en una transacción que se deshace.
  describe("B5 T6 · reponer como lo hace la dueña avisa", () => {
    let jefa: UsuarioPrueba;
    beforeAll(async () => {
      jefa = await crearAdmin();
    });

    /** Tienda encendida y una suscripción `reposicion` sobre la variante, con el disponible en 0. */
    async function apuntada(c: Client, varianteId: string, n: string): Promise<string> {
      await fijarActivo(c, true);
      expect(await suscribir(c, "reposicion", varianteId, correo(n))).toBe("ok");
      return idDe(c, correo(n));
    }
    const vivos = async (c: Client, avisameId: string) =>
      (await avisosDe(c, avisameId)).filter((a) => a.descartado_en === null);
    const inventario = async (c: Client, varianteId: string) =>
      (
        await c.query<{ stock_actual: number; stock_reservado: number }>(
          "select stock_actual, stock_reservado from public.inventario where variante_id = $1",
          [varianteId],
        )
      ).rows[0];
    /** Lo que sigue corre como la administradora (su sesión del panel). */
    const comoJefa = (c: Client) => comoUsuario(c, jefa.userId);

    it("Inventario: ajustar_inventario de la administradora avisa (CAT-07/7)", async () => {
      const v = await crearVariante({ precio: 300, stock: 0 });
      await enTransaccion(async (c) => {
        const id = await apuntada(c, v.varianteId, "t6a");
        await comoJefa(c);
        await c.query("select public.ajustar_inventario($1::uuid, 2, 'reabasto', 'Llegó caja (B5 T6)')", [
          v.varianteId,
        ]);
        await comoPostgres(c);
        expect(await inventario(c, v.varianteId)).toEqual({ stock_actual: 2, stock_reservado: 0 });
        expect(await vivos(c, id)).toHaveLength(1);
      });
    });

    it("devolución recibida del único ejemplar avisa (P9/6)", async () => {
      // El único ejemplar, pagado, enviado y entregado: la variante queda en 0.
      const p = await crearPedidoPrueba({ stock: 1 });
      await pagar(jefa, p.pagoId);
      await enviar(p.id);
      await entregar(p.id);
      expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 0, stock_reservado: 0 });
      await enTransaccion(async (c) => {
        const id = await apuntada(c, p.varianteId, "t6b");
        await comoJefa(c);
        const dev = (
          await c.query<{ id: string }>(
            `select public.registrar_devolucion_panel($1, 'revocacion', 'whatsapp', now() - interval '30 minutes',
                                                      null, 'Quiere devolverlo (B5 T6)') ->> 'devolucion_id' as id`,
            [p.id],
          )
        ).rows[0].id;
        await c.query("select public.marcar_devolucion_recibida($1, 'Llegó sin usar y en su caja', null)", [dev]);
        await comoPostgres(c);
        expect(await inventario(c, p.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 0 });
        expect(await vivos(c, id)).toHaveLength(1);
      });
    });

    it("reserva liberada por vencimiento del pago avisa (FX-06/2)", async () => {
      // Contado con el último ejemplar: lo aparta el pedido y el disponible queda en 0.
      const p = await crearPedidoPrueba({ stock: 1 });
      expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 1 });
      await enTransaccion(async (c) => {
        const id = await apuntada(c, p.varianteId, "t6c");
        // Un pago con intentos (sin comprobantes) vence sin la espera de 72 h (B3). Se vence
        // aquí y no con vencerPago: el proceso es global y, cometido, lo tomaría otra suite.
        await c.query("update public.pagos set vence_en = now() - interval '1 hour' where id = $1", [p.pagoId]);
        await c.query("select public.liberar_reservas_vencidas()");
        const estado = (await c.query<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [p.id]))
          .rows[0].estado;
        expect(estado).toBe("cancelado");
        expect(await inventario(c, p.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 0 });
        expect(await vivos(c, id)).toHaveLength(1);
      });
    });

    it("reserva liberada al cancelar desde el panel un pedido sin pago avisa (FX-06/2)", async () => {
      const p = await crearPedidoPrueba({ stock: 1 });
      await enTransaccion(async (c) => {
        const id = await apuntada(c, p.varianteId, "t6d");
        await comoJefa(c);
        await c.query("select public.cancelar_pedido_panel($1, 'error_inventario')", [p.id]);
        await comoPostgres(c);
        expect(await inventario(c, p.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 0 });
        expect(await vivos(c, id)).toHaveLength(1);
      });
    });
  });

  it("los avisos de pedidos siguen igual (envoltorios de premisa y render)", async () => {
    const p = await crearPedidoPrueba();
    await enTransaccion(async (c) => {
      const r = await c.query<{ premisa: boolean; para: string[]; numero: string }>(
        `select public._premisa_aviso(a) as premisa, public._render_aviso(a)->'para' as para,
                public._render_aviso(a)->'pedido'->>'numero' as numero
           from public.avisos a where a.pedido_id = $1 and a.tipo = 'pedido_recibido'`,
        [p.id],
      );
      expect(r.rows[0].premisa).toBe(true);
      expect(r.rows[0].numero).toBe(p.numero);
      expect(r.rows[0].para).toHaveLength(1);
    });
  });
});
