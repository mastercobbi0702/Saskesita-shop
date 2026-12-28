/**
 * Parte 1 (0051) · /panel/buscar (diseño, «Pantallas» 2): sin texto útil solo la ayuda; con el número de un
 * solo pedido, directo a su detalle; si no, «Pedidos» y, solo para la administradora, «Clientas» (cada una
 * enlaza a su ficha), con la nota cuando una sección llega al tope de 30; sin resultados, «No encontramos
 * nada con "…"» y la ayuda. Las capas de datos y el redirect van simulados.
 */
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FilaClientaPanel, FilaPedidoPanel } from "@/lib/datos/buscar-panel";

const m = vi.hoisted(() => ({
  requiereRol: vi.fn(),
  buscarPedidosPanel: vi.fn(),
  buscarClientasPanel: vi.fn(),
}));
vi.mock("@/lib/auth/roles", () => ({ requiereRol: m.requiereRol }));
vi.mock("@/lib/datos/buscar-panel", () => ({
  buscarPedidosPanel: m.buscarPedidosPanel,
  buscarClientasPanel: m.buscarClientasPanel,
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));
vi.mock("next/link", async () => {
  const { createElement: ce } = await import("react");
  return {
    default: (p: { href: string; className?: string; "aria-label"?: string; children?: ReactNode }) =>
      ce("a", { href: p.href, className: p.className, "aria-label": p["aria-label"] }, p.children),
  };
});

const { default: PaginaBuscar } = await import("@/app/panel/buscar/page");

const AYUDA = "Escribe el número de pedido, el correo, el nombre o el teléfono (al menos 2 letras o números).";
const AFINAR = "Mostramos los 30 más recientes. Escribe algo más para afinar la búsqueda.";

function pedido(id: string, numero: string, extra: Partial<FilaPedidoPanel> = {}): FilaPedidoPanel {
  return {
    id,
    numero,
    nombreDestinatario: "Ana María López",
    email: "ana@saskesita.test",
    telefono: "+52 744 123 4567",
    estado: "pendiente_pago",
    metodoPago: "transferencia_manual",
    total: 350,
    creadoEn: "2026-12-20T18:00:00+00:00",
    comoInvitada: false,
    ...extra,
  };
}
const CLIENTA: FilaClientaPanel = {
  id: "c1",
  nombre: "Ana María López",
  email: "ana@saskesita.test",
  telefono: null,
  creadoEn: "2026-11-02T17:00:00+00:00",
  pedidos: 3,
};

async function html(q: string | string[] | undefined): Promise<string> {
  return renderToStaticMarkup(createElement("div", null, await PaginaBuscar({ searchParams: Promise.resolve({ q }) })));
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requiereRol.mockResolvedValue({ activo: true, rol: "administradora" });
  m.buscarPedidosPanel.mockResolvedValue([]);
  m.buscarClientasPanel.mockResolvedValue([]);
});

describe("/panel/buscar", () => {
  it("sin texto útil: solo la ayuda y no busca", async () => {
    for (const q of [undefined, "", "   ", "¿?", "a"]) {
      const h = await html(q);
      expect(h, String(q)).toContain(AYUDA);
      expect(h).not.toContain("Resultados para");
    }
    expect(m.buscarPedidosPanel).not.toHaveBeenCalled();
    expect(m.buscarClientasPanel).not.toHaveBeenCalled();
    expect(m.requiereRol).toHaveBeenCalledWith(["administradora", "auxiliar"]);
  });

  it("un número que da un solo pedido lleva a su detalle", async () => {
    m.buscarPedidosPanel.mockResolvedValue([pedido("p1", "SK-00042")]);
    await expect(html("sk42")).rejects.toThrow("REDIRECT /panel/pedidos/p1");
    // El número escrito tal cual gana aunque haya otro con los mismos dígitos.
    m.buscarPedidosPanel.mockResolvedValue([pedido("p1", "SK-00042"), pedido("p2", "#42")]);
    await expect(html("#42")).rejects.toThrow("REDIRECT /panel/pedidos/p2");
    expect(m.buscarClientasPanel).not.toHaveBeenCalled();
  });

  it("un número con dos pedidos posibles da la lista", async () => {
    m.buscarPedidosPanel.mockResolvedValue([pedido("p1", "SK-00042"), pedido("p2", "#42")]);
    const h = await html("42");
    expect(h).toContain("Pedidos (2)");
    expect(h).toContain('href="/panel/pedidos/p1"');
    expect(h).toContain('aria-label="Ver el pedido #SK-00042"');
    expect(h).toContain('aria-label="Ver el pedido #42"');
  });

  it("la auxiliar no ve clientas ni se buscan", async () => {
    m.requiereRol.mockResolvedValue({ activo: true, rol: "auxiliar" });
    m.buscarPedidosPanel.mockResolvedValue([pedido("p1", "SK-00042")]);
    const h = await html("ana");
    expect(h).toContain("Pedidos (1)");
    expect(h).not.toContain("Clientas (");
    expect(h).not.toContain("/panel/clientes/");
    expect(m.buscarClientasPanel).not.toHaveBeenCalled();
  });

  it("la administradora ve pedidos y clientas, la nota del tope y el enlace a la ficha", async () => {
    m.buscarPedidosPanel.mockResolvedValue(Array.from({ length: 30 }, (_, i) => pedido(`p${i}`, `SK-${10000 + i}`)));
    m.buscarClientasPanel.mockResolvedValue([CLIENTA]);
    const h = await html("ana lopez");
    expect(h).toContain("Resultados para «ana lopez»");
    expect(h).toContain("Pedidos (30)");
    expect(h).toContain("Clientas (1)");
    expect(h.split(AFINAR)).toHaveLength(2); // la nota, solo en Pedidos
    expect(h).toContain('<a href="/panel/clientes/c1"');
    expect(h).toContain("Ana María López");
    expect(h).toContain("Sin teléfono");
    expect(h).toContain("Recibe");
    expect(h).toContain("$350.00");
  });

  it('sin resultados: «No encontramos nada con "…"» y la ayuda', async () => {
    const h = await html("zqxjw");
    expect(h).toContain("No encontramos nada con &quot;zqxjw&quot;.");
    expect(h).toContain(AYUDA);
    expect(h).not.toContain("Pedidos (");
  });

  it("busca con el texto recortado", async () => {
    await html(["  ana lopez  ", "otra"]);
    expect(m.buscarPedidosPanel).toHaveBeenCalledWith("ana lopez");
    expect(m.buscarClientasPanel).toHaveBeenCalledWith("ana lopez");
  });
});
