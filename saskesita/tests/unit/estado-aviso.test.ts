/**
 * B6 T7 · Estado del Aviso de privacidad en /panel/legales: lo que devuelve
 * `pendientes_aviso_privacidad()` (0050), arriba del editor del aviso. Lista
 * vacía: listo para encender; con faltas: cada una sin el prefijo
 * `aviso_privacidad: ` que usa el encendido; si la lectura falla, lo dice.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EstadoAviso } from "@/app/panel/legales/_componentes/estado-aviso";

const html = (pendientes: string[] | null) => renderToStaticMarkup(createElement(EstadoAviso, { pendientes }));

describe("EstadoAviso", () => {
  it("sin faltas: listo para encender", () => {
    const h = html([]);
    expect(h).toContain("Aviso de privacidad listo para encender la tienda ✓");
    expect(h).not.toContain("necesita");
  });

  it("con faltas: el encabezado y cada punto sin el prefijo aviso_privacidad", () => {
    const h = html([
      "aviso_privacidad: tiene texto entre corchetes del borrador: [NOMBRE COMERCIAL]. Cámbialo por el texto final o bórralo y guárdalo",
      "aviso_privacidad: debe decir «Vigente desde el 15 de enero de 2027», la fecha que citan los Términos: corrige la fecha del aviso y guárdalo",
    ]);
    expect(h).toContain("Antes de encender la tienda, el Aviso de privacidad necesita:");
    expect(h).toContain(
      "<li>tiene texto entre corchetes del borrador: [NOMBRE COMERCIAL]. Cámbialo por el texto final o bórralo y guárdalo</li>",
    );
    expect(h).toContain(
      "<li>debe decir «Vigente desde el 15 de enero de 2027», la fecha que citan los Términos: corrige la fecha del aviso y guárdalo</li>",
    );
    expect(h).not.toContain("aviso_privacidad:");
    expect(h).not.toContain("listo para encender");
  });

  it("si no se pudo revisar, lo dice (no lo calla ni lo da por listo)", () => {
    const h = html(null);
    expect(h).toContain("No se pudo revisar el Aviso de privacidad. Recarga la página.");
    expect(h).not.toContain("listo para encender");
  });
});
