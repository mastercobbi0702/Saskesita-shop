/**
 * 3i · Guarda contra olvidos: todo código que las RPC de la 0036 lanzan
 * (`raise exception 'X'` o `'error', 'X'`) tiene su mensaje en `codigos.ts`.
 * Si no, el panel o la clienta verían el genérico en vez de la causa.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CODIGOS_ERROR, mensajeDeError } from "@/lib/errores/codigos";

const SQL = readFileSync("supabase/migrations/0036_pedido_confiable.sql", "utf8");

/** Solo códigos estables (MAYÚSCULAS_CON_GUION_BAJO): los avisos de guarda y los textos con espacios no. */
function codigosDeLaMigracion(): string[] {
  const hallados = new Set<string>();
  for (const re of [/raise\s+exception\s+'([^']*)'/gi, /'error'\s*,\s*'([^']*)'/gi]) {
    for (const m of SQL.matchAll(re)) hallados.add(m[1]);
  }
  return [...hallados].filter((c) => /^[A-Z][A-Z0-9_]{3,}$/.test(c)).sort();
}

describe("códigos de error de la 0036", () => {
  it("encuentra los códigos (la regex no se quedó ciega)", () => {
    expect(codigosDeLaMigracion().length).toBeGreaterThan(80);
  });

  it("cada uno tiene su mensaje propio", () => {
    const sinMensaje = codigosDeLaMigracion().filter(
      (c) => !(CODIGOS_ERROR as string[]).includes(c) || mensajeDeError(c) === mensajeDeError(null),
    );
    expect(sinMensaje).toEqual([]);
  });
});
