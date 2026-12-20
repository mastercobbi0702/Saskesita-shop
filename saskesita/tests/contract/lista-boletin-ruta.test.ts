/**
 * B7 T0 (1) · Contrato de `GET /panel/boletin/lista` («Descargar la lista» del
 * panel del boletín, B6 T4; E/P-07), sin BD:
 *  - solo la administradora activa: la auxiliar, almacén, una clienta (sin fila
 *    en usuarios_admin) y la administradora inactiva reciben 403 sin leer nada;
 *  - si la base falla (en cualquier página) responde 500, sin un CSV a medias;
 *  - trae TODAS las suscriptoras activas: PostgREST corta cada respuesta en
 *    `max_rows` (1000 en Supabase) sin avisar, así que la ruta pide página por
 *    página con `.range()` hasta que una llega vacía. Con una lista parcial la
 *    dueña reemplazaría la de su herramienta y dejaría fuera a quien sí se
 *    suscribió.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  obtenerUsuarioAdmin: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));

import { GET } from "@/app/panel/boletin/lista/route";

const BOM = "﻿";

interface Fila {
  email: string;
  baja_token: string;
}

/** `n` suscriptoras activas, en el orden en que se suscribieron. */
const lista = (n: number): Fila[] =>
  Array.from({ length: n }, (_, i) => ({
    email: `persona${String(i).padStart(4, "0")}@saskesita.test`,
    baja_token: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  }));

/**
 * Sesión falsa con la forma de PostgREST: `.range(desde, hasta)` devuelve esa
 * rebanada, pero nunca más de `tope` filas (su `max_rows`). `fallaEn`: la página
 * (desde 0) cuya lectura falla.
 */
function sesion(filas: Fila[], { tope = 1000, fallaEn = -1 }: { tope?: number; fallaEn?: number } = {}) {
  const rangos: [number, number][] = [];
  const llamadas: unknown[][] = [];
  const consulta = {
    select: vi.fn((...a: unknown[]) => {
      llamadas.push(["select", ...a]);
      return consulta;
    }),
    eq: vi.fn((...a: unknown[]) => {
      llamadas.push(["eq", ...a]);
      return consulta;
    }),
    order: vi.fn((...a: unknown[]) => {
      llamadas.push(["order", ...a]);
      return consulta;
    }),
    range: vi.fn(async (desde: number, hasta: number) => {
      rangos.push([desde, hasta]);
      if (rangos.length - 1 === fallaEn) return { data: null, error: { message: "boom" } };
      return { data: filas.slice(desde, Math.min(hasta + 1, desde + tope)), error: null };
    }),
  };
  const from = vi.fn(() => consulta);
  m.createClient.mockResolvedValue({ from });
  return { from, rangos, llamadas };
}

/**
 * El cuerpo tal cual, en bytes pasados a texto: `Response.text()` quita el BOM al
 * decodificar (UTF-8 decode de la especificación Fetch) y la prueba no lo vería.
 */
const cuerpo = async (r: Response) => Buffer.from(await r.arrayBuffer()).toString("utf8");

/** Las líneas de datos del CSV (sin el BOM ni la cabecera). */
const lineas = (csv: string) => csv.slice(BOM.length).split("\r\n").slice(1, -1);

beforeEach(() => {
  vi.clearAllMocks();
  m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Jefa", rol: "administradora", activo: true });
});

describe("GET /panel/boletin/lista · quién puede descargarla", () => {
  it.each([
    ["la auxiliar", { nombre: "Aux", rol: "auxiliar", activo: true }],
    ["almacén", { nombre: "Alm", rol: "almacen", activo: true }],
    ["una clienta (no es del personal)", null],
    ["la administradora inactiva", { nombre: "Jefa", rol: "administradora", activo: false }],
  ])("%s recibe 403 sin leer la lista", async (_quien, yo) => {
    m.obtenerUsuarioAdmin.mockResolvedValue(yo);
    const { from } = sesion(lista(3));
    const r = await GET();
    expect(r.status).toBe(403);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await cuerpo(r)).toBe("");
    expect(from).not.toHaveBeenCalled();
  });
});

describe("GET /panel/boletin/lista · la lista completa", () => {
  it("si la base falla responde 500 sin CSV", async () => {
    sesion(lista(3), { fallaEn: 0 });
    const r = await GET();
    expect(r.status).toBe(500);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await cuerpo(r)).toBe("");
  });

  it("si falla una página del medio también responde 500 (no un CSV a medias)", async () => {
    sesion(lista(2500), { fallaEn: 1 });
    const r = await GET();
    expect(r.status).toBe(500);
    expect(await cuerpo(r)).toBe("");
  });

  it("con más de 1000 suscriptoras trae todas, página por página, en orden", async () => {
    const filas = lista(2500);
    const { rangos, llamadas, from } = sesion(filas);
    const r = await GET();
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="boletin-\d{4}-\d{2}-\d{2}\.csv"$/);

    const csv = await cuerpo(r);
    expect(csv.startsWith(`${BOM}correo,enlace_baja\r\n`)).toBe(true);
    const datos = lineas(csv);
    expect(datos).toHaveLength(2500);
    expect(datos.map((l) => l.split(",")[0])).toEqual(filas.map((f) => f.email));
    expect(datos[2499]).toMatch(/\/boletin\/baja\/00000000-0000-4000-8000-000000002499$/);

    // Solo las activas, en un orden estable entre páginas (fecha de alta y, a la par, el id).
    expect(from).toHaveBeenCalledWith("suscriptores");
    expect(llamadas.slice(0, 4)).toEqual([
      ["select", "email, baja_token"],
      ["eq", "activo", true],
      ["order", "creado_en", { ascending: true }],
      ["order", "id", { ascending: true }],
    ]);
    // Cada página empieza donde terminó la anterior.
    for (let i = 1; i < rangos.length; i++) expect(rangos[i][0]).toBe(Math.min(2500, rangos[i - 1][1] + 1));
    expect(rangos[0][0]).toBe(0);
  });

  it("si el servidor corta antes (max_rows más chico que la página), sigue pidiendo hasta traer todo", async () => {
    const filas = lista(1234);
    const { rangos } = sesion(filas, { tope: 500 });
    const r = await GET();
    expect(r.status).toBe(200);
    const datos = lineas(await cuerpo(r));
    expect(datos).toHaveLength(1234);
    expect(new Set(datos).size).toBe(1234);
    expect(datos.map((l) => l.split(",")[0])).toEqual(filas.map((f) => f.email));
    expect(rangos.length).toBeGreaterThanOrEqual(3);
  });

  it("sin suscriptoras: solo el BOM y la cabecera", async () => {
    sesion([]);
    const r = await GET();
    expect(r.status).toBe(200);
    expect(await cuerpo(r)).toBe(`${BOM}correo,enlace_baja\r\n`);
  });
});
