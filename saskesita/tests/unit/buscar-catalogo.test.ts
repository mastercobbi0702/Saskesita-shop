/**
 * buscarCatalogo (Sección 6 §1.7), sin base, con un cliente público falso:
 * - lee la RPC y arma las tarjetas («Apártala con $X», agotado marcado);
 * - el interruptor «Mostrar agotados» viaja como incluir_agotados (Anexo A.4);
 * - sin la RPC (PGRST202/42883) cae a la consulta anterior y lo registra;
 * - 22P05/22P02: resultado vacío; cualquier otro error LANZA.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Respuesta = { data: unknown; error: { code: string; message: string } | null };

const estado = vi.hoisted(() => ({
  rpc: [] as Respuesta[],
  payloads: [] as unknown[],
  tablas: [] as string[],
  mostrarAgotados: true,
  log: vi.fn(),
}));

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
vi.mock("@/lib/log", () => ({
  log: (...args: unknown[]) => estado.log(...args),
}));
vi.mock("@/lib/datos/config-publica", () => ({
  obtenerConfigCheckout: async () => ({ mostrarAgotados: estado.mostrarAgotados }),
}));
vi.mock("@/lib/supabase/publico", () => {
  // Consulta encadenable y «thenable»: cualquier método devuelve la misma
  // consulta y al esperarla resuelve sin filas (la consulta anterior).
  const consulta = (): unknown => {
    const q: object = new Proxy(
      {},
      {
        get: (_, clave) =>
          clave === "then"
            ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok)
            : () => q,
      },
    );
    return q;
  };
  return {
    crearClientePublico: () => ({
      rpc: async (_nombre: string, args: { p_filtros: unknown }) => {
        estado.payloads.push(args.p_filtros);
        return estado.rpc.shift();
      },
      from: (tabla: string) => {
        estado.tablas.push(tabla);
        return consulta();
      },
    }),
  };
});

import { FILTROS_VACIOS } from "@/lib/catalogo/filtros";
import { buscarCatalogo } from "@/lib/datos/catalogo";

const NEZUKO = {
  id: "p1",
  slug: "figura-nezuko",
  nombre: "Figura Nezuko",
  imagen: null,
  precio_desde: 900,
  es_preventa: true,
  anticipo_pct: null,
  anticipo_desde: 250,
  stock: 0,
  comprable: true,
  motivo_no_comprable: null,
  llegada: "2027-03-15",
  categoria: { nombre: "Figuras", slug: "figuras", icono: null },
  fabricante: null,
  franquicia: { nombre: "Kimetsu no Yaiba", slug: "kny" },
};
const LLAVERO = {
  ...NEZUKO,
  id: "p2",
  slug: "llavero",
  nombre: "Llavero",
  es_preventa: false,
  anticipo_desde: null,
  comprable: false,
  motivo_no_comprable: "agotado",
  llegada: null,
};
const RESPUESTA = {
  total: 2,
  pagina: 1,
  por_pagina: 24,
  orden: "nuevos",
  modo: null,
  contexto: { categoria: null, franquicia: null, fabricante: null },
  items: [NEZUKO, LLAVERO],
  facetas: null,
  sugerencias: [],
};

describe("buscarCatalogo", () => {
  beforeEach(() => {
    estado.rpc = [];
    estado.payloads = [];
    estado.tablas = [];
    estado.mostrarAgotados = true;
    estado.log.mockReset();
  });

  it("lee la RPC y arma las tarjetas: «Apártala con $X» y el agotado marcado", async () => {
    estado.rpc = [{ data: RESPUESTA, error: null }];
    const r = await buscarCatalogo(FILTROS_VACIOS);
    expect(r.total).toBe(2);
    expect(r.productos[0]).toMatchObject({
      id: "p1",
      preventa: true,
      anticipo: "Apártala con $250.00",
      llegada: "2027-03-15",
      comprable: true,
      href: "/producto/figura-nezuko",
    });
    expect(r.productos[1]).toMatchObject({
      id: "p2",
      agotado: true,
      comprable: false,
      motivoNoComprable: "agotado",
    });
    expect(estado.payloads[0]).toEqual({ por_pagina: 24 });
    expect(estado.tablas).toEqual([]);
  });

  it("el interruptor apagado viaja como incluir_agotados: false", async () => {
    estado.mostrarAgotados = false;
    estado.rpc = [{ data: RESPUESTA, error: null }];
    await buscarCatalogo(FILTROS_VACIOS);
    expect(estado.payloads[0]).toEqual({ por_pagina: 24, incluir_agotados: false });
  });

  it.each(["PGRST202", "42883"])(
    "sin la RPC (%s) cae a la consulta anterior y lo registra",
    async (codigo) => {
      estado.rpc = [{ data: null, error: { code: codigo, message: "no existe" } }];
      const r = await buscarCatalogo(FILTROS_VACIOS);
      expect(estado.tablas).toContain("productos");
      expect(r.productos).toEqual([]);
      expect(estado.log).toHaveBeenCalledWith("error", "catalogo.migracion_faltante", {
        codigo,
        consulta: "buscar_catalogo",
      });
    },
  );

  it.each(["22P05", "22P02"])("una entrada que la base rechaza (%s) da un resultado vacío", async (codigo) => {
    estado.rpc = [{ data: null, error: { code: codigo, message: "entrada inválida" } }];
    const r = await buscarCatalogo(FILTROS_VACIOS);
    expect(r).toMatchObject({ total: 0, productos: [] });
    expect(estado.tablas).toEqual([]);
    expect(estado.log).not.toHaveBeenCalled();
  });

  it("cualquier otro error lanza (nunca se pinta una página vacía)", async () => {
    estado.rpc = [{ data: null, error: { code: "57014", message: "statement timeout" } }];
    await expect(buscarCatalogo(FILTROS_VACIOS)).rejects.toThrow("buscar_catalogo: 57014");
  });

  it("con la fase 4: la tarjeta conserva la segunda foto y la fecha estimada", async () => {
    estado.rpc = [
      {
        data: {
          ...RESPUESTA,
          items: [{ ...NEZUKO, imagen: "https://cdn.ejemplo/a.jpg", imagen2: "https://cdn.ejemplo/b.jpg" }],
        },
        error: null,
      },
    ];
    const r = await buscarCatalogo(FILTROS_VACIOS);
    expect(r.productos[0]).toMatchObject({
      imagen: "https://cdn.ejemplo/a.jpg",
      imagen2: "https://cdn.ejemplo/b.jpg",
      fechaEstimada: "2027-03-15",
    });
  });
});
