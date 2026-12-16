/**
 * B1 T2 · «Mi cuenta» filtra por la propia clienta (H-B1-N1; F8/6, F6/1).
 *
 * Con las políticas del personal (0045 §1), la RLS ya no basta: la
 * administradora lee los pedidos, saldos, puntos y direcciones de TODAS las
 * clientas. Cada lectura de `cuenta.ts` y el saldo del checkout
 * (`obtenerMiSaldoDisponible`) filtran por la ficha de la usuaria con sesión.
 *
 * Cliente de Supabase falso: `getUser` → u1, `clientes … auth_user_id = u1` →
 * c1; anota cada `.from(tabla)` y cada `.eq(columna, valor)`. Sin BD.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [{ name: "sb-abc123-auth-token", value: "x" }] }),
}));

import {
  listarMisDirecciones,
  listarMisPedidosResumen,
  listarMisSaldos,
  listarMovimientosPuntos,
  obtenerMiCliente,
  obtenerMisPuntos,
} from "@/lib/datos/cuenta";
import { obtenerMiSaldoDisponible } from "@/lib/datos/pedidos";

interface Consulta {
  tabla: string;
  eq: [string, unknown][];
}

/** Cliente falso. `usuario`/`ficha` en null simulan «sin sesión» y «sin ficha». */
function sesion({ usuario = "u1", ficha = "c1" }: { usuario?: string | null; ficha?: string | null } = {}) {
  const consultas: Consulta[] = [];
  m.createClient.mockImplementation(async () => ({
    auth: {
      getUser: async () => ({ data: { user: usuario ? { id: usuario } : null }, error: null }),
    },
    from(tabla: string) {
      const c: Consulta = { tabla, eq: [] };
      consultas.push(c);
      const deClientes = () => {
        const propia = c.eq.some(([col, val]) => col === "auth_user_id" && val === usuario);
        return { data: propia && ficha ? { id: ficha, nombre: "Ana" } : null, error: null };
      };
      const q = {
        select: () => q,
        eq: (columna: string, valor: unknown) => {
          c.eq.push([columna, valor]);
          return q;
        },
        order: () => q,
        range: () => q,
        maybeSingle: async () =>
          tabla === "clientes" ? deClientes() : { data: { puntos: 7 }, error: null },
        then: (ok: (r: unknown) => unknown, ko?: (e: unknown) => unknown) =>
          Promise.resolve({ data: [{ monto: 5 }], error: null, count: 1 }).then(ok, ko),
      };
      return q;
    },
  }));
  return consultas;
}

const tablas = (cs: Consulta[]) => cs.map((c) => c.tabla);
const filtroDe = (cs: Consulta[], tabla: string) => cs.find((c) => c.tabla === tabla)?.eq ?? [];

const LECTURAS = [
  { nombre: "listarMisPedidosResumen", tabla: "pedidos", leer: () => listarMisPedidosResumen(), vacio: { filas: [], total: 0 } },
  { nombre: "obtenerMisPuntos", tabla: "cuenta_puntos", leer: () => obtenerMisPuntos(), vacio: 0 },
  { nombre: "listarMovimientosPuntos", tabla: "movimientos_puntos", leer: () => listarMovimientosPuntos(), vacio: { filas: [], total: 0 } },
  { nombre: "listarMisSaldos", tabla: "saldos_a_favor", leer: () => listarMisSaldos(), vacio: [] },
  { nombre: "listarMisDirecciones", tabla: "direcciones", leer: () => listarMisDirecciones(), vacio: [] },
  { nombre: "obtenerMiSaldoDisponible", tabla: "saldos_a_favor", leer: () => obtenerMiSaldoDisponible(), vacio: 0 },
] as const;

beforeEach(() => {
  m.createClient.mockReset();
});

describe("Mi cuenta · cada lectura filtra por la propia clienta", () => {
  it.each(LECTURAS)("$nombre filtra $tabla por cliente_id de la usuaria con sesión", async ({ tabla, leer }) => {
    const consultas = sesion();
    await leer();
    expect(filtroDe(consultas, "clientes")).toContainEqual(["auth_user_id", "u1"]);
    expect(filtroDe(consultas, tabla)).toContainEqual(["cliente_id", "c1"]);
  });

  it("obtenerMiSaldoDisponible sigue contando solo el saldo disponible", async () => {
    const consultas = sesion();
    expect(await obtenerMiSaldoDisponible()).toBe(5);
    expect(filtroDe(consultas, "saldos_a_favor")).toEqual([
      ["cliente_id", "c1"],
      ["estado", "disponible"],
    ]);
  });

  it("obtenerMiCliente busca la ficha por auth_user_id (el saludo ya no sale vacío)", async () => {
    const consultas = sesion();
    expect(await obtenerMiCliente()).toMatchObject({ id: "c1", nombre: "Ana" });
    expect(tablas(consultas)).toEqual(["clientes"]);
    expect(filtroDe(consultas, "clientes")).toContainEqual(["auth_user_id", "u1"]);
  });
});

describe("Mi cuenta · sin sesión o sin ficha no se consulta nada ajeno", () => {
  it.each(LECTURAS)("$nombre sin sesión devuelve vacío y no lee $tabla", async ({ tabla, leer, vacio }) => {
    const consultas = sesion({ usuario: null });
    expect(await leer()).toEqual(vacio);
    expect(tablas(consultas)).not.toContain(tabla);
    expect(tablas(consultas)).not.toContain("pedidos");
  });

  it.each(LECTURAS)("$nombre sin ficha de clienta devuelve vacío y no lee $tabla", async ({ tabla, leer, vacio }) => {
    const consultas = sesion({ ficha: null });
    expect(await leer()).toEqual(vacio);
    expect(tablas(consultas)).not.toContain(tabla);
    expect(tablas(consultas)).not.toContain("pedidos");
  });

  it("obtenerMiCliente sin sesión devuelve null sin consultar", async () => {
    const consultas = sesion({ usuario: null });
    expect(await obtenerMiCliente()).toBeNull();
    expect(consultas).toEqual([]);
  });
});
