/**
 * B7-ter T2 · «Seguridad del enlace» y el «Listo» de «Genera uno nuevo».
 *  - [13] Con la sesión de la dueña del pedido (`mi.por_sesion`), «¿Compartiste este enlace? Genera uno
 *    nuevo» no la manda a «Recupera tu pedido»: ella sigue viendo su pedido por su sesión, así que el
 *    «Listo» sale ahí mismo. Sin sesión, a /pedido/recuperar con el número precargado.
 *  - [14] /pedido/recuperar ya no se fía de `?motivo=nuevo` (cualquiera podía armar esa URL): el «Listo»
 *    sale solo con el aviso corto de un solo uso que deja `rotarEnlaceAction` y con la tienda activa, y
 *    entonces no se ofrece también «Envíame un enlace nuevo» por un enlace vencido de antes.
 * Sin renderer: el arnés de hooks de `_arnes-react.ts` y el árbol de la página (servidor) sin invocar hijos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (o) => ({
  ...(await o<typeof import("react")>()),
  ...(await import("./_arnes-react")).hooks,
}));
const m = vi.hoisted(() => ({
  rotar: vi.fn(async (_numero: string) => ({ ok: true }) as { ok: true } | { ok: false; error: string }),
  aviso: null as string | null,
  viejo: null as string | null,
  activo: true,
}));
vi.mock("@/lib/datos/acciones-mi-pedido", () => ({
  rotarEnlaceAction: m.rotar,
  olvidarDispositivoAction: vi.fn(async () => ({ ok: true })),
  solicitarCodigoAction: vi.fn(),
  canjearCodigoAction: vi.fn(),
  reenviarEnlaceVencidoAction: vi.fn(),
}));
vi.mock("@/lib/acceso/cookie", () => ({
  leerTokenViejo: async () => m.viejo,
  leerAvisoEnlaceNuevo: async () => m.aviso,
}));
vi.mock("@/lib/datos/config-publica", () => ({
  obtenerConfigCheckout: async () => ({ pedidoConfiableActivo: m.activo, contacto: null }),
}));
vi.mock("@/components/tienda/MascotaTrasCarga", () => ({ default: () => null }));

import RecuperarPage from "@/app/(tienda)/pedido/recuperar/page";
import { AvisoEnlaceNuevo, AVISO_ENLACE_NUEVO } from "@/components/pedido/AvisoEnlaceNuevo";
import { FormularioRecuperar } from "@/components/pedido/FormularioRecuperar";
import { SeguridadEnlace } from "@/components/pedido/SeguridadEnlace";
import { buscar, correrEfectos, esperar, montar, pulsar, reiniciar, texto } from "./_arnes-react";

const LISTO = "Listo: te enviamos un enlace nuevo al correo de tu pedido. Este enlace ya no funciona.";
const GENERA = "¿Compartiste este enlace? Genera uno nuevo";

describe("SeguridadEnlace · «Genera uno nuevo» (B7-ter T2, [13])", () => {
  const assign = vi.fn();
  beforeEach(() => {
    reiniciar();
    assign.mockClear();
    m.rotar.mockClear();
    vi.stubGlobal("window", { location: { assign } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("con la sesión de la dueña del pedido: no la saca de su pedido y el «Listo» sale ahí", async () => {
    const p = { numero: "SK-01023", activo: true, porSesion: true };
    pulsar(montar(SeguridadEnlace, p), GENERA);
    await esperar();
    expect(m.rotar).toHaveBeenCalledWith("SK-01023");
    expect(assign).not.toHaveBeenCalled();
    const a = montar(SeguridadEnlace, p);
    const estado = buscar(a, (n) => n.props?.role === "status");
    expect(estado).toHaveLength(1);
    expect(texto(estado[0])).toBe(LISTO);
  });

  it("por el enlace (sin sesión): a «Recupera tu pedido» con el número, sin `?motivo=nuevo`", async () => {
    const p = { numero: "SK-01023", activo: true, porSesion: false };
    pulsar(montar(SeguridadEnlace, p), GENERA);
    await esperar();
    expect(assign).toHaveBeenCalledWith("/pedido/recuperar?numero=SK-01023");
  });

  it("si no se pudo, dice el error y no se va", async () => {
    m.rotar.mockResolvedValueOnce({ ok: false, error: "No pudimos abrir este pedido." });
    const p = { numero: "SK-01023", activo: true, porSesion: true };
    pulsar(montar(SeguridadEnlace, p), GENERA);
    await esperar();
    const a = montar(SeguridadEnlace, p);
    expect(assign).not.toHaveBeenCalled();
    expect(texto(buscar(a, (n) => n.props?.role === "alert"))).toBe("No pudimos abrir este pedido.");
    expect(buscar(a, (n) => n.props?.role === "status")).toHaveLength(0);
  });
});

describe("/pedido/recuperar · el «Listo» solo con el aviso de un solo uso (B7-ter T2, [14])", () => {
  beforeEach(() => {
    reiniciar();
    m.aviso = null;
    m.viejo = null;
    m.activo = true;
  });

  async function pagina(sp: { motivo?: string; numero?: string } = {}) {
    return RecuperarPage({ searchParams: Promise.resolve(sp) });
  }
  const aviso = (arbol: unknown) => buscar(arbol, (n) => n.type === AvisoEnlaceNuevo)[0]?.props;
  const formulario = (arbol: unknown) => buscar(arbol, (n) => n.type === FormularioRecuperar)[0]?.props;

  it("`?motivo=nuevo` sin el aviso ya no lo muestra (cualquiera podía armar esa URL)", async () => {
    const a = await pagina({ motivo: "nuevo", numero: "SK-01023" });
    expect(aviso(a)).toMatchObject({ mostrar: false });
    expect(texto(a)).not.toContain(LISTO);
  });

  it("con el aviso que dejó «Genera uno nuevo» y la tienda activa, sí; y no ofrece además otro enlace por uno vencido", async () => {
    m.aviso = "SK-01023";
    m.viejo = "skp_viejo";
    const a = await pagina({ numero: "SK-01023" });
    expect(aviso(a)).toMatchObject({ mostrar: true });
    expect(formulario(a)).toMatchObject({ enlaceVencido: false, numeroInicial: "SK-01023" });
  });

  it("con la tienda apagada no lo muestra, aunque esté el aviso", async () => {
    m.aviso = "SK-01023";
    m.activo = false;
    expect(aviso(await pagina())).toMatchObject({ mostrar: false });
  });

  it("sin aviso, el enlace vencido sigue ofreciendo «Envíame un enlace nuevo»", async () => {
    m.viejo = "skp_viejo";
    expect(formulario(await pagina({ motivo: "vencido" }))).toMatchObject({ enlaceVencido: true });
  });
});

describe("AvisoEnlaceNuevo · se muestra una vez y se borra (B7-ter T2, [14])", () => {
  let galleta = "";
  beforeEach(() => {
    reiniciar();
    galleta = "";
    vi.stubGlobal("document", {
      set cookie(v: string) {
        galleta = v;
      },
      get cookie() {
        return galleta;
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("con el aviso: el «Listo» como estado y, al pintarse, borra el aviso (un solo uso)", () => {
    const a = montar(AvisoEnlaceNuevo, { mostrar: true });
    const estado = buscar(a, (n) => n.props?.role === "status");
    expect(texto(estado)).toBe(LISTO);
    expect(AVISO_ENLACE_NUEVO).toBe(LISTO);
    correrEfectos();
    expect(galleta).toMatch(/^sk_enlace_nuevo=;/);
    expect(galleta).toContain("Max-Age=0");
    expect(galleta).toContain("Path=/pedido/recuperar");
  });

  it("se queda a la vista aunque la página se vuelva a pintar sin el aviso", () => {
    montar(AvisoEnlaceNuevo, { mostrar: true });
    expect(texto(montar(AvisoEnlaceNuevo, { mostrar: false }))).toBe(LISTO);
  });

  it("sin el aviso no pinta nada ni toca las cookies", () => {
    expect(montar(AvisoEnlaceNuevo, { mostrar: false })).toBeNull();
    correrEfectos();
    expect(galleta).toBe("");
  });
});
