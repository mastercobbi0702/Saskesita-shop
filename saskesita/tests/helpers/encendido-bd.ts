/**
 * 3k · Utilidades para probar los snippets de encendido y la 0037 contra la base LOCAL.
 *
 * - leerSql: el texto de un .sql del repo (ruta desde saskesita/).
 * - sinTransaccion: quita el begin;/commit; de una migración para correrla dentro de
 *   enTransaccion (si no, su commit cerraría la transacción de la prueba).
 * - prepararCompuertas: deja la base lista para encender (valores de prueba, nunca
 *   datos reales de la dueña). Úsala dentro de una transacción, salvo en el ensayo.
 * - huella: lo que el encendido cambia y 0036_desactivar.sql debe dejar igual.
 * - huella0037: lo que la 0037 cambia y reversa-0037.sql debe dejar igual.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Client } from "pg";
import { PROVEEDOR_PRUEBA } from "./encendido";

export const CLABE_PRUEBA = "032180000118359719";

export const JOBS_ENCENDIDO = [
  "vencer-anticipos-saskesita",
  "liberar-reservas-saskesita",
  "recordatorios-saskesita",
  "resumen-retrasos-saskesita",
  "mantenimiento-saskesita",
  "avisos-saskesita",
];

const TIEMPOS = {
  paqueteria: { estafeta: { min: 3, max: 5 }, fedex: { min: 2, max: 4 }, correos: { min: 10, max: 20 } },
  acapulco: "de 1 a 3 días hábiles",
};
const TARIFAS_4 = { estafeta: 260, fedex: 320, correos: 150 };
// Cláusula 15.1: los Términos citan el Aviso de privacidad por su fecha (compuerta aviso_privacidad, B6 T7).
export const TEXTO_TERMINOS =
  "Términos de prueba del encendido, sin pendientes. " +
  "Tratamos tus datos conforme a nuestro Aviso de privacidad, versión del 15 de enero de 2027.";
export const AVISO_PRUEBA = "Aviso de prueba. Vigente desde el 15 de enero de 2027 · Versión 1";
/** Contacto igual al proveedor (compuerta contacto_proveedor, D/H05): mismo correo y mismo número. */
export const CONTACTO_PRUEBA = { email: PROVEEDOR_PRUEBA.correo, whatsapp: `+52 ${PROVEEDOR_PRUEBA.telefono}` };

// __dirname y no import.meta.url: también lo carga Playwright, que compila a CommonJS (el
// globalSetup de la suite encendida, B7 T2). Vitest también da __dirname.
const SASKESITA = join(__dirname, "..", "..") + "/";

export function leerSql(rutaDesdeSaskesita: string): string {
  return readFileSync(SASKESITA + rutaDesdeSaskesita, "utf8");
}

export function sinTransaccion(sql: string): string {
  const sinBegin = sql.replace(/^begin;[ \t]*$/m, "");
  const limpio = sinBegin.replace(/^commit;[ \t]*$/m, "");
  if (sinBegin === sql || limpio === sinBegin) {
    throw new Error("La migración debe tener `begin;` y `commit;`, cada uno en su propia línea.");
  }
  return limpio;
}

/** Compuertas de mapa §6 cumplidas con valores de prueba. */
export async function prepararCompuertas(
  c: Client,
  opts: { version?: string; clavePrueba?: string } = {},
): Promise<void> {
  const version = opts.version ?? "999.0";
  const clave = opts.clavePrueba ?? "prueba:qa-encendido-";
  const fijar = (k: string, v: unknown) =>
    c.query("update public.configuracion set valor = $2::jsonb where clave = $1", [k, JSON.stringify(v)]);
  await fijar("proveedor", PROVEEDOR_PRUEBA);
  // D/H05: el correo y el WhatsApp de Contacto son los del proveedor (los demás campos se quedan).
  await c.query(
    `insert into public.configuracion (clave, valor) values ('contacto', $1::jsonb)
     on conflict (clave) do update set valor = public.configuracion.valor || excluded.valor`,
    [JSON.stringify(CONTACTO_PRUEBA)],
  );
  // B6 T7: el Aviso de privacidad publicado, con la fecha que citan los Términos (TEXTO_TERMINOS).
  await c.query(
    `insert into public.configuracion (clave, valor) values ('legal_aviso_privacidad', $1::jsonb)
     on conflict (clave) do update set valor = excluded.valor`,
    [JSON.stringify({ contenido: AVISO_PRUEBA })],
  );
  await fijar("tiempos_entrega", TIEMPOS);
  await fijar("tarifas_envio_desde_4", TARIFAS_4);
  await c.query(
    `update public.configuracion set valor = jsonb_set(valor, '{correos_tienda}', '["tienda-qa@saskesita.test"]')
      where clave = 'avisos'`,
  );
  await c.query(
    `update public.configuracion set valor = jsonb_set(valor, '{clabe}', to_jsonb($1::text))
      where clave = 'datos_bancarios'`,
    [CLABE_PRUEBA],
  );
  await c.query(
    `update public.productos set fecha_estimada_llegada = current_date + 120
      where es_preventa and fecha_estimada_llegada is null`,
  );
  // Compuerta productos_sin_pais (B2 T9, A/H13).
  await c.query(
    `update public.productos set pais_origen = 'Japón'
      where estado = 'activo' and coalesce(btrim(pais_origen), '') = ''`,
  );
  await c.query(
    `insert into public.terminos_versiones (version, texto, sha256, incluye_pena_l2)
     values ($1, $2, encode(extensions.digest($2, 'sha256'), 'hex'), true)`,
    [version, TEXTO_TERMINOS],
  );
  await c.query(
    `insert into public.avisos (tipo, para, datos, clave_idem, caduca_en, enviado_en)
     values ('prueba', 'tienda', '{"programado": false}', $1 || 'inmediata-' || gen_random_uuid(), now() + interval '1 hour', now()),
            ('prueba', 'tienda', '{"programado": true}',  $1 || 'programada-' || gen_random_uuid(), now() + interval '1 hour', now())`,
    [clave],
  );
  await c.query(`select cron.schedule('avisos-saskesita', '*/5 * * * *', 'select public.disparar_avisos();')`);
  await c.query("select cron.alter_job(jobid, active := true) from cron.job where jobname = any($1)", [
    JOBS_ENCENDIDO,
  ]);
}

export const HUELLA_SQL = `
select jsonb_build_object(
  'permisos', (select jsonb_object_agg(f || '|' || r, has_function_privilege(r, f::regprocedure, 'execute'))
                 from unnest(array['public.crear_pedido(jsonb)', 'public.consumir_rate_limit(text,integer,integer)',
                                   'public.obtener_pedido_publico(text,text)', 'public.crear_pago_saldo_preventa(uuid)']) f,
                      unnest(array['anon', 'authenticated']) r),
  'politicas', (select coalesce(jsonb_object_agg(p.schemaname || '.' || p.policyname,
                                  jsonb_build_object('cmd', p.cmd, 'roles', p.roles::text, 'qual', p.qual, 'check', p.with_check)),
                                '{}'::jsonb)
                  from pg_policies p
                 where (p.schemaname, p.tablename, p.policyname) in
                       (('public', 'comprobantes', 'comprobantes_insert_propios'),
                        ('public', 'comprobantes', 'comprobantes_select_propios'),
                        ('storage', 'objects', 'comprobantes_insert_propio'))),
  'activo', (select coalesce((c.valor ->> 'activo')::boolean, false) from public.configuracion c where c.clave = 'pedido_confiable'),
  'bono', (select c.valor -> 'bono_activo' from public.configuracion c where c.clave = 'compensaciones_preventa'),
  'detector', (select c.valor -> 'detector_retraso_activo' from public.configuracion c where c.clave = 'compensaciones_preventa')
) as h`;

export interface Huella {
  permisos: Record<string, boolean>;
  politicas: Record<string, unknown>;
  activo: boolean;
  bono: boolean;
  detector: boolean;
}

export async function huella(c: Client): Promise<Huella> {
  return (await c.query<{ h: Huella }>(HUELLA_SQL)).rows[0].h;
}

export async function estaActiva(c: Client): Promise<boolean> {
  return (await huella(c)).activo;
}

export const HUELLA_0037_SQL = `
select jsonb_build_object(
  'permisos', (select jsonb_object_agg(f, has_function_privilege('authenticated', f::regprocedure, 'execute'))
                 from unnest(array['public.validar_pago(uuid,boolean)', 'public.validar_pago_saldo(uuid,boolean)',
                                   'public.cancelar_pedido(uuid,text)', 'public.registrar_pago_efectivo(uuid)']) f),
  'politica', (select p.qual from pg_policies p where p.schemaname = 'storage' and p.policyname = 'comprobantes_select_admin'),
  'escritura_md5', (select md5(prosrc) from pg_proc where oid = 'public._pedidos_escritura_directa()'::regprocedure),
  'compatibilidad', (select prosrc like '%en_reparto>enviado%' from pg_proc where oid = 'public._pedidos_escritura_directa()'::regprocedure)
) as h`;

export async function huella0037(c: Client): Promise<Record<string, unknown>> {
  return (await c.query<{ h: Record<string, unknown> }>(HUELLA_0037_SQL)).rows[0].h;
}
