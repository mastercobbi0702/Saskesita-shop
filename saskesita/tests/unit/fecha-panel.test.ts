/**
 * B7-bis T2 (CI nocturno 50709318254, detalle-pedido.dinero:220): en el panel, una fecha que se
 * deja vacía («vacía = hoy») se mandaba con la fecha del NAVEGADOR. La base la compara con hoy en
 * la tienda (America/Mexico_City): con el navegador en UTC a las 01:43 del 21 (19:43 del 20 en la
 * tienda) mandaba el 21, una fecha «futura», y cancelar pedía «Falta la constancia».
 * Lo mismo con el tope (`max`) de los calendarios de solo fecha: era la fecha del navegador, así
 * que con el navegador adelantado dejaba elegir «mañana» en la tienda (y la base lo rechazaba) y
 * con el navegador atrasado no dejaba elegir hoy (revisión de T2).
 * B7-ter T2 ([6]): la fecha vacía ya no la calcula el navegador (era `fechaOHoy`): la pone el
 * servidor (acciones-cancelacion.ts; lo prueba tests/contract/acciones-detalle.test.ts). Aquí queda el tope.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("Calendarios de solo fecha del panel · el tope es hoy en la tienda", () => {
  const PANEL = fileURLToPath(new URL("../../src/app/panel", import.meta.url));
  const archivos = (readdirSync(PANEL, { recursive: true }) as string[])
    .filter((n) => n.endsWith(".tsx"))
    .map((n) => ({ nombre: n, texto: readFileSync(join(PANEL, n), "utf8") }));

  it("lee los formularios del panel con calendario de solo fecha", () => {
    const conFecha = archivos.filter((a) => a.texto.includes('type="date"')).map((a) => a.nombre);
    expect(conFecha).toEqual(
      expect.arrayContaining([
        join("pedidos", "[id]", "_componentes", "cancelar-pedido.tsx"),
        join("validacion-pagos", "_componentes", "adjuntar-comprobante.tsx"),
        join("validacion-pagos", "_componentes", "acciones-ronda.tsx"),
      ]),
    );
  });

  it("ninguno corta la hora del navegador para sacar la fecha de hoy (`ahora?.slice(0, 10)`)", () => {
    const cortes = archivos.flatMap((a) =>
      a.texto
        .split("\n")
        .map((linea, i) => ({ linea, i }))
        .filter(({ linea }) => /ahora(Local\(\))?\??\.slice\(0,\s*10\)/.test(linea))
        .map(({ linea, i }) => `${a.nombre}:${i + 1}: ${linea.trim()}`),
    );
    expect(cortes).toEqual([]);
  });
});
