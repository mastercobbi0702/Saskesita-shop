/**
 * B7-ter T2 ([35] y [36]) · Desempate en los listados paginados por desplazamiento (`.range()`).
 * Con varias filas en el mismo `creado_en` (la semilla crea pedidos, variantes y productos en el mismo
 * instante) el orden cambiaba de una consulta a otra y una fila podía repetirse o faltar entre páginas.
 * Cada listado ordena por `creado_en` y luego por `id` en el mismo sentido. 854cb87 lo arregló solo en
 * `listarPedidos`, sin prueba que lo detuviera si se quitaba.
 * Cliente de Supabase falso que anota cada `.order()` de la consulta principal (los de una tabla
 * incrustada, `referencedTable`, aparte). Sin BD.
 * Y un inventario: todo `.range(` de src/ está en un listado con su desempate revisado aquí o en otra
 * prueba; un listado paginado nuevo hace fallar esta prueba hasta que se agregue.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [{ name: "sb-abc123-auth-token", value: "x" }] }),
}));

import { listarInventario, listarPedidos, listarProductosAdmin } from "@/lib/datos/admin";
import { listarMisPedidosResumen, listarMovimientosPuntos } from "@/lib/datos/cuenta";
import { listarPedidosEnvio } from "@/lib/datos/envios-admin";
import { listarClientes } from "@/lib/datos/reportes-admin";

type Orden = [string, { ascending?: boolean; referencedTable?: string } | undefined];

/** Cliente falso: anota los `.order()` de cada `.from(tabla)` y responde vacío; la sesión es la de c1. */
function clienteFalso() {
  const ordenes = new Map<string, Orden[]>();
  m.createClient.mockImplementation(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
    from(tabla: string) {
      const lista: Orden[] = [];
      if (!ordenes.has(tabla)) ordenes.set(tabla, lista);
      const q: Record<string, unknown> = {};
      for (const metodo of ["select", "eq", "in", "is", "or", "ilike", "lte", "limit", "range", "not"]) {
        q[metodo] = () => q;
      }
      q.order = (columna: string, opciones?: Orden[1]) => {
        lista.push([columna, opciones]);
        return q;
      };
      q.maybeSingle = async () => ({ data: tabla === "clientes" ? { id: "c1" } : null, error: null });
      q.then = (ok: (r: unknown) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null, count: 0 }).then(ok, ko);
      return q;
    },
  }));
  /** Los `.order()` de la consulta principal de `tabla` (sin los de una tabla incrustada). */
  return (tabla: string) =>
    (ordenes.get(tabla) ?? [])
      .filter(([, o]) => !o?.referencedTable)
      .map(([columna, o]) => `${columna}.${o?.ascending === false ? "desc" : "asc"}`);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("listados paginados · creado_en y luego id, en el mismo sentido", () => {
  it.each([
    ["listarPedidos (panel)", "pedidos", () => listarPedidos(), ["creado_en.desc", "id.desc"]],
    ["listarPedidosEnvio (/panel/envios)", "pedidos", () => listarPedidosEnvio(), ["creado_en.desc", "id.desc"]],
    ["listarPedidosEnvio con filtro", "pedidos", () => listarPedidosEnvio("contra_entrega"), ["creado_en.desc", "id.desc"]],
    ["listarMisPedidosResumen («Mis pedidos»)", "pedidos", () => listarMisPedidosResumen(), ["creado_en.desc", "id.desc"]],
    ["listarMovimientosPuntos («Mis puntos»)", "movimientos_puntos", () => listarMovimientosPuntos(), ["creado_en.desc", "id.desc"]],
    ["listarInventario", "variantes", () => listarInventario(), ["creado_en.asc", "id.asc"]],
    ["listarInventario con búsqueda", "variantes", () => listarInventario(0, 25, "sku"), ["creado_en.asc", "id.asc"]],
    ["listarProductosAdmin", "productos", () => listarProductosAdmin(), ["creado_en.desc", "id.desc"]],
    ["listarClientes", "clientes", () => listarClientes(), ["creado_en.desc", "id.desc"]],
  ] as const)("%s", async (_nombre, tabla, leer, esperado) => {
    const ordenesDe = clienteFalso();
    await leer();
    expect(ordenesDe(tabla)).toEqual(esperado);
  });

  it("listarInventario: los últimos movimientos de cada variante siguen ordenados aparte, del más nuevo", async () => {
    const ordenes: Orden[] = [];
    m.createClient.mockImplementation(async () => {
      const q: Record<string, unknown> = {};
      for (const metodo of ["select", "eq", "in", "or", "ilike", "lte", "limit", "range"]) q[metodo] = () => q;
      q.order = (columna: string, o?: Orden[1]) => {
        ordenes.push([columna, o]);
        return q;
      };
      q.then = (ok: (r: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(ok);
      return { from: () => q };
    });
    await listarInventario();
    expect(ordenes).toContainEqual(["creado_en", { referencedTable: "movimientos_inventario", ascending: false }]);
  });
});

describe("inventario de los listados con `.range()`", () => {
  const SRC = fileURLToPath(new URL("../../src", import.meta.url));
  // Archivo → cuántos `.range(` de código tiene. Los de admin, cuenta, envios-admin y reportes-admin los
  // revisa esta prueba; comprobantes-admin (cargarRondas, cargarEsperando, cargarArchivados) y
  // reembolsos-admin (cargarCompensaciones, cargarDevoluciones) ya desempatan por su id (pago_id o id).
  const CONOCIDOS: Record<string, number> = {
    "lib/datos/admin.ts": 3,
    "lib/datos/comprobantes-admin.ts": 3,
    "lib/datos/cuenta.ts": 2,
    "lib/datos/envios-admin.ts": 1,
    "lib/datos/reembolsos-admin.ts": 2,
    "lib/datos/reportes-admin.ts": 1,
  };

  it("ningún listado paginado nuevo sin revisar su desempate", () => {
    const hallados: Record<string, number> = {};
    for (const nombre of readdirSync(SRC, { recursive: true }) as string[]) {
      if (!/\.(ts|tsx)$/.test(nombre)) continue;
      const ruta = join(SRC, nombre);
      const codigo = readFileSync(ruta, "utf8")
        .split("\n")
        .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
        .join("\n");
      const n = (codigo.match(/\.range\(/g) ?? []).length;
      if (n > 0) hallados[relative(SRC, ruta).split("\\").join("/")] = n;
    }
    expect(hallados).toEqual(CONOCIDOS);
  });

  it("los de comprobantes y reembolsos ya llevan su desempate", () => {
    const leer = (archivo: string) => readFileSync(join(SRC, archivo), "utf8");
    const comprobantes = leer("lib/datos/comprobantes-admin.ts");
    expect(comprobantes.match(/\.order\("pago_id"\)\s*\n\s*\.range\(/g)).toHaveLength(2);
    expect(comprobantes).toMatch(/\.order\("id"\)\s*\n\s*\.range\(/);
    expect(leer("lib/datos/reembolsos-admin.ts").match(/\.order\("id"\)\s*\n\s*\.range\(/g)).toHaveLength(2);
  });
});
