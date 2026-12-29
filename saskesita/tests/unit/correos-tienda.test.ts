/**
 * P4·T9 · Chat (diseño 9, decisión 19): el aviso «Tienes un mensaje nuevo» llega a «Correos de la tienda». La
 * tarjeta de Configuración dice qué avisos reciben esos correos: ahora también los mensajes sin leer.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (o) => ({ ...(await o<typeof import("react")>()), ...(await import("./_arnes-react")).hooks }));
// Server Actions (importan server-only) y el diálogo del panel: aquí solo importa el texto de la tarjeta.
vi.mock("@/lib/datos/acciones-config", () => ({
  agregarDiaInhabilAction: vi.fn(),
  enviarPruebaCorreoAction: vi.fn(),
  guardarConfigAction: vi.fn(),
  guardarReglasLegalesAction: vi.fn(),
}));
vi.mock("@/app/panel/_componentes/confirmacion", () => ({ pedirConfirmacion: vi.fn(async () => true) }));

import { montar, reiniciar } from "./_arnes-react";
import { FormCorreosTienda } from "@/app/panel/configuracion/_componentes/formularios-fase3";

beforeEach(() => reiniciar());

describe("«Correos de la tienda»", () => {
  it("dice que esos correos reciben los mensajes sin leer, y lo demás que ya decía", () => {
    const arbol = montar(FormCorreosTienda, {
      inicial: { pausado: false, correos_tienda: ["tienda@saskesita.test"] },
      pruebas: { ok: true, filas: [], total: 0 },
    }) as { props: { id: string; titulo: string; descripcion: string } };
    expect(arbol.props).toMatchObject({
      id: "correos",
      titulo: "Correos de la tienda",
      descripcion:
        "Reciben los avisos de la tienda: pedido nuevo, comprobante, reembolso por transferir, mensajes sin leer " +
        "y el resumen diario. El encendido exige al menos un correo y las dos pruebas enviadas.",
    });
  });
});
