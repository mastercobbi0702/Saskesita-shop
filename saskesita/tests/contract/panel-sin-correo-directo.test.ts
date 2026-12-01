/**
 * 3i · Las acciones del panel ya no mandan correo directo: las RPC encolan el
 * aviso y la bandeja (`procesarAvisos`) lo manda (mapa R20/C12). Prueba estática
 * del código fuente: se agrega cada módulo al reescribirlo (el último,
 * acciones-preventa, en la Tarea 12).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const MODULOS = [
  "acciones-admin",
  "acciones-revision",
  "acciones-enlaces-panel",
  "acciones-cancelacion",
  "acciones-envios",
  "acciones-preventa",
];

describe("acciones del panel sin correo directo", () => {
  it.each(MODULOS)("%s no importa @/lib/correo ni llama enviarCorreo", (modulo) => {
    const codigo = readFileSync(resolve(__dirname, `../../src/lib/datos/${modulo}.ts`), "utf8");
    expect(codigo).not.toMatch(/@\/lib\/correo/);
    expect(codigo).not.toMatch(/\benviarCorreo\b|\bcorreoActivo\b/);
  });
});
