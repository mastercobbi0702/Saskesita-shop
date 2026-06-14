/**
 * Limpieza de datos de prueba por `MARCA`, robusta frente a los triggers de
 * inmutabilidad/auditoría de la migración 0017.
 *
 * Usa una conexión directa de Postgres (`pg`) como rol `postgres` y activa
 * `session_replication_role = 'replica'`, que desactiva en esa sesión TODOS los
 * triggers (incluido `impedir_borrado`) y la verificación de FKs. Eso permite
 * borrar registros legales (pedidos/pagos/comprobantes) que en operación normal
 * son inmutables. Como las FKs no se aplican en modo `replica`, borramos en
 * orden explícito de hijos→padres. El borrado se acota SIEMPRE a la `MARCA`.
 *
 * La cadena de conexión sale de `SUPABASE_DB_URL` o, por defecto, la Supabase
 * local de Docker.
 */
import { Client } from "pg";
import { MARCA } from "./entorno";

const DB_URL =
  process.env.SUPABASE_DB_URL ??
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

export async function limpiarPorMarca(): Promise<void> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  const m = `${MARCA}-%`;
  // Subconsultas de alcance (se reevalúan en cada DELETE).
  const cl = `(select id from public.clientes where email like $1)`;
  const pe = `(select id from public.pedidos where email like $1 or cliente_id in ${cl})`;
  const pa = `(select id from public.pagos where pedido_id in ${pe})`;
  const va = `(select id from public.variantes where producto_id in (select id from public.productos where slug like $1))`;

  // Orden hijos → padres. Cada sentencia se intenta de forma independiente para
  // tolerar esquemas donde 0017 (auditoria_pedidos) aún no esté aplicada.
  const sentencias = [
    `delete from public.auditoria_pedidos where registro_id in ${pe} or registro_id in ${pa}`,
    `delete from public.comprobantes where pago_id in ${pa}`,
    `delete from public.movimientos_inventario where pedido_id in ${pe} or variante_id in ${va}`,
    `delete from public.movimientos_puntos where cliente_id in ${cl} or pedido_id in ${pe}`,
    `delete from public.cuenta_puntos where cliente_id in ${cl}`,
    `delete from public.saldos_a_favor where cliente_id in ${cl} or pedido_origen_id in ${pe}`,
    `delete from public.pagos where pedido_id in ${pe}`,
    `delete from public.pedido_items where pedido_id in ${pe}`,
    `delete from public.pedidos where email like $1 or cliente_id in ${cl}`,
    `delete from public.inventario where variante_id in ${va}`,
    `delete from public.variantes where producto_id in (select id from public.productos where slug like $1)`,
    `delete from public.productos where slug like $1`,
    `delete from public.direcciones where cliente_id in ${cl}`,
    `delete from public.usuarios_admin where email like $1`,
    `delete from public.clientes where email like $1`,
    // auth.identities ANTES de auth.users: en modo `replica` las FK no cascadean,
    // así que borramos a mano para no dejar identidades huérfanas (que rompen el
    // alta posterior de un usuario con el mismo correo).
    `delete from auth.identities where user_id in (select id from auth.users where email like $1)`,
    `delete from auth.users where email like $1`,
  ];

  try {
    await c.query("set session_replication_role = 'replica'");
    for (const sql of sentencias) {
      try {
        await c.query(sql, [m]);
      } catch {
        /* tabla ausente (p. ej. 0017 no aplicada) o sin filas: se ignora */
      }
    }
  } finally {
    try {
      await c.query("set session_replication_role = 'origin'");
    } catch {
      /* ignorar */
    }
    await c.end();
  }
}
