/**
 * 3k · Ensayo de encendido y apagado CON COMMIT en la base LOCAL (spec pedido confiable
 * §11, Paso 0.4). Dos fases, con la tienda web probándose entre ellas:
 *   PRUEBA_ENSAYO=activar    → guarda lo que va a tocar, siembra las compuertas con valores
 *                               de prueba y corre 0036_activar.sql (se queda encendida)
 *   (e2e: setup y encendido, con la tienda encendida de verdad)
 *   PRUEBA_ENSAYO=desactivar → corre 0036_desactivar.sql, comprueba que la huella volvió y
 *                               deja la base como estaba
 * El respaldo vive en node_modules/.cache/ensayo-0036.json (no se versiona). NO va en
 * test-results/: Playwright vacía esa carpeta al empezar cada corrida y borraría el respaldo
 * entre las dos fases. Nadie más debe usar la base local mientras dura (duda D2 del mapa).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { huella, JOBS_ENCENDIDO, leerSql, prepararCompuertas, type Huella } from "../helpers/encendido-bd";

const FASE = process.env.PRUEBA_ENSAYO;
const SASKESITA = fileURLToPath(new URL("../../", import.meta.url));
const RESPALDO = join(SASKESITA, "node_modules", ".cache", "ensayo-0036.json");
const CLAVES = [
  "pedido_confiable",
  "compensaciones_preventa",
  "proveedor",
  "tiempos_entrega",
  "tarifas_envio_desde_4",
  "avisos",
  "datos_bancarios",
  // El encendido borra textos_legales.politica_preventa y la desactivación no lo devuelve.
  "textos_legales",
  // prepararCompuertas los siembra (B6 T7): el correo y el WhatsApp iguales al proveedor (D/H05)
  // y el Aviso de privacidad publicado. Si el aviso no existía, el apagado lo borra.
  "contacto",
  "legal_aviso_privacidad",
];
const VERSION_ENSAYO = "0.0";
const PRUEBA_ENSAYO = "prueba:ensayo-0036-";

interface Respaldo {
  inicio: string;
  huella: Huella;
  config: { clave: string; valor: unknown }[];
  productosSinFecha: string[];
  /** Activos sin país que prepararCompuertas completa (B2 T9); el apagado los regresa a null. */
  productosSinPais?: string[];
  jobsInactivos: string[];
  jobAvisosCreado: boolean;
}

async function conectar(): Promise<Client> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  return c;
}

describe.skipIf(!credencialesPresentes() || FASE !== "activar")("Ensayo · encender con commit", () => {
  it("guarda el estado, siembra las compuertas y enciende", async () => {
    expect(existsSync(RESPALDO), "hay un ensayo a medias (node_modules/.cache/ensayo-0036.json): corre primero PRUEBA_ENSAYO=desactivar").toBe(false);
    const c = await conectar();
    try {
      const antes = await huella(c);
      expect(antes.activo, "la base local debe empezar apagada").toBe(false);
      const respaldo: Respaldo = {
        inicio: new Date().toISOString(),
        huella: antes,
        config: (
          await c.query<{ clave: string; valor: unknown }>(
            "select clave, valor from public.configuracion where clave = any($1)",
            [CLAVES],
          )
        ).rows,
        productosSinFecha: (
          await c.query<{ id: string }>(
            "select id from public.productos where es_preventa and fecha_estimada_llegada is null",
          )
        ).rows.map((r) => r.id),
        productosSinPais: (
          await c.query<{ id: string }>(
            "select id from public.productos where estado = 'activo' and coalesce(btrim(pais_origen), '') = ''",
          )
        ).rows.map((r) => r.id),
        jobsInactivos: (
          await c.query<{ jobname: string }>(
            "select jobname from cron.job where jobname = any($1) and not active",
            [JOBS_ENCENDIDO],
          )
        ).rows.map((r) => r.jobname),
        jobAvisosCreado: !(await c.query("select 1 from cron.job where jobname = 'avisos-saskesita'")).rowCount,
      };
      mkdirSync(dirname(RESPALDO), { recursive: true });
      writeFileSync(RESPALDO, JSON.stringify(respaldo, null, 2));

      await c.query("begin");
      await prepararCompuertas(c, { version: VERSION_ENSAYO, clavePrueba: PRUEBA_ENSAYO });
      // Con la tienda encendida los avisos se encolan de verdad y el job de 5 minutos queda
      // activo: la bandeja va en pausa (como en 3h) para no mandar correos reales por Resend.
      // `avisos` está en CLAVES, así que el apagado restaura su valor de antes.
      await c.query(
        "update public.configuracion set valor = jsonb_set(valor, '{pausado}', 'true') where clave = 'avisos'",
      );
      await c.query("commit");

      await c.query(leerSql("supabase/snippets/0036_activar.sql"));
      const h = await huella(c);
      expect(h.activo).toBe(true);
      expect(Object.values(h.permisos).every((v) => v === false)).toBe(true);
      expect(h.politicas).toEqual({});
    } finally {
      await c.end();
    }
  }, 60_000);
});

describe.skipIf(!credencialesPresentes() || FASE !== "desactivar")("Ensayo · apagar y limpiar", () => {
  it("apaga, vuelve a la huella de antes y deja la base como estaba", async () => {
    const r = JSON.parse(readFileSync(RESPALDO, "utf8")) as Respaldo;
    const c = await conectar();
    try {
      await c.query(leerSql("supabase/reversa/0036_desactivar.sql"));
      expect(await huella(c)).toEqual(r.huella);

      // terminos_versiones es inmutable (trigger): la limpieza va con los triggers apagados.
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      for (const { clave, valor } of r.config) {
        await c.query("update public.configuracion set valor = $2::jsonb where clave = $1", [clave, JSON.stringify(valor)]);
      }
      // Las claves que el ensayo creó (no estaban en el respaldo) se borran.
      await c.query("delete from public.configuracion where clave = any($1) and not (clave = any($2))", [
        CLAVES,
        r.config.map((x) => x.clave),
      ]);
      await c.query("update public.productos set fecha_estimada_llegada = null where id = any($1::uuid[])", [
        r.productosSinFecha,
      ]);
      await c.query("update public.productos set pais_origen = null where id = any($1::uuid[])", [
        r.productosSinPais ?? [],
      ]);
      // Con replica tampoco se revisan las llaves foráneas: primero se sueltan los pedidos que
      // los e2e crearon con la versión del ensayo, para no dejar referencias rotas.
      await c.query("update public.pedidos set version_terminos = null where version_terminos = $1", [
        VERSION_ENSAYO,
      ]);
      await c.query("delete from public.terminos_versiones where version = $1", [VERSION_ENSAYO]);
      await c.query("delete from public.avisos where tipo = 'prueba' and clave_idem like $1", [`${PRUEBA_ENSAYO}%`]);
      await c.query("delete from public.avisos where clave_idem like 'act:%' and creado_en >= $1", [r.inicio]);
      // Lo que encolaron los e2e con la tienda encendida no debe salir después.
      await c.query(
        `update public.avisos set descartado_en = now(), ultimo_error = 'ensayo'
          where creado_en >= $1 and enviado_en is null and descartado_en is null`,
        [r.inicio],
      );
      if (r.jobAvisosCreado) await c.query("select cron.unschedule('avisos-saskesita')");
      await c.query("select cron.alter_job(jobid, active := false) from cron.job where jobname = any($1)", [
        r.jobsInactivos,
      ]);
      await c.query("commit");

      const config = (
        await c.query<{ clave: string; valor: unknown }>(
          "select clave, valor from public.configuracion where clave = any($1)",
          [CLAVES],
        )
      ).rows;
      expect(config.sort((a, b) => a.clave.localeCompare(b.clave))).toEqual(
        [...r.config].sort((a, b) => a.clave.localeCompare(b.clave)),
      );
      expect((await c.query("select 1 from public.terminos_versiones where version = $1", [VERSION_ENSAYO])).rowCount).toBe(0);
      expect(await huella(c)).toEqual(r.huella);
      rmSync(RESPALDO);
      // Sin servidor al que invalidar el tag `config`, la copia en disco de la config pública y
      // de los Términos (revalidate 1 h) quedó con la tienda ENCENDIDA y la versión de prueba:
      // el próximo `next start` la serviría contra esta base ya apagada.
      rmSync(join(SASKESITA, ".next", "cache", "fetch-cache"), { recursive: true, force: true });
    } finally {
      await c.end();
    }
  }, 60_000);
});
