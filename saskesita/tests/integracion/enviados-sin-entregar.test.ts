/**
 * D3 (decisión del usuario, 2026-12-23; 0051 §4–§6) · «Enviados sin entregar» con una sola regla: la cola de
 * «Hoy» (tareas_hoy) y el filtro de Envíos (enviados_sin_entregar_panel) leen _enviados_sin_entregar():
 * enviados o en reparto cuya última entrada «→ enviado» de la bitácora es de hace más de 20 días hábiles.
 * En la misma foto de la base (REPEATABLE READ, todo se deshace) la lista trae justo lo que la cola cuenta,
 * del envío más viejo al más reciente, sin lo enviado hace poco ni lo ya entregado. Piden el rol de Envíos
 * (administradora y auxiliar); el anónimo no puede llamarla y la regla no la llama nadie de fuera. Los
 * textos de la tarjeta y de la lista dicen DIAS_HABILES_SIN_ENTREGAR: la regla cuenta ese mismo número.
 * La parte con la base se SALTA sin Supabase local.
 *   npx vitest run --project integracion tests/integracion/enviados-sin-entregar.test.ts
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DIAS_HABILES_SIN_ENTREGAR } from "@/lib/hoy/tareas";
import { leerSql } from "../helpers/encendido-bd";
import { anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { comoPostgres, comoServicio, comoUsuario, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();

/** Un pedido en `estado` cuya única entrada «→ enviado» de la bitácora es de hace `dias` días (sin triggers). */
async function enviadoHace(c: Client, dias: number, marca: string, estado = "enviado"): Promise<string> {
  await c.query("set local session_replication_role = replica");
  const { rows } = await c.query<{ id: string }>(
    `insert into public.pedidos (numero, email, estado, subtotal, envio_costo, total, metodo_pago, paqueteria,
                                 direccion_envio, guia_tracking)
     values ($1, $2, $3, 100, 0, 100, 'transferencia_manual', 'estafeta', '{}'::jsonb, 'GUIA-D3')
     returning id`,
    [`${MARCA}-ese-${marca}`, `${MARCA}-ese-${marca}@saskesita.test`, estado],
  );
  await c.query(
    `insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, creado_en)
     values ('pedidos', $1, 'UPDATE', '{"estado": "en_preparacion"}'::jsonb, '{"estado": "enviado"}'::jsonb, $2)`,
    [rows[0].id, hace(dias)],
  );
  await c.query("set local session_replication_role = origin");
  return rows[0].id;
}

interface Atorado {
  pedido_id: string;
  enviado_en: Date;
}

async function lista(c: Client, userId: string): Promise<Atorado[]> {
  await comoUsuario(c, userId);
  const { rows } = await c.query<Atorado>("select * from public.enviados_sin_entregar_panel()");
  await comoPostgres(c);
  return rows;
}

async function cuentaDeHoy(c: Client, userId: string): Promise<number> {
  await comoUsuario(c, userId);
  const { rows } = await c.query<{ n: number }>(
    `select (c ->> 'total')::int as n
       from jsonb_array_elements(public.tareas_hoy() -> 'colas') c
      where c ->> 'clave' = 'enviados_sin_entregar'`,
  );
  await comoPostgres(c);
  return rows[0].n;
}

/** Cuenta «más de N días hábiles» desde el inicio del día hábil N + 1 (como la regla, 0051 §4). */
const LIMITE_DE_LA_REGLA = `public._mas_dias_habiles(env.en, ${DIAS_HABILES_SIN_ENTREGAR + 1}) - interval '23 hours 59 minutes 59 seconds'`;

// Solo lee archivos: corre siempre.
describe("«Enviados sin entregar»: los textos dicen los días hábiles que cuenta la regla", () => {
  it("_enviados_sin_entregar de la 0051 cuenta más de DIAS_HABILES_SIN_ENTREGAR días hábiles, con una sola cuenta", () => {
    const sql = leerSql("supabase/migrations/0051_buscador_panel.sql");
    const desde = sql.indexOf("create or replace function public._enviados_sin_entregar()");
    expect(desde).toBeGreaterThan(0);
    const regla = sql.slice(desde, sql.indexOf("$$;", desde));
    expect(regla).toContain(LIMITE_DE_LA_REGLA);
    expect(regla.match(/_mas_dias_habiles\(/g)).toHaveLength(1);
  });
});

describe.skipIf(!HAY_DB)("«Enviados sin entregar»: la misma regla en «Hoy» y en Envíos (0051)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let clienta: UsuarioPrueba;

  beforeAll(async () => {
    jefa = await crearAdmin("administradora");
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
    clienta = await crearUsuario();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  });

  it("la lista trae lo que cuenta la cola, del envío más viejo al más reciente, sin lo reciente ni lo entregado", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const muyViejo = await enviadoHace(c, 60, "muy-viejo");
      const viejo = await enviadoHace(c, 45, "viejo", "en_reparto");
      const reciente = await enviadoHace(c, 5, "reciente");
      const entregado = await enviadoHace(c, 60, "entregado", "entregado");

      for (const u of [jefa, aux]) {
        const filas = await lista(c, u.userId);
        const ids = filas.map((f) => f.pedido_id);
        expect(ids).toContain(muyViejo);
        expect(ids).toContain(viejo);
        expect(ids.indexOf(muyViejo)).toBeLessThan(ids.indexOf(viejo));
        expect(ids).not.toContain(reciente);
        expect(ids).not.toContain(entregado);
        // Del más viejo al más reciente; el id desempata.
        const ordenadas = [...filas].sort(
          (a, b) => a.enviado_en.getTime() - b.enviado_en.getTime() || a.pedido_id.localeCompare(b.pedido_id),
        );
        expect(ids).toEqual(ordenadas.map((f) => f.pedido_id));
        // La misma regla: tantos como cuenta la tarjeta de «Hoy» en esta foto de la base.
        expect(filas).toHaveLength(await cuentaDeHoy(c, u.userId));
      }
    });
  }, 60_000);

  it("el almacén, la clienta y una administradora con 2FA a medias (aal1) no la leen", async () => {
    await enTransaccion(async (c) => {
      for (const u of [almacen, clienta]) {
        await comoUsuario(c, u.userId);
        expect(await errorSql(c, "select * from public.enviados_sin_entregar_panel()")).toMatch(/ROL_INSUFICIENTE/);
        await comoPostgres(c);
      }
      await c.query(
        `insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
         values (gen_random_uuid(), $1, 'QA D3', 'totp', 'verified', now(), now())`,
        [jefa.userId],
      );
      await comoUsuario(c, jefa.userId); // aal1: solo la contraseña
      expect(await errorSql(c, "select * from public.enviados_sin_entregar_panel()")).toMatch(/ROL_INSUFICIENTE/);
    });
  });

  it("nadie de fuera llama la regla: ni el personal ni el servicio", async () => {
    await enTransaccion(async (c) => {
      await comoUsuario(c, jefa.userId);
      expect(await errorSql(c, "select * from public._enviados_sin_entregar()")).toMatch(
        /permission denied for function _enviados_sin_entregar\b/,
      );
      await comoServicio(c);
      expect(await errorSql(c, "select * from public._enviados_sin_entregar()")).toMatch(
        /permission denied for function _enviados_sin_entregar\b/,
      );
    });
  });

  it("la regla de la base cuenta los días hábiles que dicen los textos", async () => {
    await enTransaccion(async (c) => {
      const { rows } = await c.query<{ src: string }>(
        "select prosrc as src from pg_proc where oid = 'public._enviados_sin_entregar()'::regprocedure",
      );
      expect(rows[0].src).toContain(LIMITE_DE_LA_REGLA);
    });
  });

  it("el anónimo no puede llamar la lista (permiso denegado, 42501)", async () => {
    const r = await anonimo().rpc("enviados_sin_entregar_panel");
    expect(r.error?.code).toBe("42501");
    expect(r.error?.message ?? "").toMatch(/permission denied for function enviados_sin_entregar_panel\b/i);
  });
});
