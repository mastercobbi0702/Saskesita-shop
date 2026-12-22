/**
 * B7 T0 (1) · Contrato de `GET /panel/boletin/lista` («Descargar la lista» del
 * panel del boletín, B6 T4; E/P-07), sin BD:
 *  - solo la administradora activa: la auxiliar, almacén, una clienta (sin fila
 *    en usuarios_admin) y la administradora inactiva reciben 403 sin leer nada;
 *  - si la base falla (en cualquier página) responde 500, sin un CSV a medias;
 *  - trae TODAS las suscriptoras activas: PostgREST corta cada respuesta en
 *    `max_rows` (1000 en Supabase) sin avisar, así que la ruta pide página por
 *    página hasta que una llega vacía. Con una lista parcial la dueña
 *    reemplazaría la de su herramienta y dejaría fuera a quien sí se suscribió.
 *  - B7-bis T1 (6): la página va por clave (`creado_en`, `id`), no por
 *    desplazamiento: una baja entre la página 1 y la 2 no deja a nadie fuera.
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

const BOM = "\uFEFF";

interface Fila {
  id: string;
  creado_en: string;
  email: string;
  baja_token: string;
  activo: boolean;
}

/**
 * `n` suscriptoras activas, en el orden en que se suscribieron (fecha de alta y, a la par, el id):
 * de dos en dos comparten la fecha, para que el desempate por id cuente.
 */
const lista = (n: number): Fila[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    creado_en: new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 2) * 1000).toISOString().replace("Z", "+00:00"),
    email: `persona${String(i).padStart(4, "0")}@saskesita.test`,
    baja_token: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    activo: true,
  }));

/** El cursor que manda la ruta: `creado_en.gt."F",and(creado_en.eq."F",id.gt.I)`. */
const CURSOR = /^creado_en\.gt\."([^"]+)",and\(creado_en\.eq\."([^"]+)",id\.gt\.([0-9a-f-]+)\)$/;

/**
 * Sesión falsa con la forma de PostgREST: cada lectura ve la tabla como está en ese momento (solo las
 * activas con `.eq("activo", true)`, en orden de alta y de id). Entiende la página por desplazamiento
 * (`.range(desde, hasta)`) y la página por clave (`.or(cursor)` y `.limit(n)`), pero nunca devuelve
 * más de `tope` filas (su `max_rows`). `fallaEn`: la lectura (desde 0) que falla; `trasLectura(i)`
 * cambia la tabla después de la lectura `i` (una baja entre páginas).
 */
function sesion(
  filas: Fila[],
  { tope = 1000, fallaEn = -1, trasLectura }: { tope?: number; fallaEn?: number; trasLectura?: (i: number) => void } = {},
) {
  const rangos: [number, number][] = [];
  const cursores: (string | null)[] = [];
  const llamadas: unknown[][] = [];
  let lecturas = 0;
  const from = vi.fn(() => {
    let soloActivas = false;
    let cursor: string | null = null;
    let limite = Number.POSITIVE_INFINITY;
    let rango: [number, number] | null = null;
    const q: Record<string, unknown> = {
      select: vi.fn((...a: unknown[]) => (llamadas.push(["select", ...a]), q)),
      eq: vi.fn((...a: unknown[]) => {
        llamadas.push(["eq", ...a]);
        soloActivas = a[0] === "activo" && a[1] === true;
        return q;
      }),
      order: vi.fn((...a: unknown[]) => (llamadas.push(["order", ...a]), q)),
      or: vi.fn((filtro: string) => {
        llamadas.push(["or", filtro]);
        cursor = filtro;
        return q;
      }),
      limit: vi.fn((n: number) => {
        llamadas.push(["limit", n]);
        limite = n;
        return q;
      }),
      range: vi.fn((desde: number, hasta: number) => {
        rangos.push([desde, hasta]);
        rango = [desde, hasta];
        return q;
      }),
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => {
        const i = lecturas++;
        cursores.push(cursor);
        if (i === fallaEn) return Promise.resolve({ data: null, error: { message: "boom" } }).then(ok, ko);
        let vivas = filas.filter((f) => !soloActivas || f.activo);
        if (cursor) {
          const m = CURSOR.exec(cursor);
          if (!m || m[1] !== m[2]) return Promise.resolve({ data: null, error: { message: "filtro" } }).then(ok, ko);
          const [, fecha, , id] = m;
          vivas = vivas.filter((f) => f.creado_en > fecha || (f.creado_en === fecha && f.id > id));
        }
        const pagina = rango
          ? vivas.slice(rango[0], Math.min(rango[1] + 1, rango[0] + tope))
          : vivas.slice(0, Math.min(limite, tope));
        const r = { data: pagina.map(({ id, creado_en, email, baja_token }) => ({ id, creado_en, email, baja_token })), error: null };
        trasLectura?.(i);
        return Promise.resolve(r).then(ok, ko);
      },
    };
    return q;
  });
  m.createClient.mockResolvedValue({ from });
  return { from, rangos, cursores, llamadas };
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
    const { cursores, llamadas, from } = sesion(filas);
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
    expect(llamadas.slice(0, 5)).toEqual([
      ["select", "id, creado_en, email, baja_token"],
      ["eq", "activo", true],
      ["order", "creado_en", { ascending: true }],
      ["order", "id", { ascending: true }],
      ["limit", 1000],
    ]);
    // B7-bis T1 (6): cada página sigue después de la última fila de la anterior (por clave, no por desplazamiento).
    expect(cursores[0]).toBeNull();
    for (const [k, ultima] of [[1, 999], [2, 1999], [3, 2499]] as const)
      expect(cursores[k]).toBe(
        `creado_en.gt."${filas[ultima].creado_en}",and(creado_en.eq."${filas[ultima].creado_en}",id.gt.${filas[ultima].id})`,
      );
  });

  // B7-bis T1 (6): con la página por desplazamiento, una baja entre la página 1 y la 2 recorría la lista
  // una fila y la que quedaba en la orilla (la 1001) no salía en ninguna página: la dueña reemplazaba
  // la lista de su herramienta y la dejaba fuera.
  it("una baja entre la página 1 y la 2 no deja a nadie fuera", async () => {
    const filas = lista(2500);
    sesion(filas, { trasLectura: (i) => i === 0 && (filas[5].activo = false) });
    const r = await GET();
    expect(r.status).toBe(200);
    const datos = lineas(await cuerpo(r));
    // La 1001 (índice 1000), en la orilla de la página 2, sale; la que se dio de baja ya estaba en la 1.
    expect(datos.map((l) => l.split(",")[0])).toEqual(filas.map((f) => f.email));
  });

  it("una baja de la página 2 antes de leerla: sale todo lo demás, sin ella", async () => {
    const filas = lista(2500);
    sesion(filas, { trasLectura: (i) => i === 0 && (filas[1500].activo = false) });
    const datos = lineas(await cuerpo(await GET()));
    expect(datos).toHaveLength(2499);
    expect(datos.map((l) => l.split(",")[0])).toEqual(filas.filter((_, i) => i !== 1500).map((f) => f.email));
  });

  it("si el servidor corta antes (max_rows más chico que la página), sigue pidiendo hasta traer todo", async () => {
    const filas = lista(1234);
    const { cursores } = sesion(filas, { tope: 500 });
    const r = await GET();
    expect(r.status).toBe(200);
    const datos = lineas(await cuerpo(r));
    expect(datos).toHaveLength(1234);
    expect(new Set(datos).size).toBe(1234);
    expect(datos.map((l) => l.split(",")[0])).toEqual(filas.map((f) => f.email));
    expect(cursores.length).toBeGreaterThanOrEqual(3);
  });

  it("sin suscriptoras: solo el BOM y la cabecera", async () => {
    sesion([]);
    const r = await GET();
    expect(r.status).toBe(200);
    expect(await cuerpo(r)).toBe(`${BOM}correo,enlace_baja\r\n`);
  });
});
