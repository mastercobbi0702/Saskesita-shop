/**
 * Parte 1 (0051) · Las capas de datos del buscador y de la ficha de clienta, con el cliente de Supabase
 * simulado: llaman a las funciones de la 0051 con el texto y el tope; convierten las filas; un error de la
 * base lanza con el nombre de la función (en el panel, «sin resultados» o un saldo en $0.00 falsos son peores
 * que la página de error); la ficha suma el saldo vigente como «Mi cuenta» (sumarSaldoVigente).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

interface Respuesta {
  data: unknown;
  error: { code?: string; message: string } | null;
}
/** select().eq() se espera directo (saldos, direcciones) o con maybeSingle() (clientes, puntos). */
interface Consulta {
  select: () => Consulta;
  eq: (columna: string, valor: unknown) => Consulta;
  maybeSingle: () => Promise<Respuesta>;
  then: (ok: (v: Respuesta) => unknown, mal?: (e: unknown) => unknown) => Promise<unknown>;
}
const db = vi.hoisted(() => ({
  rpc: {} as Record<string, Respuesta>,
  tablas: {} as Record<string, Respuesta>,
  llamadas: [] as { fn: string; args: unknown }[],
  filtros: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: unknown) => {
      db.llamadas.push({ fn, args });
      return db.rpc[fn] ?? { data: [], error: null };
    },
    from: (tabla: string) => {
      const r = (): Respuesta => db.tablas[tabla] ?? { data: null, error: null };
      const q: Consulta = {
        select: () => q,
        eq: (columna: string, valor: unknown) => {
          db.filtros.push(`${tabla}.${columna}=${String(valor)}`);
          return q;
        },
        maybeSingle: async () => r(),
        then: (ok: (v: Respuesta) => unknown, mal?: (e: unknown) => unknown) => Promise.resolve(r()).then(ok, mal),
      };
      return q;
    },
  }),
}));

import { buscarClientasPanel, buscarPedidosPanel } from "@/lib/datos/buscar-panel";
import { obtenerFichaClienta, pedidosDeClientaPanel } from "@/lib/datos/clientas-admin";

const FILA_PEDIDO = {
  id: "p1",
  numero: "SK-00042",
  nombre_destinatario: "  Ana María López ",
  email: "ana@saskesita.test",
  telefono: "+52 744 123 4567",
  estado: "pendiente_pago",
  metodo_pago: "transferencia_manual",
  total: "350.50",
  creado_en: "2026-12-20T18:00:00+00:00",
};
const CLIENTA = {
  id: "c1",
  nombre: "Ana María López",
  email: "ana@saskesita.test",
  telefono: "+52 744 123 4567",
  proveedor_login: "email",
  creado_en: "2026-11-02T17:00:00+00:00",
};
const DIRECCION = (id: string, es_principal: boolean, creado_en: string) => ({
  id,
  cliente_id: "c1",
  nombre_destinatario: "Ana María López",
  calle: `Calle ${id} 1`,
  ciudad: "Acapulco",
  estado: "Guerrero",
  cp: "39300",
  telefono: null,
  es_principal,
  creado_en,
});

beforeEach(() => {
  db.rpc = {};
  db.tablas = {};
  db.llamadas = [];
  db.filtros = [];
});

describe("buscador del panel · capas de datos", () => {
  it("buscarPedidosPanel llama a buscar_pedidos_panel con el texto y el tope de 30 y convierte las filas", async () => {
    db.rpc.buscar_pedidos_panel = { data: [FILA_PEDIDO], error: null };
    await expect(buscarPedidosPanel("ana lopez")).resolves.toEqual([
      {
        id: "p1",
        numero: "SK-00042",
        nombreDestinatario: "Ana María López",
        email: "ana@saskesita.test",
        telefono: "+52 744 123 4567",
        estado: "pendiente_pago",
        metodoPago: "transferencia_manual",
        total: 350.5,
        creadoEn: "2026-12-20T18:00:00+00:00",
        comoInvitada: false,
      },
    ]);
    expect(db.llamadas).toEqual([{ fn: "buscar_pedidos_panel", args: { p_q: "ana lopez", p_limite: 30 } }]);
    db.rpc.buscar_pedidos_panel = { data: null, error: null };
    await expect(buscarPedidosPanel("zz")).resolves.toEqual([]);
  });

  it("buscarClientasPanel llama a buscar_clientas_panel con el tope de 30 y convierte las filas", async () => {
    db.rpc.buscar_clientas_panel = {
      data: [{ id: "c1", nombre: " ", email: "ana@saskesita.test", telefono: null, creado_en: "2026-11-02T17:00:00+00:00", pedidos: 3 }],
      error: null,
    };
    await expect(buscarClientasPanel("ana")).resolves.toEqual([
      { id: "c1", nombre: null, email: "ana@saskesita.test", telefono: null, creadoEn: "2026-11-02T17:00:00+00:00", pedidos: 3 },
    ]);
    expect(db.llamadas).toEqual([{ fn: "buscar_clientas_panel", args: { p_q: "ana", p_limite: 30 } }]);
  });

  it("un error de la base lanza con el nombre de la función (no es «sin resultados»)", async () => {
    const error = { code: "PGRST301", message: "JWT expired" };
    db.rpc.buscar_pedidos_panel = { data: null, error };
    db.rpc.buscar_clientas_panel = { data: null, error };
    db.rpc.pedidos_de_clienta_panel = { data: null, error };
    await expect(buscarPedidosPanel("ana")).rejects.toThrow("buscarPedidosPanel: JWT expired");
    await expect(buscarClientasPanel("ana")).rejects.toThrow("buscarClientasPanel: JWT expired");
    await expect(pedidosDeClientaPanel("c1")).rejects.toThrow("pedidosDeClientaPanel: JWT expired");
  });

  it("pedidosDeClientaPanel llama a pedidos_de_clienta_panel y marca los de invitada", async () => {
    db.rpc.pedidos_de_clienta_panel = {
      data: [
        { ...FILA_PEDIDO, como_invitada: false },
        { ...FILA_PEDIDO, id: "p2", numero: "#1001", como_invitada: true },
      ],
      error: null,
    };
    const filas = await pedidosDeClientaPanel("c1");
    expect(filas.map((f) => [f.id, f.comoInvitada])).toEqual([
      ["p1", false],
      ["p2", true],
    ]);
    expect(db.llamadas).toEqual([{ fn: "pedidos_de_clienta_panel", args: { p_cliente_id: "c1" } }]);
  });

  it("obtenerFichaClienta: sin fila o con el uuid mal escrito da null; otro error lanza", async () => {
    await expect(obtenerFichaClienta("c1")).resolves.toBeNull();
    db.tablas.clientes = { data: null, error: { code: "22P02", message: "invalid input syntax for type uuid" } };
    await expect(obtenerFichaClienta("abc")).resolves.toBeNull();
    db.tablas.clientes = { data: null, error: { code: "PGRST301", message: "JWT expired" } };
    await expect(obtenerFichaClienta("c1")).rejects.toThrow("obtenerFichaClienta: JWT expired");
    db.tablas.clientes = { data: CLIENTA, error: null };
    db.tablas.saldos_a_favor = { data: null, error: { message: "permission denied for table saldos_a_favor" } };
    await expect(obtenerFichaClienta("c1")).rejects.toThrow("obtenerFichaClienta: permission denied for table saldos_a_favor");
  });

  it("obtenerFichaClienta suma el saldo vigente como «Mi cuenta», ordena los saldos y pone la dirección principal primero", async () => {
    db.tablas.clientes = { data: CLIENTA, error: null };
    db.tablas.cuenta_puntos = { data: { puntos: 120 }, error: null };
    db.tablas.saldos_a_favor = {
      data: [
        { monto: 100, estado: "disponible", expira_en: "2999-12-31" },
        { monto: "50.50", estado: "disponible", expira_en: null },
        { monto: 30, estado: "disponible", expira_en: "2000-01-01" }, // vencido
        { monto: 20, estado: "usado", expira_en: null }, // usado
        { monto: 10, estado: "disponible", expira_en: "2998-01-01" },
      ],
      error: null,
    };
    db.tablas.direcciones = {
      data: [
        DIRECCION("d1", false, "2026-11-03T00:00:00+00:00"),
        DIRECCION("d2", true, "2026-11-05T00:00:00+00:00"),
        DIRECCION("d3", false, "2026-11-01T00:00:00+00:00"),
      ],
      error: null,
    };
    const ficha = await obtenerFichaClienta("c1");
    expect(ficha).toMatchObject({
      id: "c1",
      nombre: "Ana María López",
      email: "ana@saskesita.test",
      telefono: "+52 744 123 4567",
      proveedorLogin: "email",
      creadoEn: "2026-11-02T17:00:00+00:00",
      puntos: 120,
      saldoVigente: 160.5,
      saldos: [
        { monto: 10, expiraEn: "2998-01-01" },
        { monto: 100, expiraEn: "2999-12-31" },
        { monto: 50.5, expiraEn: null },
      ],
    });
    expect(ficha?.direcciones.map((d) => d.id)).toEqual(["d2", "d3", "d1"]);
    // Cada lectura es de esta clienta.
    expect(db.filtros.sort()).toEqual([
      "clientes.id=c1",
      "cuenta_puntos.cliente_id=c1",
      "direcciones.cliente_id=c1",
      "saldos_a_favor.cliente_id=c1",
    ]);
    // Sin fila de puntos: 0 (como «Mi cuenta»).
    db.tablas.cuenta_puntos = { data: null, error: null };
    await expect(obtenerFichaClienta("c1")).resolves.toMatchObject({ puntos: 0 });
  });
});
