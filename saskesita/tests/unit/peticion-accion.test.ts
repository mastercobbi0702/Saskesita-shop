/**
 * B7-bis T2 (10) · `pulsarHasta` (tests/helpers/simulacion.ts) deja de pulsar en cuanto el clic
 * disparó su acción. Antes contaba cualquier POST de la página: la medición de Vercel, un error que
 * se reporta o el RSC de una recarga dejaban el botón sin volver a pulsar, aunque el clic hubiera
 * caído antes de hidratar. Solo cuenta la acción del servidor (POST con `next-action`) o el envío
 * del formulario antes de hidratar (una navegación POST), al mismo origen de la página.
 */
import { describe, expect, it } from "vitest";
import { esPeticionDeLaAccion } from "../helpers/peticion-accion";

const ORIGEN = "http://localhost:3100";

function peticion(o: {
  metodo?: string;
  url?: string;
  cabeceras?: Record<string, string>;
  navegacion?: boolean;
}) {
  return {
    method: () => o.metodo ?? "POST",
    url: () => o.url ?? `${ORIGEN}/panel/pedidos/1`,
    headers: () => o.cabeceras ?? {},
    isNavigationRequest: () => o.navegacion ?? false,
  };
}

describe("Unit · la petición de la acción de un botón (pulsarHasta)", () => {
  it("la acción del servidor: POST al mismo origen con next-action", () => {
    expect(
      esPeticionDeLaAccion(
        peticion({ cabeceras: { "next-action": "7f00ab" } }),
        ORIGEN,
      ),
    ).toBe(true);
  });

  it("el envío del formulario antes de hidratar: una navegación POST al mismo origen", () => {
    expect(esPeticionDeLaAccion(peticion({ navegacion: true }), ORIGEN)).toBe(
      true,
    );
  });

  it("otro POST del mismo origen (sin next-action ni navegación) no cuenta", () => {
    expect(
      esPeticionDeLaAccion(
        peticion({ url: `${ORIGEN}/_vercel/insights/event` }),
        ORIGEN,
      ),
    ).toBe(false);
    expect(
      esPeticionDeLaAccion(
        peticion({ url: `${ORIGEN}/monitoring`, cabeceras: { rsc: "1" } }),
        ORIGEN,
      ),
    ).toBe(false);
  });

  it("un POST a otro origen no cuenta, aunque traiga next-action", () => {
    expect(
      esPeticionDeLaAccion(
        peticion({
          url: "https://o0.ingest.sentry.io/api/1/envelope/",
          cabeceras: { "next-action": "x" },
        }),
        ORIGEN,
      ),
    ).toBe(false);
  });

  it("un GET no cuenta (la recarga de la página, el RSC de una navegación)", () => {
    expect(
      esPeticionDeLaAccion(
        peticion({ metodo: "GET", navegacion: true }),
        ORIGEN,
      ),
    ).toBe(false);
  });
});
