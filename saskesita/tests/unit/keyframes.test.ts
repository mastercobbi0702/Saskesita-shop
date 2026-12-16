/**
 * Guardia E9 (Sección 6 §3.11): los @keyframes que se publican solo animan
 * transform u opacity. El trinquete la corre sobre el CSS del build.
 */
import { describe, expect, it } from "vitest";
import { propiedadesNoPermitidas } from "../../scripts/perf/keyframes.mjs";

describe("propiedadesNoPermitidas", () => {
  it("acepta transform, translate, scale, rotate, opacity y la curva por fotograma", () => {
    const css =
      "@keyframes a{0%{transform:scale(1);opacity:0}50%{translate:0 4px;scale:1.1;rotate:3deg;animation-timing-function:ease}to{opacity:1}}";
    expect(propiedadesNoPermitidas(css)).toEqual([]);
  });

  it("señala cada propiedad prohibida con su keyframes, también con prefijo -webkit-", () => {
    const css =
      "x{color:red}@keyframes mal{from{width:0;opacity:0}to{width:10px}}@-webkit-keyframes otro{to{top:3px}}";
    expect(propiedadesNoPermitidas(css)).toEqual(["mal: width", "mal: width", "otro: top"]);
  });

  it("no confunde reglas normales ni @media con keyframes", () => {
    const css = "@media (prefers-reduced-motion:no-preference){.a{animation:b 1s}@keyframes b{to{opacity:1}}}.c{width:1px}";
    expect(propiedadesNoPermitidas(css)).toEqual([]);
  });
});
