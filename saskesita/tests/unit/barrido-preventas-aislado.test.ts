/**
 * B7 T1: ninguna prueba de BD CONFIRMA el proceso global de preventas (vencer_anticipos_preventa).
 * Las suites corren en paralelo y ese proceso cancelaba lo que otra tenía a medio probar
 * (preventa-revertir-pena: una pena recién revertida, con el pago reabierto y sin ronda). Para un
 * pedido se usa vencerUno (`_vencer_preventa` de ese pedido); la cola completa se prueba una sola
 * vez, dentro de `revertido` (preventa-vencimiento.test.ts).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TESTS = fileURLToPath(new URL("..", import.meta.url));
const archivos = ["integracion", "rls"].flatMap((d) =>
  readdirSync(join(TESTS, d))
    .filter((f) => f.endsWith(".ts"))
    .map((f) => `${d}/${f}`),
);
const texto = (f: string) => readFileSync(join(TESTS, f), "utf8");

describe("Unit · el proceso global de preventas no se confirma en las pruebas", () => {
  it("nadie lo llama por la API (eso lo confirma)", () => {
    expect(archivos.filter((f) => /rpc\(\s*["']vencer_anticipos_preventa["']/.test(texto(f)))).toEqual([]);
  });

  it("por SQL solo lo corre la prueba de la cola, dentro de revertido", () => {
    const conSql = archivos.filter((f) => /select public\.vencer_anticipos_preventa\(\)/.test(texto(f)));
    expect(conSql).toEqual(["integracion/preventa-vencimiento.test.ts"]);
    const cola = texto("integracion/preventa-vencimiento.test.ts");
    const llamada = cola.indexOf("select public.vencer_anticipos_preventa()");
    expect(cola.lastIndexOf("await revertido(", llamada)).toBeGreaterThan(cola.lastIndexOf("it(", llamada));
  });
});
