import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatearInstante } from "@/lib/fechas";
import { fechaCorta } from "@/app/cuenta/_componentes/fecha";

/**
 * Fechas en la HORA DE LA TIENDA (America/Mexico_City), no en la del servidor.
 *
 * Vercel corre en UTC: sin `timeZone` explícito, un pedido hecho el 6 de
 * noviembre a las 7:30 p. m. (01:30 UTC del día 7) se mostraba en el panel, en
 * Mi cuenta, en la confirmación y en el ticket como "7 nov", y la hora de cada
 * pago salía 6 h adelantada. Forzamos TZ=UTC para reproducir ese servidor (en la
 * Mac de desarrollo, en hora del Centro, el defecto no se ve).
 */
let tzOriginal: string | undefined;
beforeAll(() => {
  tzOriginal = process.env.TZ;
  process.env.TZ = "UTC";
});
afterAll(() => {
  if (tzOriginal === undefined) delete process.env.TZ;
  else process.env.TZ = tzOriginal;
});

/** ICU separa "p.m." con un espacio especial; lo normalizamos para comparar. */
const normalizar = (s: string) => s.replace(/\s/g, " ");

describe("Unit · fechas en la hora de la tienda", () => {
  it("un pedido de las 7:30 p. m. (01:30 UTC del día siguiente) conserva su día", () => {
    expect(
      formatearInstante("2026-11-07T01:30:00Z", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    ).toBe("6 nov 2026");
  });

  it("la hora de un pago se muestra en hora de la tienda, no en UTC", () => {
    // 20:11 UTC = 14:11 en el Centro de México.
    expect(
      normalizar(
        formatearInstante("2026-11-06T20:11:00Z", {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        }),
      ),
    ).toBe("6 nov, 02:11 p.m.");
  });

  it("Mi cuenta (fechaCorta) usa la hora de la tienda", () => {
    expect(fechaCorta("2026-11-07T01:30:00Z")).toBe("6 nov 2026");
  });
});
