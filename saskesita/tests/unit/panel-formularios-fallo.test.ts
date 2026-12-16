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
  actualizarProductoAction: () => h.caida(),
}));
vi.mock("@/lib/productos/validar", () => ({ validarProducto: () => null }));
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
