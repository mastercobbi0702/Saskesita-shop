/**
 * B7-bis T2 (CI nocturno 50709318254, detalle-pedido.dinero:220): en el panel, una fecha que se
 * deja vacía («vacía = hoy») se mandaba con la fecha del NAVEGADOR. La base la compara con hoy en
 * la tienda (America/Mexico_City): con el navegador en UTC a las 01:43 del 21 (19:43 del 20 en la
 * tienda) mandaba el 21, una fecha «futura», y cancelar pedía «Falta la constancia».
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fechaOHoy } from "@/app/panel/_componentes/ahora-local";

describe("fechaOHoy · la fecha vacía es hoy en la tienda, no en el navegador", () => {
  const zonaAntes = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = "UTC";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T01:43:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    if (zonaAntes === undefined) delete process.env.TZ;
    else process.env.TZ = zonaAntes;
  });

  it("vacía: con el navegador en UTC a las 01:43 del 21, en la tienda todavía es el 20", () => {
    expect(fechaOHoy("")).toBe("2026-12-20");
  });

  it("escrita: se respeta tal cual", () => {
    expect(fechaOHoy("2026-12-18")).toBe("2026-12-18");
  });

  it("acepta el instante para probarla sin relojes falsos", () => {
    expect(fechaOHoy("", new Date("2026-12-21T06:30:00Z"))).toBe("2026-12-21");
  });
});
