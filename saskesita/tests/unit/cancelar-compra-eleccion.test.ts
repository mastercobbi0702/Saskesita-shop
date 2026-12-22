/**
 * B5-bis T14, revisión (T&C 8.3): en «Mi pedido», cuando lo de existencia aún no sale y se puede elegir
 * entre «Todo el pedido» y «Solo la preventa», lo que se promete sigue a la elección: al elegir solo la
 * preventa ya no dice «Te devolvemos el 100 % de lo que pagaste», sino la 8.3 («Si cancelas solo tu
 * preventa, te devolvemos lo que pagaste por ella.»). Sin renderer: el arnés de hooks de `_arnes-react.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (o) => ({
  ...(await o<typeof import("react")>()),
  ...(await import("./_arnes-react")).hooks,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
vi.mock("@/lib/datos/acciones-mi-pedido", () => ({
  cancelarCompraAction: vi.fn(),
  confirmarRecibidoAction: vi.fn(),
  solicitarCodigoCancelacionAction: vi.fn(),
  solicitarDevolucionAction: vi.fn(),
}));

import { CancelarCompra } from "@/components/pedido/CancelarCompra";
import { ConfirmarConCodigo } from "@/components/pedido/ConfirmarConCodigo";
import type { CancelarMiPedido, EstadoPedido } from "@/lib/mi-pedido/tipos";
import { buscar, montar, reiniciar, texto } from "./_arnes-react";

type Nodo = { type?: unknown; props?: Record<string, unknown> };
type Props = Parameters<typeof CancelarCompra>[0];

const OCHO_TRES =
  "Si cancelas solo tu preventa, te devolvemos lo que pagaste por ella.";
const CIEN = "Te devolvemos el 100 % de lo que pagaste";

const props: Props = {
  numero: "SK-01023",
  estado: "pagado" as EstadoPedido,
  cancelar: {
    puede_cancelar: true,
    solo_preventa: true,
    existencia_enviada: false,
    cancelar_hasta: null,
    devolucion: null,
  } as CancelarMiPedido,
  preventaIds: ["r-preventa"],
  porSesion: true,
  activo: true,
  whatsapp: null,
};

/** La tarjeta «Cancelar» (el hijo que CancelarCompra no invoca: el arnés no baja a los hijos). */
function tarjeta(): unknown {
  const raiz = montar(CancelarCompra, props);
  const [hijo] = buscar(
    raiz,
    (n) =>
      typeof n.type === "function" &&
      (n.type as { name: string }).name === "CancelarODevolver",
  );
  return montar(hijo.type as (p: unknown) => unknown, hijo.props);
}

const radios = (arbol: unknown) =>
  buscar(
    arbol,
    (n) => n.type === "input" && n.props?.type === "radio",
  ) as Nodo[];
const confirmar = (arbol: unknown) =>
  buscar(arbol, (n) => n.type === ConfirmarConCodigo)[0].props!;

describe("«Mi pedido» · lo que se promete sigue a «Todo el pedido» o «Solo la preventa» (8.3)", () => {
  beforeEach(() => reiniciar());

  it("con «Todo el pedido» (lo de antes) promete el 100 %", () => {
    const a = tarjeta();
    expect(radios(a)).toHaveLength(2);
    expect(texto(a)).toContain(CIEN);
    expect(texto(a)).not.toContain(OCHO_TRES);
    expect(confirmar(a).listo).toBe(
      "Cancelaste tu compra. Te escribimos por correo.",
    );
    expect(confirmar(a).textoBoton).toBe("Cancelar mi compra");
  });

  it("al elegir «Solo la preventa» dice la 8.3, no el 100 %, y el botón y la confirmación hablan de la preventa", () => {
    (radios(tarjeta())[1].props!.onChange as () => void)();
    const a = tarjeta();
    expect(texto(a)).toContain(OCHO_TRES);
    expect(texto(a)).not.toContain(CIEN);
    expect(confirmar(a).listo).toBe(
      "Cancelaste la preventa. Te escribimos por correo.",
    );
    expect(confirmar(a).textoBoton).toBe("Cancelar solo mi preventa");
    // De vuelta a «Todo el pedido».
    (radios(a)[0].props!.onChange as () => void)();
    expect(texto(tarjeta())).toContain(CIEN);
  });
});

describe("«Tu devolución» dice lo que pasó con el dinero (B7-bis T1, 3)", () => {
  beforeEach(() => reiniciar());

  /** La caja «Tu devolución» de una devolución ya compensada, con la compensación en `estadoComp`. */
  function caja(estadoComp: Props["compensacionDevolucion"]): string {
    const p: Props = {
      ...props,
      estado: "entregado" as EstadoPedido,
      cancelar: {
        puede_cancelar: false,
        solo_preventa: false,
        cancelar_hasta: null,
        devolucion: {
          id: "d1", estado: "compensada", devolver_hasta: null, enviar_antes_de: null, compensacion_id: "c1",
        },
      } as CancelarMiPedido,
      compensacionDevolucion: estadoComp,
    };
    const raiz = montar(CancelarCompra, p) as Nodo;
    const [hijo] = buscar(raiz, (n) => typeof n.type === "function" && (n.type as { name: string }).name === "CajaDevolucion");
    return texto(montar(hijo.type as (q: unknown) => unknown, hijo.props));
  }

  it("ya en saldo a favor (credito_emitido): no dice «Tu reembolso está en proceso»", () => {
    const t = caja("credito_emitido");
    expect(t).toContain("Recibimos tu pieza. Te devolvimos tu dinero como saldo a favor.");
    expect(t).not.toContain("en proceso");
  });

  it("saldo a favor pendiente de cuenta (invitada): también es saldo a favor, no un reembolso en proceso", () => {
    const t = caja("credito_pendiente_cuenta");
    expect(t).toContain("Recibimos tu pieza. Te devolvimos tu dinero como saldo a favor.");
    expect(t).not.toContain("en proceso");
  });

  it("ya transferido: «Ya te devolvimos tu dinero.»", () => {
    const t = caja("transferido");
    expect(t).toContain("Recibimos tu pieza. Ya te devolvimos tu dinero.");
    expect(t).not.toContain("en proceso");
  });

  it("por transferir (o sin dato): sigue «Tu reembolso está en proceso.»", () => {
    expect(caja("por_transferir")).toContain("Recibimos tu pieza. Tu reembolso está en proceso.");
    expect(caja(null)).toContain("Recibimos tu pieza. Tu reembolso está en proceso.");
  });
});

// B7-ter T2 ([4]): «elige arriba» solo si lo que está por elegir es la compensación DE LA DEVOLUCIÓN.
// Antes bastaba cualquier compensación en esperando_eleccion (una reclamación, el envío…): con el
// dinero de la devolución ya en saldo a favor, la caja decía «elige arriba cómo recibir tu dinero».
describe("«Tu devolución» · «elige arriba» solo con SU compensación por elegir (B7-ter T2, [4])", () => {
  beforeEach(() => reiniciar());

  const ELIGE = "Tu devolución está lista: elige arriba cómo recibir tu dinero.";

  function caja(o: { comp: Props["compensacionDevolucion"]; porElegir: boolean; compensacionId?: string | null }): string {
    const p: Props = {
      ...props,
      estado: "entregado" as EstadoPedido,
      cancelar: {
        puede_cancelar: false,
        solo_preventa: false,
        cancelar_hasta: null,
        devolucion: {
          id: "d1", estado: "compensada", devolver_hasta: null, enviar_antes_de: null,
          compensacion_id: o.compensacionId === undefined ? "c1" : o.compensacionId,
        },
      } as CancelarMiPedido,
      porElegir: o.porElegir,
      compensacionDevolucion: o.comp,
    };
    const raiz = montar(CancelarCompra, p) as Nodo;
    const [hijo] = buscar(raiz, (n) => typeof n.type === "function" && (n.type as { name: string }).name === "CajaDevolucion");
    return texto(montar(hijo.type as (q: unknown) => unknown, hijo.props));
  }

  it("su compensación ya en saldo a favor y OTRA por elegir (una reclamación): no dice «elige arriba»", () => {
    const t = caja({ comp: "credito_emitido", porElegir: true });
    expect(t).not.toContain(ELIGE);
    expect(t).toContain("Recibimos tu pieza. Te devolvimos tu dinero como saldo a favor.");
  });

  it("su compensación ya transferida y otra por elegir: «Ya te devolvimos tu dinero.»", () => {
    const t = caja({ comp: "transferido", porElegir: true });
    expect(t).not.toContain(ELIGE);
    expect(t).toContain("Recibimos tu pieza. Ya te devolvimos tu dinero.");
  });

  it("su compensación por elegir: «elige arriba», aunque no haya otra", () => {
    expect(caja({ comp: "esperando_eleccion", porElegir: true })).toContain(ELIGE);
    expect(caja({ comp: "esperando_eleccion", porElegir: false })).toContain(ELIGE);
  });

  it("sin compensacion_id (renglón viejo): se queda con lo de antes, cualquier compensación por elegir", () => {
    expect(caja({ comp: null, porElegir: true, compensacionId: null })).toContain(ELIGE);
    expect(caja({ comp: null, porElegir: false, compensacionId: null })).toContain(
      "Recibimos tu pieza. Tu reembolso está en proceso.",
    );
  });
});
