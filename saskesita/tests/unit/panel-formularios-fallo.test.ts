/**
 * 3k · Tarea 17 · Una red caída (o un origen ajeno) en un guardado del panel
 * NO debe mandar la pantalla al error.tsx ni perder lo capturado: la Server
 * Action rechaza y el formulario muestra el mensaje genérico. Sin renderer en
 * el proyecto unit: React se reduce a un arnés (la transición corre su callback
 * al instante) y los componentes se llaman como funciones; el manejador sale
 * del árbol de elementos que devuelven.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  seteado: [] as unknown[],
  trabajo: Promise.resolve() as Promise<unknown>,
  ok: false,
  caida: () => Promise.resolve<unknown>(undefined),
  validar: vi.fn((..._args: unknown[]) => null as string | null),
  /** Los argumentos de la última llamada a actualizarProductoAction. */
  actualizar: [] as unknown[],
}));
h.caida = () => (h.ok ? Promise.resolve({ ok: true }) : Promise.reject(new Error("fetch failed")));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (v: unknown) => [
    typeof v === "function" ? (v as () => unknown)() : v,
    (n: unknown) => {
      h.seteado.push(n);
    },
  ],
  useTransition: () => [
    false,
    (fn: () => Promise<void>) => {
      h.trabajo = fn();
    },
  ],
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

vi.mock("@/lib/datos/acciones-config", () => ({ guardarConfigAction: () => h.caida() }));
vi.mock("@/lib/datos/acciones-productos", () => ({
  crearProductoAction: () => h.caida(),
  actualizarProductoAction: (...a: unknown[]) => {
    h.actualizar = a;
    return h.caida();
  },
}));
vi.mock("@/lib/productos/validar", async (original) => ({ ...(await original<typeof import("@/lib/productos/validar")>()), validarProducto: h.validar }));
vi.mock("@/app/panel/productos/_componentes/subir-imagenes", () => ({ SubirImagenes: () => null }));

import { FormTarifasEnvio } from "@/app/panel/configuracion/_componentes/formularios-config";
import { EditorLegal } from "@/app/panel/legales/_componentes/editor-legal";
import { FormularioProducto } from "@/app/panel/productos/_componentes/formulario-producto";

type Nodo = { type?: unknown; props?: Record<string, unknown> };
/** Elementos del árbol (sin invocar componentes hijos) que cumplen `pred`. */
function buscar(nodo: unknown, pred: (n: Nodo) => boolean, hallados: Nodo[] = []): Nodo[] {
  if (Array.isArray(nodo)) nodo.forEach((n) => buscar(n, pred, hallados));
  else if (nodo && typeof nodo === "object") {
    const n = nodo as Nodo;
    if (pred(n)) hallados.push(n);
    buscar(n.props?.children, pred, hallados);
  }
  return hallados;
}
const evento = { preventDefault: vi.fn() };
const GENERICO = /No pudimos completar la acción/;

const recarga = vi.fn();
const asigna = vi.fn();
vi.stubGlobal("window", { location: { reload: recarga, assign: asigna, search: "" } });

const PRODUCTO = {
  id: "p1", nombre: "Pluma", slug: "pluma", descripcion: null, marca: null, atributos: [],
  clasificacion: { fabricanteId: null, franquiciaId: null, escala: null, alturaCm: null, material: null },
  categoriaId: null, precioBase: 50, estado: "borrador" as const, esPreventa: false,
  anticipoPct: null, anticipoMinimoMonto: null, fechaEstimadaLlegada: null, paisOrigen: null,
  imagenes: [], variantes: [],
};

/** Una por componente: cómo dispara su guardado desde el árbol. */
const CASOS: [string, () => () => void][] = [
  [
    "useGuardar (formularios de configuración)",
    () => {
      const form = buscar(FormTarifasEnvio({ inicial: {} as never }), (n) => n.type === "form")[0];
      return () => (form.props!.onSubmit as (e: unknown) => void)(evento);
    },
  ],
  [
    "EditorLegal",
    () => {
      const form = buscar(
        EditorLegal({ clave: "legal_terminos" as never, titulo: "T", rutaPublica: "/x", inicial: "" }),
        (n) => n.type === "form",
      )[0];
      return () => (form.props!.onSubmit as (e: unknown) => void)(evento);
    },
  ],
  [
    "FormularioProducto (edición)",
    () => {
      const botones = buscar(
        FormularioProducto({ categorias: [], fabricantes: [], series: [], producto: PRODUCTO }),
        (n) => n.type === "button" && typeof n.props?.onClick === "function",
      );
      return () => (botones.at(-1)!.props!.onClick as () => void)(); // el último es «Guardar cambios»
    },
  ],
  [
    "FormularioProducto (alta)",
    () => {
      const botones = buscar(
        FormularioProducto({ categorias: [], fabricantes: [], series: [] }),
        (n) => n.type === "button" && typeof n.props?.onClick === "function",
      );
      return () => (botones.at(-1)!.props!.onClick as () => void)();
    },
  ],
];

describe.each(CASOS)("%s", (_nombre, armar) => {
  beforeEach(() => {
    h.seteado.length = 0;
    h.ok = false;
    recarga.mockClear();
    asigna.mockClear();
  });

  it("si la Server Action rechaza (red caída) muestra el mensaje genérico y no lanza", async () => {
    armar()();
    await expect(h.trabajo).resolves.toBeUndefined();
    expect(h.seteado.some((v) => typeof v === "string" && GENERICO.test(v))).toBe(true);
    expect(recarga).not.toHaveBeenCalled();
    expect(asigna).not.toHaveBeenCalled();
  });

  it("si responde ok sigue su camino (recarga, navega o marca guardado)", async () => {
    h.ok = true;
    armar()();
    await h.trabajo;
    // useGuardar no recarga: marca «guardado» y refresca el router.
    const avanzo = recarga.mock.calls.length + asigna.mock.calls.length + (h.seteado.includes(true) ? 1 : 0);
    expect(avanzo).toBeGreaterThan(0);
  });
});

describe("B5 T3 · B/PV-02: la fecha de una preventa con pedidos por llegar (T&C 6.1)", () => {
  const PREVENTA = { ...PRODUCTO, estado: "activo" as const, esPreventa: true, anticipoPct: 30 as const, fechaEstimadaLlegada: "2027-03-01" };
  const campoFecha = (arbol: unknown) => buscar(arbol, (n) => n.type === "input" && n.props?.id === "fecha")[0];
  /** Texto plano de un elemento (sus hijos de texto, en orden). */
  const texto = (nodo: unknown): string =>
    typeof nodo === "string" || typeof nodo === "number"
      ? String(nodo)
      : Array.isArray(nodo)
        ? nodo.map(texto).join("")
        : nodo && typeof nodo === "object"
          ? texto((nodo as Nodo).props?.children)
          : "";
  const enlaces = (arbol: unknown) => buscar(arbol, (n) => n.props?.href === "/panel/preventas/p1#nueva-fecha");

  beforeEach(() => {
    h.validar.mockClear();
    h.ok = true;
  });

  it("con piezas por llegar el campo está bloqueado, lo explica y lleva a «Cambiar fecha y avisar»", async () => {
    const arbol = FormularioProducto({
      categorias: [],
      fabricantes: [],
      series: [],
      producto: { ...PREVENTA, preventasPorLlegar: 2 },
    });
    expect(campoFecha(arbol).props!.disabled).toBe(true);
    expect(enlaces(arbol)).toHaveLength(1);
    const ayuda = buscar(arbol, (n) => n.props?.id === "fecha-ayuda")[0];
    expect(texto(ayuda)).toBe(
      "Hay 2 pieza(s) en preventa por llegar. Para cambiar la fecha usa «Cambiar fecha y avisar» en Preventas: les avisa a todas por correo.",
    );

    // Al guardar, la validación del cliente no exige fecha futura a una fecha bloqueada (D5).
    const botones = buscar(arbol, (n) => n.type === "button" && typeof n.props?.onClick === "function");
    (botones.at(-1)!.props!.onClick as () => void)();
    await h.trabajo;
    // B5-bis T15 (3): también el estado con el que estaba guardado (el bloqueo solo perdona la
    // fecha vencida de una preventa que ya estaba activa) y, a la acción, que se abrió bloqueado.
    expect(h.validar).toHaveBeenCalledWith(expect.anything(), expect.any(String), {
      fechaBloqueada: true,
      estadoPrevio: "activo",
    });
    expect(h.actualizar[1]).toMatchObject({ fechaBloqueadaAlAbrir: true });
  });

  it("con la preventa cancelada no lleva a «Cambiar fecha y avisar» (B5-bis T15, 3)", () => {
    const arbol = FormularioProducto({
      categorias: [],
      fabricantes: [],
      series: [],
      producto: { ...PREVENTA, estado: "inactivo", preventasPorLlegar: 1, preventaCancelada: true },
    });
    expect(campoFecha(arbol).props!.disabled).toBe(true);
    expect(enlaces(arbol)).toHaveLength(0);
    const ayuda = buscar(arbol, (n) => n.props?.id === "fecha-ayuda")[0];
    expect(texto(ayuda)).toBe(
      "Hay 1 pieza(s) en preventa por llegar y la preventa está cancelada: su fecha ya no se cambia.",
    );
  });

  // B6 T10 (7): la validación del cliente sabe que está cancelada (su mensaje no manda a «Cambiar fecha y avisar»).
  it("con la preventa cancelada, la validación del cliente lo sabe", async () => {
    h.ok = true;
    const arbol = FormularioProducto({
      categorias: [],
      fabricantes: [],
      series: [],
      producto: { ...PREVENTA, estado: "inactivo", preventasPorLlegar: 1, preventaCancelada: true },
    });
    const botones = buscar(arbol, (n) => n.type === "button" && typeof n.props?.onClick === "function");
    (botones.at(-1)!.props!.onClick as () => void)();
    await h.trabajo;
    expect(h.validar).toHaveBeenLastCalledWith(expect.anything(), expect.any(String), {
      fechaBloqueada: true,
      estadoPrevio: "inactivo",
      preventaCancelada: true,
    });
  });

  it("sin piezas por llegar el campo se edita y no hay enlace", () => {
    for (const preventasPorLlegar of [0, undefined]) {
      const arbol = FormularioProducto({
        categorias: [],
        fabricantes: [],
        series: [],
        producto: { ...PREVENTA, preventasPorLlegar },
      });
      expect(campoFecha(arbol).props!.disabled).toBe(false);
      expect(enlaces(arbol)).toHaveLength(0);
    }
  });

  it("sin piezas por llegar no le dice a la acción que se abrió bloqueado", async () => {
    h.ok = true;
    const arbol = FormularioProducto({ categorias: [], fabricantes: [], series: [], producto: { ...PREVENTA } });
    const botones = buscar(arbol, (n) => n.type === "button" && typeof n.props?.onClick === "function");
    (botones.at(-1)!.props!.onClick as () => void)();
    await h.trabajo;
    expect(h.actualizar[1]).not.toHaveProperty("fechaBloqueadaAlAbrir");
    expect(h.validar).toHaveBeenLastCalledWith(expect.anything(), expect.any(String), {
      fechaBloqueada: false,
      estadoPrevio: "activo",
    });
  });
});
