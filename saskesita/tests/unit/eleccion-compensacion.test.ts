/**
 * B4-bis T17 (n.º 1; T&C 9.4): en «Mi pedido», la CLABE de una bonificación se pide «para enviarte tu
 * bonificación», no «el reembolso». Sin renderer: el componente corre con el arnés de hooks de
 * `_arnes-react.ts` para elegir la transferencia y ver la casilla y el aviso de consentimiento.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (o) => ({ ...(await o<typeof import("react")>()), ...(await import("./_arnes-react")).hooks }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/link", () => ({ default: () => null }));
vi.mock("@/lib/datos/acciones-mi-pedido", () => ({
  elegirCompensacionAction: vi.fn(),
  pedirCodigoConfirmacionAction: vi.fn(),
  reclamarCreditoAction: vi.fn(),
}));

import { EleccionCompensacion } from "@/components/pedido/EleccionCompensacion";
import type { CompensacionMiPedido } from "@/lib/mi-pedido/tipos";
import { buscar, esperar, montar, reiniciar, texto } from "./_arnes-react";

type Props = Record<string, unknown>;
const props = (n: { props?: Props } | undefined) => n!.props!;

const comp = (extra: Partial<CompensacionMiPedido> = {}): CompensacionMiPedido => ({
  id: "c1", causa: "bonificacion", monto_de_pago: 100, monto_de_saldo: 0, bono_pct: 0,
  opciones: ["reembolso", "credito"], estado: "esperando_eleccion", requiere_codigo: true,
  requiere_sesion: false, sin_caducidad: false, reembolso_por: "transferencia", ...extra,
});
const p = (c: CompensacionMiPedido) => ({
  numero: "SK-01023", c, porSesion: false, haySesion: false, activo: true, consentimientoClabe: true,
});

/** Elige la transferencia y llena la CLABE, el titular y el banco; devuelve el árbol. */
function conTransferencia(c: CompensacionMiPedido) {
  let a = montar(EleccionCompensacion, p(c));
  const radio = buscar(a, (n) => n.type === "input" && props(n).type === "radio" && props(n).value === "reembolso")[0];
  (props(radio).onChange as () => void)();
  a = montar(EleccionCompensacion, p(c));
  const campos = buscar(a, (n) => n.type === "input" && props(n).type !== "radio" && props(n).type !== "checkbox");
  for (const [i, v] of ["012180001234567899", "Ana Pérez", "BBVA"].entries())
    (props(campos[i]).onChange as (e: unknown) => void)({ target: { value: v } });
  return montar(EleccionCompensacion, p(c));
}

beforeEach(() => reiniciar());

describe("EleccionCompensacion · la CLABE de una bonificación (B4-bis T17)", () => {
  it("la casilla dice «para enviarme esta bonificación», no «este reembolso»", () => {
    const t = texto(conTransferencia(comp()));
    expect(t).toContain("solo para enviarme esta bonificación");
    expect(t).not.toContain("reembolso");
  });

  it("sin la casilla, el aviso dice «Para enviarte tu bonificación…»", async () => {
    const a = conTransferencia(comp());
    (props(buscar(a, (n) => n.type === "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
    await esperar();
    expect(texto(montar(EleccionCompensacion, p(comp())))).toContain(
      "Para enviarte tu bonificación necesitamos tu consentimiento para usar tu CLABE.",
    );
  });

  it("en un reembolso sigue diciendo «este reembolso»", async () => {
    const c = comp({ causa: "revocacion" });
    const a = conTransferencia(c);
    expect(texto(a)).toContain("solo para enviarme este reembolso");
    (props(buscar(a, (n) => n.type === "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
    await esperar();
    expect(texto(montar(EleccionCompensacion, p(c)))).toContain(
      "Para enviarte el reembolso necesitamos tu consentimiento para usar tu CLABE.",
    );
  });
});
