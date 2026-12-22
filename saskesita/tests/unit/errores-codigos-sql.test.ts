/**
 * 3i · Guarda contra olvidos: todo código que lanzan las RPC
 * (`raise exception 'X'` o `'error', 'X'`) tiene su mensaje en `codigos.ts`.
 * Si no, el panel o la clienta verían el genérico en vez de la causa.
 *
 * R11 (plan «antes de encender», B2 T1): lee TODAS las migraciones desde la
 * 0036, en orden. Cada bloque nuevo (0046 en adelante) solo agrega sus
 * mensajes a `codigos.ts`; no hace falta tocar esta prueba.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CODIGOS_ERROR, mensajeDeError } from "@/lib/errores/codigos";

const CARPETA = "supabase/migrations";

/**
 * Señales internas que nunca llegan a la clienta ni al panel:
 * - VISTA_PREVIA (0040): `vista_previa_llegada_producto` la lanza y la atrapa
 *   ella misma para deshacer la llegada de prueba.
 */
const SIN_MENSAJE = ["VISTA_PREVIA"];

/** Migraciones con número ≥ 36, en orden. */
const MIGRACIONES = readdirSync(CARPETA)
  .filter((f) => {
    const m = /^(\d{4})_.+\.sql$/.exec(f);
    return m !== null && Number(m[1]) >= 36;
  })
  .sort();

const SQL = MIGRACIONES.map((f) => readFileSync(join(CARPETA, f), "utf8")).join("\n");

/** Solo códigos estables (MAYÚSCULAS_CON_GUION_BAJO): los avisos de guarda y los textos con espacios no. */
function codigosDeLasMigraciones(): string[] {
  const hallados = new Set<string>();
  for (const re of [/raise\s+exception\s+'([^']*)'/gi, /'error'\s*,\s*'([^']*)'/gi]) {
    for (const m of SQL.matchAll(re)) hallados.add(m[1]);
  }
  return [...hallados].filter((c) => /^[A-Z][A-Z0-9_]{3,}$/.test(c)).sort();
}

function tieneMensaje(c: string): boolean {
  return (CODIGOS_ERROR as string[]).includes(c) && mensajeDeError(c) !== mensajeDeError(null);
}

describe("códigos de error de las migraciones desde la 0036", () => {
  it("lee todas las migraciones desde la 0036, en orden, incluidas la 0046, la 0048, la 0049 y la 0050", () => {
    expect(MIGRACIONES[0]).toBe("0036_pedido_confiable.sql");
    expect(MIGRACIONES).toContain("0040_preventas_de_primera.sql");
    expect(MIGRACIONES).toContain("0046_checkout_precios_saldo.sql");
    expect(MIGRACIONES).toContain("0048_postventa_dinero.sql");
    expect(MIGRACIONES).toContain("0049_preventas_avisame.sql");
    expect(MIGRACIONES).toContain("0050_privacidad_boletin_encendido.sql");
    expect(MIGRACIONES).toEqual([...MIGRACIONES].sort());
  });

  it("encuentra los códigos (la regex no se quedó ciega)", () => {
    expect(codigosDeLasMigraciones().length).toBeGreaterThan(80);
  });

  it("cada uno tiene su mensaje propio, salvo las señales internas", () => {
    const sinMensaje = codigosDeLasMigraciones().filter(
      (c) => !SIN_MENSAJE.includes(c) && !tieneMensaje(c),
    );
    expect(sinMensaje).toEqual([]);
  });

  it("SIN_MENSAJE no se queda vieja: cada señal sigue en las migraciones y sigue sin mensaje", () => {
    const codigos = codigosDeLasMigraciones();
    for (const c of SIN_MENSAJE) {
      expect(codigos, c).toContain(c);
      expect(tieneMensaje(c), c).toBe(false);
    }
  });
});
