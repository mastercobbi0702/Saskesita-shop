/** Fase 3g · `exigirMismoOrigen`: segunda barrera CSRF de las Server Actions nuevas. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const cab = vi.hoisted(() => ({ h: new Headers() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => cab.h }));

import { exigirMismoOrigen } from "@/lib/seguridad/origen";

beforeEach(() => {
  cab.h = new Headers();
});

describe("exigirMismoOrigen", () => {
  it("pasa con Origin del mismo host", async () => {
    cab.h = new Headers({ origin: "https://saskesitashop.com.mx", host: "saskesitashop.com.mx" });
    await expect(exigirMismoOrigen()).resolves.toBeUndefined();
  });

  it("usa el primer x-forwarded-host detrás del proxy", async () => {
    cab.h = new Headers({
      origin: "https://saskesitashop.com.mx",
      host: "interno.vercel.app",
      "x-forwarded-host": "saskesitashop.com.mx, otro",
    });
    await expect(exigirMismoOrigen()).resolves.toBeUndefined();
  });

  it("rechaza otro origen, sin Origin o con Origin inválido", async () => {
    cab.h = new Headers({ origin: "https://malo.example", host: "saskesitashop.com.mx" });
    await expect(exigirMismoOrigen()).rejects.toThrow("ORIGEN_INVALIDO");
    cab.h = new Headers({ host: "saskesitashop.com.mx" });
    await expect(exigirMismoOrigen()).rejects.toThrow("ORIGEN_INVALIDO");
    cab.h = new Headers({ origin: "null", host: "saskesitashop.com.mx" });
    await expect(exigirMismoOrigen()).rejects.toThrow("ORIGEN_INVALIDO");
  });
});
