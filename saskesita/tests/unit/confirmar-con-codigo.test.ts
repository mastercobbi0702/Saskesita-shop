/**
 * B6 T10 (13, F3/6): el aviso de «listo» es el del momento en que la clienta confirmó. Al elegir «Solo
 * la preventa», la recarga trae el pedido ya sin preventa y CancelarCompra pasa el texto de cancelar
 * todo («Cancelaste tu compra»); el aviso debe seguir diciendo «Cancelaste la preventa». Sin renderer:
 * el componente corre con el arnés de hooks de `_arnes-react.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (o) => ({ ...(await o<typeof import("react")>()), ...(await import("./_arnes-react")).hooks }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { ConfirmarConCodigo } from "@/components/pedido/ConfirmarConCodigo";
import { esperar, montar, pulsar, reiniciar, texto } from "./_arnes-react";

const PREVENTA = "Cancelaste la preventa. Te escribimos por correo.";
const TODO = "Cancelaste tu compra. Te escribimos por correo.";

const props = (listo: string) => ({
  porSesion: true,
  textoBoton: "Cancelar solo mi preventa",
  textoConfirmar: "Confirmar la cancelación",
  listo,
  pedirCodigo: vi.fn(),
  confirmar: vi.fn(async () => ({ ok: true as const })),
});

beforeEach(() => reiniciar());

describe("ConfirmarConCodigo · el aviso de «listo» (B6 T10, 13)", () => {
  it("sigue diciendo lo que se confirmó aunque la recarga cambie `listo`", async () => {
    let a = montar(ConfirmarConCodigo, props(PREVENTA));
    pulsar(a, "Cancelar solo mi preventa");
    a = montar(ConfirmarConCodigo, props(PREVENTA));
    pulsar(a, "Confirmar la cancelación");
    await esperar();
    expect(texto(montar(ConfirmarConCodigo, props(PREVENTA)))).toContain(PREVENTA);
    // La recarga: ya no queda preventa y el padre pasa el texto de cancelar todo.
    const tras = texto(montar(ConfirmarConCodigo, props(TODO)));
    expect(tras).toContain(PREVENTA);
    expect(tras).not.toContain(TODO);
  });
});
