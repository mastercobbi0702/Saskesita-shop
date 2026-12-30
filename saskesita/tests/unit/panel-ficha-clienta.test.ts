/**
 * Parte 1 (0051) · La ficha de clienta (/panel/clientes/[id]; diseño, «Pantallas» 3): solo la administradora;
 * un id que no existe da notFound; sus datos, el saldo a favor vigente y los puntos, las direcciones con la
 * principal marcada y todos sus pedidos, los de invitada marcados «como invitada» con su nota. Y /panel/clientes
 * enlaza el nombre de cada clienta a su ficha (diseño, «Pantallas» 4). Las capas de datos van simuladas.
 */
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FilaPedidoPanel } from "@/lib/datos/buscar-panel";
import type { FichaClienta } from "@/lib/datos/clientas-admin";

const m = vi.hoisted(() => ({
  requiereRol: vi.fn(),
  obtenerFichaClienta: vi.fn(),
  pedidosDeClientaPanel: vi.fn(),
  listarClientes: vi.fn(),
  obtenerConfigCheckout: vi.fn(),
}));
vi.mock("@/lib/auth/roles", () => ({ requiereRol: m.requiereRol }));
vi.mock("@/lib/datos/clientas-admin", () => ({
  obtenerFichaClienta: m.obtenerFichaClienta,
  pedidosDeClientaPanel: m.pedidosDeClientaPanel,
}));
vi.mock("@/lib/datos/reportes-admin", () => ({ listarClientes: m.listarClientes }));
// Chat (P4·T7): «Escribirle a la clienta» sale con la tienda encendida; el botón es de cliente.
vi.mock("@/lib/datos/config-publica", () => ({ obtenerConfigCheckout: m.obtenerConfigCheckout }));
vi.mock("@/app/panel/_componentes/escribirle-clienta", async () => {
  const { createElement: ce } = await import("react");
  return {
    EscribirleClienta: (p: { clienteId: string | null; pedidoId: string | null }) =>
      ce("button", { "data-escribirle": `${p.clienteId}|${p.pedidoId}` }, "Escribirle a la clienta"),
  };
});
vi.mock("@/components/ui/Paginacion", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));
vi.mock("next/link", async () => {
  const { createElement: ce } = await import("react");
  return {
    default: (p: { href: string; className?: string; "aria-label"?: string; children?: ReactNode }) =>
      ce("a", { href: p.href, className: p.className, "aria-label": p["aria-label"] }, p.children),
  };
});

const { default: PaginaFicha } = await import("@/app/panel/clientes/[id]/page");
const { default: PaginaClientes } = await import("@/app/panel/clientes/page");

const NOTA = "Los marcados «como invitada» los hizo sin entrar a su cuenta, con su mismo correo o teléfono.";
const FICHA: FichaClienta = {
  id: "c1",
  nombre: "Ana María López",
  email: "ana@saskesita.test",
  telefono: "+52 744 123 4567",
  proveedorLogin: "google",
  creadoEn: "2026-11-02T17:00:00+00:00",
  puntos: 120,
  saldoVigente: 160.5,
  saldos: [
    { monto: 110, expiraEn: "2027-03-31" },
    { monto: 50.5, expiraEn: null },
  ],
  direcciones: [
    {
      id: "d2",
      cliente_id: "c1",
      nombre_destinatario: "Ana María López",
      calle: "Costera Miguel Alemán 123",
      ciudad: "Acapulco",
      estado: "Guerrero",
      cp: "39300",
      telefono: null,
      es_principal: true,
      creado_en: "2026-11-05T00:00:00+00:00",
    },
    {
      id: "d1",
      cliente_id: "c1",
      nombre_destinatario: "Lucía López",
      calle: "Av. Cuauhtémoc 45",
      ciudad: "Chilpancingo",
      estado: "Guerrero",
      cp: "39000",
      telefono: null,
      es_principal: false,
      creado_en: "2026-11-03T00:00:00+00:00",
    },
  ],
};
function pedido(id: string, numero: string, comoInvitada: boolean): FilaPedidoPanel {
  return {
    id,
    numero,
    nombreDestinatario: "Ana María López",
    email: "ana@saskesita.test",
    telefono: null,
    estado: "pagado",
    metodoPago: "transferencia_manual",
    total: 350,
    creadoEn: "2026-12-20T18:00:00+00:00",
    comoInvitada,
  };
}

const ficha = async (id = "c1") =>
  renderToStaticMarkup(createElement("div", null, await PaginaFicha({ params: Promise.resolve({ id }) })));

beforeEach(() => {
  vi.clearAllMocks();
  m.requiereRol.mockResolvedValue({ activo: true, rol: "administradora" });
  m.obtenerFichaClienta.mockResolvedValue(FICHA);
  m.pedidosDeClientaPanel.mockResolvedValue([]);
  m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: true });
});

describe("ficha de clienta", () => {
  it("solo la administradora; un id que no existe da notFound y no pide los pedidos", async () => {
    m.obtenerFichaClienta.mockResolvedValue(null);
    await expect(ficha("no-existe")).rejects.toThrow("NOT_FOUND");
    expect(m.requiereRol).toHaveBeenCalledWith(["administradora"]);
    expect(m.obtenerFichaClienta).toHaveBeenCalledWith("no-existe");
    expect(m.pedidosDeClientaPanel).not.toHaveBeenCalled();
    expect(m.obtenerConfigCheckout).not.toHaveBeenCalled();
  });

  it("muestra los datos, el saldo vigente, los puntos y las direcciones con la principal marcada", async () => {
    const h = await ficha();
    for (const t of [
      '<a href="/panel/clientes"',
      "← Volver a Clientes",
      ">Ana María López</h1>",
      "Clienta desde el 2 de noviembre de 2026",
      "Datos",
      "ana@saskesita.test",
      "+52 744 123 4567",
      "Cómo se registró",
      "Google",
      "Saldo a favor y puntos",
      "Saldo a favor vigente",
      "$160.50",
      "Puntos",
      ">120<",
      "$110.00 · Vence el 31 de marzo de 2027",
      "$50.50 · No caduca",
      "Direcciones guardadas",
      "Costera Miguel Alemán 123",
      "Acapulco, Guerrero, CP 39300",
      "Principal",
      "Av. Cuauhtémoc 45",
    ])
      expect(h, t).toContain(t);
    // «Principal» va en la primera dirección, no en la segunda.
    expect(h.indexOf("Principal")).toBeLessThan(h.indexOf("Av. Cuauhtémoc 45"));
    expect(h.split(">Principal<")).toHaveLength(2);
    expect(m.pedidosDeClientaPanel).toHaveBeenCalledWith("c1");
  });

  it("los pedidos de invitada van marcados «como invitada» con la nota", async () => {
    m.pedidosDeClientaPanel.mockResolvedValue([pedido("p1", "SK-00042", false), pedido("p2", "#1001", true)]);
    const h = await ficha();
    expect(h).toContain("Pedidos (2)");
    expect(h).toContain(NOTA);
    expect(h.split(">como invitada<")).toHaveLength(2);
    expect(h).toContain('aria-label="Ver el pedido #SK-00042"');
    expect(h).toContain('aria-label="Ver el pedido #1001"');
    // Sin pedidos de invitada, sin la nota.
    m.pedidosDeClientaPanel.mockResolvedValue([pedido("p1", "SK-00042", false)]);
    expect(await ficha()).not.toContain(NOTA);
  });

  it("sin pedidos, sin saldo y sin direcciones lo dice", async () => {
    m.obtenerFichaClienta.mockResolvedValue({
      ...FICHA,
      nombre: null,
      telefono: null,
      proveedorLogin: null,
      saldoVigente: 0,
      saldos: [],
      puntos: 0,
      direcciones: [],
    });
    const h = await ficha();
    for (const t of [
      ">Sin nombre</h1>",
      "Sin teléfono",
      "Sin saldo a favor vigente.",
      "$0.00",
      "No tiene direcciones guardadas.",
      "Pedidos (0)",
      "Todavía no tiene pedidos.",
    ])
      expect(h, t).toContain(t);
  });

  it("la lista de Clientes enlaza el nombre de cada clienta a su ficha", async () => {
    m.listarClientes.mockResolvedValue({
      filas: [
        { id: "c1", nombre: "Ana María López", email: "ana@saskesita.test", telefono: null, creadoEn: "2026-11-02T17:00:00+00:00", numPedidos: 2 },
        { id: "c2", nombre: null, email: "sin-nombre@saskesita.test", telefono: null, creadoEn: "2026-11-01T17:00:00+00:00", numPedidos: 0 },
      ],
      total: 2,
    });
    const h = renderToStaticMarkup(
      createElement("div", null, await PaginaClientes({ searchParams: Promise.resolve({}) })),
    );
    expect(h).toMatch(/<a href="\/panel\/clientes\/c1"[^>]*>Ana María López<\/a>/);
    expect(h).toMatch(/<a href="\/panel\/clientes\/c2"[^>]*>Sin nombre<\/a>/);
  });

  it("con la tienda encendida, «Escribirle a la clienta» va en sus datos, con la clienta y sin pedido (diseño 5.5)", async () => {
    const h = await ficha();
    expect(h).toContain('data-escribirle="c1|null"');
    expect(h.indexOf("Escribirle a la clienta")).toBeGreaterThan(h.indexOf("Datos"));
    expect(h.indexOf("Escribirle a la clienta")).toBeLessThan(h.indexOf("Saldo a favor y puntos"));
    m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: false });
    expect(await ficha()).not.toContain("Escribirle a la clienta");
  });
});
