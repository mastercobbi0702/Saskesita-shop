/**
 * Fase 3c · Mantenimiento del enlace y de la subida (0036 §C).
 *
 * subidas_huerfanas: solo `pedidos/`, objetos sin fila con esa ruta; con más
 * del tope, vacío y una alerta. anunciar_enlaces_pedidos_abiertos: un
 * enlace_pedido por pedido abierto, idempotente, y solo con la tienda
 * encendida. Esta última se prueba dentro de una transacción que se deshace
 * (`enTransaccion`), para no encolar avisos a pedidos de otros archivos de
 * prueba ni dejar encendida la tienda. Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  borrarSubidasDePrueba,
  enTransaccion,
  errorSql,
  pedidoConToken,
  rpcServidor,
  subirComprobanteDePrueba,
} from "../helpers/pedido-confiable";
import { DB_URL } from "../helpers/limpieza";
import { sembrarPedido } from "../helpers/avisos-sql";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { CAUSA_PRUEBA } from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();

interface Huerfanas {
  rutas: string[];
  alerta: string | null;
}

describe.skipIf(!HAY_DB)("Mantenimiento: huérfanos y anuncio de enlaces (0036 §C)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await borrarSubidasDePrueba();
    await limpiarTodo();
  }, 120_000);

  it("subidas_huerfanas lista lo de pedidos/ sin fila, nunca lo registrado ni lo de otra carpeta", async () => {
    const p = await pedidoConToken();
    const registrado = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    const r = await rpcServidor<{ ok: boolean }>("registrar_comprobante", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null,
      p_ruta: registrado.ruta, p_sha256: registrado.sha256, p_modo: "agregar", p_reemplaza_id: null,
    });
    expect(r.ok).toBe(true);
    const huerfano = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    const fuera = await subirComprobanteDePrueba({
      pedidoId: p.id,
      pagoId: p.pagoId,
      ruta: `pruebas-huerfanos/${MARCA}/suelto.png`,
    });

    const todo = await rpcServidor<Huerfanas>("subidas_huerfanas", { p_dias: 0, p_tope: 100_000 });
    expect(todo.alerta).toBeNull();
    expect(todo.rutas).toContain(huerfano.ruta);
    expect(todo.rutas).not.toContain(registrado.ruta);
    expect(todo.rutas).not.toContain(fuera.ruta);

    const viejos = await rpcServidor<Huerfanas>("subidas_huerfanas", { p_dias: 7, p_tope: 100_000 });
    expect(viejos.rutas, "un archivo de hoy no es huérfano con 7 días").not.toContain(huerfano.ruta);
  }, 60_000);

  it("con más huérfanos que el tope devuelve vacío y una alerta", async () => {
    const p = await pedidoConToken();
    await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    const r = await rpcServidor<Huerfanas>("subidas_huerfanas", { p_dias: 0, p_tope: 0 });
    expect(r.rutas).toEqual([]);
    expect(r.alerta).toMatch(/huérfanos/);
  }, 60_000);

  it("anunciar_enlaces_pedidos_abiertos encola un enlace por pedido abierto, una sola vez", async () => {
    const abierto = await pedidoConToken();
    const cancelado = await pedidoConToken();
    const c0 = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: cancelado.id,
      p_motivo: CAUSA_PRUEBA,
    });
    expect(c0.error, c0.error?.message).toBeNull();
    const { data: ped } = await DB.from("pedidos").select("creado_en").eq("id", abierto.id).single();

    await enTransaccion(async (c) => {
      const apagada = await errorSql(c, "select public.anunciar_enlaces_pedidos_abiertos($1)", [ped!.creado_en]);
      expect(apagada, "con la tienda apagada no anuncia").toContain("PEDIDO_CONFIABLE_INACTIVO");

      // Solo dentro de esta transacción: la tienda encendida.
      await c.query(
        `update public.configuracion set valor = jsonb_set(valor, '{activo}', 'true')
          where clave = 'pedido_confiable'`,
      );
      // B7-ter T1 (6): el número que devuelve es exactamente lo que encoló esta llamada (las filas de
      // esta transacción, creado_en = now()). Antes contaba también los avisos que otra transacción
      // confirmaba con la misma clave mientras el anuncio insertaba el suyo (_aviso_seguridad usa la
      // misma clave si cae en el mismo segundo que el corte; corrida de cierre de B7-bis: devolvió 5 y
      // esta transacción tenía 4), y la prueba aceptaba ese margen.
      const nuestras = async () =>
        Number(
          (
            await c.query<{ n: string }>(
              `select count(*) as n from public.avisos
                where creado_en = now()
                  and clave_idem like '%:enlace_pedido:' || floor(extract(epoch from $1::timestamptz))::bigint`,
              [ped!.creado_en],
            )
          ).rows[0].n,
        );
      /** Anuncia y revisa que devuelva justo lo que encoló. */
      const anunciar = async (motivo: string) => {
        const antes = await nuestras();
        const n = Number((await c.query<{ n: number }>(
          "select public.anunciar_enlaces_pedidos_abiertos($1) as n", [ped!.creado_en],
        )).rows[0].n);
        expect(n, motivo).toBe((await nuestras()) - antes);
        return n;
      };

      // La carrera, a propósito: otra conexión deja sin confirmar el aviso con la clave del pedido
      // abierto; el anuncio espera ese renglón y, cuando la otra confirma, no lo cuenta.
      const clave = `seg:${abierto.id}:enlace_pedido:${Math.floor(new Date(ped!.creado_en).getTime() / 1000)}`;
      const otra = new Client({ connectionString: DB_URL });
      await otra.connect();
      try {
        await otra.query("begin");
        await otra.query(
          `insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en)
           values ($1, 'enlace_pedido', 'clienta', '{}'::jsonb, $2, now() + interval '24 hours')`,
          [abierto.id, clave],
        );
        const antes = await nuestras();
        const enCurso = c.query<{ n: number }>("select public.anunciar_enlaces_pedidos_abiertos($1) as n", [
          ped!.creado_en,
        ]);
        await new Promise((ok) => setTimeout(ok, 500));
        await otra.query("commit");
        const n = Number((await enCurso).rows[0].n);
        expect(n, "no cuenta el aviso que confirmó la otra transacción").toBe((await nuestras()) - antes);
      } finally {
        await otra.end();
      }

      const deAbierto = await c.query<{ clave_idem: string }>(
        "select clave_idem from public.avisos where pedido_id = $1 and tipo = 'enlace_pedido'", [abierto.id],
      );
      expect(deAbierto.rows).toHaveLength(1);
      expect(deAbierto.rows[0].clave_idem).toMatch(new RegExp(`^seg:${abierto.id}:enlace_pedido:\\d+$`));
      const deCancelado = await c.query(
        "select 1 from public.avisos where pedido_id = $1 and tipo = 'enlace_pedido'", [cancelado.id],
      );
      expect(deCancelado.rows).toHaveLength(0);

      // La segunda vez solo encola los pedidos abiertos que llegaron después (de otras suites): n
      // puede no ser 0, pero no vuelve a contar lo ya anunciado.
      await anunciar("la segunda vez solo cuenta los avisos nuevos");
      const otraVez = await c.query(
        "select 1 from public.avisos where pedido_id = $1 and tipo = 'enlace_pedido'", [abierto.id],
      );
      expect(otraVez.rows, "idempotente").toHaveLength(1);
    });
  }, 60_000);

  // B7-ter T1 (6), corrida de test:db: con una sola inserción, la llave foránea de avisos se revisa al
  // final de la sentencia; si otra transacción borra un pedido abierto mientras tanto (solo la limpieza
  // de pedidos de prueba lo hace: supabase/snippets/limpiar_pedidos_de_prueba.sql, y las limpiezas de
  // las suites), el anuncio entero fallaba con avisos_pedido_id_fkey. Aquí la carrera, a propósito.
  it("anunciar_enlaces_pedidos_abiertos no falla si otra transacción borra un pedido abierto mientras anuncia", async () => {
    const otra = new Client({ connectionString: DB_URL });
    await otra.connect();
    try {
      // Un pedido abierto sin renglones ni pagos: al borrarlo no deja nada colgando.
      const p = await sembrarPedido(otra, { renglones: [], pagos: [] });
      const { rows: [{ creado_en }] } = await otra.query<{ creado_en: string }>(
        "select creado_en::text as creado_en from public.pedidos where id = $1", [p.id],
      );
      await enTransaccion(async (c) => {
        await c.query(
          `update public.configuracion set valor = jsonb_set(valor, '{activo}', 'true')
            where clave = 'pedido_confiable'`,
        );
        // Como la limpieza: en modo replica (pedidos no se borran de otro modo), sin confirmar aún.
        await otra.query("begin");
        await otra.query("set local session_replication_role = 'replica'");
        await otra.query("delete from public.auditoria_pedidos where registro_id = $1", [p.id]);
        await otra.query("delete from public.pedidos where id = $1", [p.id]);
        const enCurso = c.query<{ n: number }>("select public.anunciar_enlaces_pedidos_abiertos($1) as n", [
          creado_en,
        ]);
        enCurso.catch(() => undefined); // se espera abajo; evita el rechazo sin manejar mientras tanto
        await new Promise((ok) => setTimeout(ok, 500));
        await otra.query("commit");
        const n = Number((await enCurso).rows[0].n);
        const { rows } = await c.query<{ n: string }>(
          `select count(*) as n from public.avisos
            where creado_en = now() and tipo = 'enlace_pedido'
              and clave_idem like '%:enlace_pedido:' || floor(extract(epoch from $1::timestamptz))::bigint`,
          [creado_en],
        );
        expect(n, "cuenta justo lo que encoló").toBe(Number(rows[0].n));
        const delBorrado = await c.query("select 1 from public.avisos where pedido_id = $1", [p.id]);
        expect(delBorrado.rows, "el pedido borrado no se anuncia").toHaveLength(0);
      });
    } finally {
      await otra.end();
    }
  }, 60_000);
});
