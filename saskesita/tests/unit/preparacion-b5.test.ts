/**
 * B5 T0 · Preparación del bloque preventas-avisame.
 *
 * - La 0049 nace con la estructura de R2 (begin;/commit; en su propia línea,
 *   lock_timeout, guarda y notify antes del commit) y su guarda pide lo que el
 *   bloque toma de 0036/0039/0040/0042 y lo que dejó la 0048 (guarda de cadena).
 * - `tests/helpers/preventas-bd.ts` trae los ayudantes de BD de las preventas
 *   SIN vitest, para que las E2E de Playwright los usen: ni él ni nada de lo
 *   que importa (directa o indirectamente) importa vitest. `preventas.ts` los
 *   reexporta y ya no los define (una sola copia).
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRACION = "supabase/migrations/0049_preventas_avisame.sql";
const HELPERS = "tests/helpers";

const MOVIDAS = [
  "confirmado",
  "vencerSaldo",
  "TRES_AVISOS",
  "entregarAvisosSaldo",
  "terminosConL2",
  "fijarRegla",
  "vencerUno",
  "fechaCentro",
];

/** Rutas de los `import … from "…"` y `export … from "…"` de un archivo. */
function importsDe(texto: string): string[] {
  return [...texto.matchAll(/^(?:import|export)\b[^;]*?\bfrom\s+"([^"]+)"/gm)].map((m) => m[1]);
}

/** Archivos .ts locales alcanzables desde `archivo` por imports relativos. */
function alcanzables(archivo: string, vistos = new Set<string>()): Set<string> {
  if (vistos.has(archivo)) return vistos;
  vistos.add(archivo);
  for (const ruta of importsDe(readFileSync(archivo, "utf8"))) {
    if (!ruta.startsWith(".")) continue;
    alcanzables(join(dirname(archivo), `${ruta}.ts`), vistos);
  }
  return vistos;
}

describe("0049_preventas_avisame.sql: estructura de R2", () => {
  const sql = existsSync(MIGRACION) ? readFileSync(MIGRACION, "utf8") : "";

  it("existe", () => {
    expect(existsSync(MIGRACION)).toBe(true);
  });

  it("begin; y commit; en su propia línea, una vez cada uno, con lock_timeout de 5 s", () => {
    expect(sql.match(/^begin;$/gm)).toHaveLength(1);
    expect(sql.match(/^commit;$/gm)).toHaveLength(1);
    expect(sql).toMatch(/^begin;\nset local lock_timeout = '5s';$/m);
  });

  it("recarga el esquema de PostgREST justo antes del commit, al final del archivo", () => {
    // Sin la bandera m: `$` es el fin del archivo, no el de cualquier línea.
    expect(sql).toMatch(/\nnotify pgrst, 'reload schema';\ncommit;\s*$/);
  });

  it("la guarda pide lo que el bloque toma de 0036/0039/0040/0042 y lo que dejó la 0048", () => {
    const guarda = /^do \$\$ begin\n[\s\S]*?\nend \$\$;$/m.exec(sql)?.[0] ?? "";
    for (const firma of [
      "public._revertir_pena_preventa(uuid,date)",
      "public.descartar_oferta_retraso(uuid,text,text)",
      "public._avisame_por_inventario()",
      "public.cambiar_fecha_estimada(uuid,date,text)",
      "public.tareas_hoy()", // B5 T12 (7)
      "public.disparar_avisos()", // B5-bis T15 (5)
      "public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])",
    ]) {
      expect(guarda).toContain(`to_regprocedure('${firma}')`);
    }
    expect(guarda).toContain("GUARDA_0049");
  });
});

describe("tests/helpers/preventas-bd.ts: ayudantes de BD sin vitest", () => {
  const bd = join(HELPERS, "preventas-bd.ts");
  const texto = existsSync(bd) ? readFileSync(bd, "utf8") : "";

  it("solo importa pg, ./limpieza y ./pedido-y-pago", () => {
    expect(existsSync(bd)).toBe(true);
    expect(new Set(importsDe(texto))).toEqual(new Set(["pg", "./limpieza", "./pedido-y-pago"]));
  });

  it("nada de lo que importa, ni indirectamente, importa vitest", () => {
    expect(existsSync(bd)).toBe(true);
    const conVitest = [...alcanzables(bd)].filter((f) =>
      importsDe(readFileSync(f, "utf8")).some((r) => r === "vitest" || r.startsWith("vitest/")),
    );
    expect(conVitest).toEqual([]);
  });

  it("exporta los ayudantes movidos", () => {
    for (const nombre of MOVIDAS) {
      expect(texto).toMatch(new RegExp(`^export (?:async function|function|const) ${nombre}\\b`, "m"));
    }
  });

  it("preventas.ts los reexporta y ya no los define", () => {
    const viejo = readFileSync(join(HELPERS, "preventas.ts"), "utf8");
    expect(viejo).toMatch(/^export \* from "\.\/preventas-bd";$/m);
    for (const nombre of MOVIDAS) {
      expect(viejo).not.toMatch(new RegExp(`^export (?:async function|function|const) ${nombre}\\b`, "m"));
    }
  });
});
