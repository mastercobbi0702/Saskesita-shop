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
 * La cadena de conexión sale de `SUPABASE_DB_URL` o, si no está, del puerto
 * `[db]` de `supabase/config.toml`. NO se asume el 54322 por defecto de Supabase:
 * en una máquina con varios proyectos ese puerto puede ser de OTRO proyecto (aquí
 * fue el de mushimushi2), y como esta limpieza desactiva disparadores y llaves
 * foráneas, apuntarla a la base equivocada es peligroso. Por eso, además, antes de
 * borrar nada se comprueba que la base destino tenga las tablas de Saskesita.
 */
import { Client } from "pg";
import { admin } from "./clientes";
import { MARCA } from "./entorno";
// El puerto [db] de supabase/config.toml (B7-bis T2: lo comparte con las guardas de la suite encendida).
import { puertoDbLocal } from "./guardas-encendida";

export const DB_URL =
  process.env.SUPABASE_DB_URL ??
  `postgresql://postgres:postgres@127.0.0.1:${puertoDbLocal()}/postgres`;

/**
 * Candado: la base destino debe ser la de Saskesita. Sin esto, una cadena de
 * conexión equivocada borraría (con disparadores apagados) en otro proyecto y,
 * como cada DELETE ignora sus errores, reportaría "limpio" sin haber limpiado.
 */
async function exigirBaseSaskesita(c: Client): Promise<void> {
  const { rows } = await c.query<{ ok: boolean }>(
    `select to_regclass('public.pedidos') is not null
        and to_regclass('public.cuenta_puntos') is not null
        and to_regclass('public.usuarios_admin') is not null as ok`,
  );
  if (!rows[0]?.ok) {
    throw new Error(
      `limpiarPorMarca: la base ${DB_URL.replace(/:[^:@/]*@/, ":***@")} no es la de ` +
        "Saskesita (faltan pedidos/cuenta_puntos/usuarios_admin). No se borra nada.",
    );
  }
}

export async function limpiarPorMarca(): Promise<void> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await exigirBaseSaskesita(c);
  } catch (e) {
    await c.end();
    throw e;
  }
  const m = `${MARCA}-%`;
  // Subconsultas de alcance (se reevalúan en cada DELETE).
  const cl = `(select id from public.clientes where email like $1)`;
  const pe = `(select id from public.pedidos where email like $1 or cliente_id in ${cl})`;
  const pa = `(select id from public.pagos where pedido_id in ${pe})`;
  const va = `(select id from public.variantes where producto_id in (select id from public.productos where slug like $1))`;
  const au = `(select id from auth.users where email like $1)`;

  // Orden hijos → padres. Cada sentencia se intenta de forma independiente para
  // tolerar esquemas donde 0017 (auditoria_pedidos) aún no esté aplicada.
  const sentencias = [
    // La bitácora primero: sus subconsultas leen renglones, comprobantes,
    // compensaciones y devoluciones que se borran después.
    `delete from public.auditoria_pedidos where registro_id in ${pe} or registro_id in ${pa}
        or registro_id in (select id from public.pedido_items where pedido_id in ${pe})
        or registro_id in (select id from public.comprobantes where pago_id in ${pa})
        or registro_id in (select id from public.compensaciones where pedido_id in ${pe})
        or registro_id in (select id from public.devoluciones where pedido_id in ${pe})
        or (tabla = 'dias_inhabiles' and coalesce(datos_despues, datos_antes) ->> 'motivo' like $1)`,
    // 0036 (fase 3): tablas nuevas que cuelgan del pedido.
    `delete from public.compensacion_cuentas where compensacion_id in (select id from public.compensaciones where pedido_id in ${pe})`,
    `delete from public.compensacion_renglones where compensacion_id in (select id from public.compensaciones where pedido_id in ${pe})`,
    `delete from public.compensaciones where pedido_id in ${pe}`,
    `delete from public.devoluciones where pedido_id in ${pe}`,
    `delete from public.avisos where pedido_id in ${pe}`,
    // Chat (0053; contrato D23): en modo `replica` las cascadas no corren; de hijos a padres. Los
    // avisos del chat de una cuenta no cuelgan de un pedido: se borran por su conversación.
    `delete from public.avisos where tipo in ('tienda_mensaje_nuevo', 'te_contestamos')
        and datos->>'conversacion_id' in
            (select id::text from public.conversaciones where cliente_id in ${cl} or pedido_id in ${pe})`,
    `delete from public.mensajes_fotos where conversacion_id in
        (select id from public.conversaciones where cliente_id in ${cl} or pedido_id in ${pe})`,
    `delete from public.mensajes where conversacion_id in
        (select id from public.conversaciones where cliente_id in ${cl} or pedido_id in ${pe})`,
    `delete from public.conversaciones where cliente_id in ${cl} or pedido_id in ${pe}`,
    `delete from public.codigos_acceso where pedido_id in ${pe}`,
    `delete from public.procesos_incidencias where pedido_id in ${pe}`,
    `delete from public.dias_inhabiles where motivo like $1 and not fijo`,
    `delete from public.comprobantes where pago_id in ${pa}`,
    `delete from public.pedido_accesos where pedido_id in ${pe}`,
    `delete from public.movimientos_inventario where pedido_id in ${pe} or variante_id in ${va}`,
    `delete from public.movimientos_puntos where cliente_id in ${cl} or pedido_id in ${pe}`,
    `delete from public.cuenta_puntos where cliente_id in ${cl}`,
    // 0046 (B2): en modo `replica` el ON DELETE CASCADE de pedidos no actúa.
    `delete from public.saldo_consumos where pedido_id in ${pe}`,
    // B7-bis T3: «Tu saldo a favor vence pronto» no cuelga de un pedido (el saldo puede no tenerlo):
    // se borra por el saldo, antes que él.
    `delete from public.avisos where datos ? 'saldo_id' and datos->>'saldo_id' in
        (select id::text from public.saldos_a_favor where cliente_id in ${cl} or pedido_origen_id in ${pe})`,
    `delete from public.saldos_a_favor where cliente_id in ${cl} or pedido_origen_id in ${pe}`,
    `delete from public.pagos where pedido_id in ${pe}`,
    `delete from public.pedido_items where pedido_id in ${pe}`,
    `delete from public.pedidos where email like $1 or cliente_id in ${cl}`,
    // B5 T13 (5): los cupones de prueba (código «MARCA-…»), ya sin los pedidos que los usaron.
    // B7 T5: sin importar mayúsculas, porque el panel guarda el código en MAYÚSCULAS.
    `delete from public.cupones where upper(codigo) like upper($1)`,
    // Fase 4 · «Avísame»: sus avisos no cuelgan de un pedido; se borran por la suscripción.
    `delete from public.avisos where tipo = 'avisame_disponible' and datos->>'avisame_id' in
        (select id::text from public.avisame where email like $1 or variante_id in ${va}
            or producto_id in (select id from public.productos where slug like $1))`,
    `delete from public.avisame where email like $1 or variante_id in ${va}
        or producto_id in (select id from public.productos where slug like $1)`,
    `delete from public.inventario where variante_id in ${va}`,
    `delete from public.variantes where producto_id in (select id from public.productos where slug like $1)`,
    `delete from public.productos where slug like $1`,
    // M1: fabricantes y series de prueba. Con session_replication_role=replica
    // las FK no actúan, así que primero se sueltan las referencias que queden.
    `update public.productos set fabricante_id = null where fabricante_id in (select id from public.fabricantes where slug like $1)`,
    `update public.productos set franquicia_id = null where franquicia_id in (select id from public.franquicias where slug like $1)`,
    `delete from public.fabricantes where slug like $1`,
    `delete from public.franquicias where slug like $1`,
    // Fase 7b: categorías de prueba (las facetas de categorías inactivas).
    `delete from public.categorias where slug like $1`,
    `delete from public.direcciones where cliente_id in ${cl}`,
    `delete from public.usuarios_admin where email like $1`,
    `delete from public.clientes where email like $1`,
    // Hijos de auth.users ANTES de auth.users: en modo `replica` las FK no
    // cascadean, así que se borran a mano para no dejar identidades (rompen el
    // alta posterior con el mismo correo), factores ni sesiones huérfanos.
    // `mfa_amr_claims` va antes que `sessions` porque se busca por sus ids.
    `delete from auth.identities where user_id in ${au}`,
    `delete from auth.mfa_challenges where factor_id in (select id from auth.mfa_factors where user_id in ${au})`,
    `delete from auth.mfa_factors where user_id in ${au}`,
    // `refresh_tokens.user_id` es varchar: se compara como texto para que un
    // valor que no sea uuid no tumbe (en silencio) todo el borrado.
    `delete from auth.refresh_tokens where user_id in (select id::text from auth.users where email like $1)`,
    `delete from auth.mfa_amr_claims where session_id in (select id from auth.sessions where user_id in ${au})`,
    `delete from auth.sessions where user_id in ${au}`,
    `delete from auth.users where email like $1`,
  ];

  // Chat (0053; contrato D23): las fotos de las conversaciones de prueba (bucket `mensajes`, carpeta =
  // la conversación), antes de borrar las filas que dicen cuáles son. Por la API de Storage, como
  // las de abajo. Sin la 0053, nada.
  try {
    const { rows } = await c.query<{ name: string }>(
      `select o.name from storage.objects o
        where o.bucket_id = 'mensajes'
          and split_part(o.name, '/', 1) in
              (select id::text from public.conversaciones where cliente_id in ${cl} or pedido_id in ${pe})`,
      [m],
    );
    const rutas = rows.map((r) => r.name);
    for (let i = 0; i < rutas.length; i += 100) {
      await admin().storage.from("mensajes").remove(rutas.slice(i, i + 100));
    }
  } catch {
    /* sin la 0053 o sin Storage: no hay fotos que borrar */
  }

  // B4 T5: las fotos del daño de las devoluciones de prueba (bucket `devoluciones`, carpeta = la
  // devolución), antes de borrar las filas que dicen cuáles son. Como los comprobantes, por la
  // API de Storage: el SQL directo sobre storage.objects está bloqueado. Sin la 0048, nada.
  try {
    const { rows } = await c.query<{ name: string }>(
      `select o.name from storage.objects o
        where o.bucket_id = 'devoluciones'
          and split_part(o.name, '/', 1) in (select id::text from public.devoluciones where pedido_id in ${pe})`,
      [m],
    );
    const rutas = rows.map((r) => r.name);
    for (let i = 0; i < rutas.length; i += 100) {
      await admin().storage.from("devoluciones").remove(rutas.slice(i, i + 100));
    }
  } catch {
    /* sin bucket o sin Storage: no hay fotos que borrar */
  }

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
