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
import { huella, leerSql, prepararCompuertas } from "../helpers/encendido-bd";
import {
  CLAVES_ENCENDIDO,
  respaldarEncendido,
  restaurarEncendido,
  type RespaldoEncendido,
} from "../helpers/suite-encendida";

const FASE = process.env.PRUEBA_ENSAYO;
const SASKESITA = fileURLToPath(new URL("../../", import.meta.url));
const RESPALDO = join(SASKESITA, "node_modules", ".cache", "ensayo-0036.json");
const VERSION_ENSAYO = "0.0";
const PRUEBA_ENSAYO = "prueba:ensayo-0036-";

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
      // Lo mismo que respalda la suite encendida (B7 T2, tests/helpers/suite-encendida.ts).
      const respaldo = await respaldarEncendido(c);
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
    const r = JSON.parse(readFileSync(RESPALDO, "utf8")) as RespaldoEncendido;
    const c = await conectar();
    try {
      await c.query(leerSql("supabase/reversa/0036_desactivar.sql"));
      expect(await huella(c)).toEqual(r.huella);

      // El resto (config, productos, versión de prueba, avisos y jobs), igual que la suite encendida.
      await restaurarEncendido(c, r, { version: VERSION_ENSAYO, clavePrueba: PRUEBA_ENSAYO, etiqueta: "ensayo" });

      const config = (
        await c.query<{ clave: string; valor: unknown }>(
          "select clave, valor from public.configuracion where clave = any($1)",
          [CLAVES_ENCENDIDO],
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
