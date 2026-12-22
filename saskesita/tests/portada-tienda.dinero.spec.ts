/**
 * B7-bis T3 · La portada de la tienda con lo que siembra la prueba y lo que la dueña arma en el panel
 * (área 2 de la matriz, CAT-01 y CAT-02):
 *  1. CAT-02/1 y CAT-01/1 · el destacado que la dueña elige en /panel/portada sale en «/» a la primera,
 *     aunque la portada ya estuviera en la caché con el anterior, con «Colección destacada · {serie}»; la
 *     foto lleva a su ficha.
 *  2. CAT-02/2 y CAT-01/7 · las series que marca «Mostrar en la portada» en /panel/series salen en
 *     «Colecciones por serie» por su orden, con su conteo, su imagen y el enlace a ?franquicia=.
 *  3. CAT-01/3, /4, /5, /6 y /8 · «Lo más nuevo» con el recién dado de alta primero y «Ver todo» a
 *     /catalogo; «Últimas piezas» con la pieza de 1 y sin la de 0 ni la de 4; «Preventas por cerrar» con la
 *     que cierra en 2 días y su «Cierra el …», sin la de 10 días ni la cerrada, y «Ver todo» a
 *     /catalogo?preventa=1&orden=cierre; las dos puertas («En existencia» sin preventas ni agotados,
 *     «Preventas» sin contado), y la franja de confianza sin prometer tarjeta ni MSI (fase 1).
 *  4. CAT-02/3 y CAT-01/9 · el aviso que la dueña captura en la marquesina sale en la tienda; el que ya
 *     venció y el que todavía no empieza, no.
 *
 * La portada y la marquesina son GLOBALES y sus secciones tienen 4 lugares: cada prueba toma el candado
 * de la configuración EXCLUSIVO (tests/fixtures.ts), para que ninguna otra prueba cree productos ni lea la
 * marquesina mientras tanto, y el del destacado del héroe (como portada.dinero y portada-panel.dinero).
 * Lo sembrado por SQL no invalida la caché de la tienda (60 s): `refrescarTienda` cambia el destacado
 * en el panel y lo regresa, que invalida `productos`, `catalogo` y `portada` (destacarProductoAction).
 * Todo lo que cambia lo devuelve en la misma prueba.
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { tomarCandado } from "./helpers/candado";
import { credencialesPresentes, entorno, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";
import { TEXTO_MOTIVO } from "../src/lib/tienda/avisame";

test.use({ storageState: ESTADO_SESION, configGlobal: "exclusivo" });

/** El nombre accesible de una tarjeta que no se puede comprar: «Ver producto: X (Agotado · sin piezas)». */
const CON_MOTIVO = new RegExp(`^Ver producto: .* \\((${Object.values(TEXTO_MOTIVO).join("|")})\\)$`);
test.describe.configure({ mode: "serial" });

/** El producto destacado del héroe (o null). */
const destacadoActual = async () =>
  (await consultaPg<{ id: string }>("select id from public.productos where destacado_portada"))[0]?.id ?? null;

/** Una serie de la prueba (slug con la MARCA: la limpieza la borra). */
async function serie(nombre: string, sufijo: string, extra: Record<string, unknown> = {}) {
  const slug = `${MARCA}-${sufijo}`;
  const { data, error } = await admin()
    .from("franquicias")
    .insert({ nombre, slug, ...extra })
    .select("id")
    .single();
  expect(error).toBeNull();
  return { id: data!.id as string, nombre, slug };
}

async function conFoto(productoId: string, foto: string): Promise<void> {
  await consultaPg("update public.productos set imagenes = $2 where id = $1", [productoId, [foto]]);
}

/** Guarda el destacado en el panel (la acción invalida `productos`, `catalogo` y `portada`). */
async function guardarDestacado(page: Page, valor: string): Promise<void> {
  await page.goto("/panel/portada");
  const region = page.getByRole("region", { name: "Colección destacada del héroe" });
  await region.getByLabel("Producto destacado").selectOption(valor);
  await Promise.all([page.waitForEvent("load"), region.getByRole("button", { name: "Guardar destacado" }).click()]);
  expect(await destacadoActual()).toBe(valor === "" ? null : valor);
}

/** Cambia el destacado a `idConFoto` y lo regresa: así la tienda deja la caché y lee lo sembrado. */
async function refrescarTienda(page: Page, idConFoto: string): Promise<void> {
  const previo = (await destacadoActual()) ?? "";
  await guardarDestacado(page, idConFoto);
  await guardarDestacado(page, previo);
}

/** Una fecha y hora en hora del Centro como la pide `datetime-local` («2026-12-21T13:05»). */
function horaCentro(ms: number): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Mexico_City",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** «23 de diciembre», el día de un instante en hora del Centro. */
const diaCentro = (ms: number) =>
  new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", day: "numeric", month: "long" }).format(
    new Date(ms),
  );

const seccion = (page: Page, titulo: string) =>
  page.locator("section", { has: page.getByRole("heading", { name: titulo, exact: true }) });

test.describe("E2E · la portada con lo sembrado y lo del panel (B7-bis T3)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let soltar: (() => Promise<void>) | undefined;
  let destacadoPrevio: string | null = null;
  let portadaPrevia: { valor: unknown } | null = null;

  test.beforeAll(async () => {
    // portada.dinero y portada-panel.dinero también cambian el destacado (tests/helpers/candado.ts).
    test.setTimeout(300_000);
    soltar = await tomarCandado("destacado_portada");
    destacadoPrevio = await destacadoActual();
    portadaPrevia = (await admin().from("configuracion").select("valor").eq("clave", "portada").maybeSingle()).data;
  });

  test.afterAll(async () => {
    // Red de seguridad: cada prueba ya regresa lo que cambió desde el panel.
    try {
      await consultaPg("update public.productos set destacado_portada = false where destacado_portada");
      if (destacadoPrevio) {
        await consultaPg("update public.productos set destacado_portada = true where id = $1", [destacadoPrevio]);
      }
      const a = admin();
      if (portadaPrevia) {
        await a.from("configuracion").upsert({ clave: "portada", valor: portadaPrevia.valor }, { onConflict: "clave" });
      } else {
        await a.from("configuracion").delete().eq("clave", "portada");
      }
      await limpiarTodo();
    } finally {
      await soltar?.();
    }
  });

  test("el destacado del panel sale en «/» a la primera, con su serie, y la foto abre la ficha (CAT-02/1, CAT-01/1)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const s = await serie(`${MARCA} Serie del héroe`, "serie-heroe");
    const nombre = `${MARCA} Héroe del panel`;
    const v = await crearVariante({ precio: 720, stock: 3, nombre, franquiciaId: s.id });
    const { data: prod } = await admin().from("productos").select("slug").eq("id", v.productoId).single();

    // La portada ya está en la caché con el héroe de antes. Sin destacado, el héroe es el comprable
    // más nuevo CON FOTO: la foto se le pone después de esta visita, para que no sea él.
    const heroe = page.locator("section", { has: page.getByRole("heading", { level: 1 }) });
    const suyo = heroe.getByRole("link", { name: `Ver ${nombre}` });
    await page.goto("/");
    await expect(heroe.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(suyo).toHaveCount(0);
    await conFoto(v.productoId, "/stickers/saskesita-07.png");

    await guardarDestacado(page, v.productoId);
    try {
      // Sin recargar de más: la primera visita ya lo trae.
      await page.goto("/");
      await expect(suyo).toBeVisible();
      await expect(suyo.locator('img[fetchpriority="high"]')).toHaveAttribute("src", /saskesita-07\.png/);
      await expect(heroe.locator("figcaption")).toHaveText(`Colección destacada · ${s.nombre}`);
      await suyo.click();
      await expect(page).toHaveURL(new RegExp(`/producto/${prod!.slug}$`));
      await expect(page.getByRole("heading", { level: 1, name: nombre })).toBeVisible();
    } finally {
      await guardarDestacado(page, destacadoPrevio ?? "");
    }
  });

  test("las series marcadas en /panel/series salen en «Colecciones por serie» con su conteo, su imagen y su enlace (CAT-02/2, CAT-01/7)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // Sin imagen propia, la serie usa la foto de su pieza más nueva. La portada solo muestra fotos del
    // Storage de Supabase (CSP); en local es http, y el panel solo acepta https para la imagen propia
    // de la serie: por eso aquí la imagen sale de la pieza.
    const imagen = `${entorno.url}/storage/v1/object/public/productos/${MARCA}-serie.png`;
    const primera = await serie(`${MARCA} Serie uno`, "serie-uno");
    const segunda = await serie(`${MARCA} Serie dos`, "serie-dos");
    await crearVariante({ precio: 300, stock: 2, franquiciaId: primera.id });
    const conImagen = await crearVariante({ precio: 310, stock: 2, franquiciaId: primera.id });
    await conFoto(conImagen.productoId, imagen);
    await crearVariante({ precio: 320, stock: 2, franquiciaId: segunda.id });

    // La dueña marca las dos en el panel; la segunda va antes (orden 1 contra 2).
    await page.goto("/panel/series");
    for (const [s, orden] of [
      [primera, 2],
      [segunda, 1],
    ] as const) {
      await page
        .getByRole("row")
        .filter({ has: page.getByRole("cell", { name: s.nombre, exact: true }) })
        .getByRole("button", { name: "Editar" })
        .click();
      await page.getByLabel("Orden").fill(String(orden));
      await page.getByLabel("Mostrar en la portada").check();
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      // Al guardar, el formulario vuelve a «Crear serie» (mientras guarda dice «Guardando…»).
      await expect(page.getByRole("button", { name: "Crear serie" })).toBeEnabled();
    }
    const { data: marcadas } = await admin()
      .from("franquicias")
      .select("slug, en_portada, orden")
      .in("slug", [primera.slug, segunda.slug])
      .order("orden");
    expect(marcadas).toEqual([
      { slug: segunda.slug, en_portada: true, orden: 1 },
      { slug: primera.slug, en_portada: true, orden: 2 },
    ]);

    try {
      // guardarEtiquetaAction invalida `productos`: la portada lee las series marcadas al momento.
      await page.goto("/");
      const colecciones = seccion(page, "Colecciones por serie");
      await expect(colecciones).toBeVisible();
      const enlaces = colecciones.getByRole("link");
      // Solo las marcadas, por su orden.
      await expect(enlaces).toHaveCount(2);
      await expect(enlaces.nth(0)).toHaveAttribute("href", `/catalogo?franquicia=${segunda.slug}`);
      await expect(enlaces.nth(0)).toContainText(segunda.nombre);
      await expect(enlaces.nth(0)).toContainText("1 pieza");
      await expect(enlaces.nth(1)).toHaveAttribute("href", `/catalogo?franquicia=${primera.slug}`);
      await expect(enlaces.nth(1)).toContainText(primera.nombre);
      await expect(enlaces.nth(1)).toContainText("2 piezas");
      await expect(enlaces.nth(1).locator("img")).toHaveAttribute("src", new RegExp(encodeURIComponent(imagen)));
      await enlaces.nth(0).click();
      await expect(page).toHaveURL(new RegExp(`/catalogo\\?franquicia=${segunda.slug}$`));
      await expect(page.getByRole("heading", { level: 1, name: segunda.nombre })).toBeVisible();
    } finally {
      // Se desmarcan desde el panel: la portada vuelve a lo de antes sin esperar la caché.
      await page.goto("/panel/series");
      for (const s of [primera, segunda]) {
        await page
          .getByRole("row")
          .filter({ has: page.getByRole("cell", { name: s.nombre, exact: true }) })
          .getByRole("button", { name: "Editar" })
          .click();
        await page.getByLabel("Mostrar en la portada").uncheck();
        await page.getByRole("button", { name: "Guardar cambios" }).click();
        await expect(page.getByRole("button", { name: "Crear serie" })).toBeEnabled();
      }
      await consultaPg("update public.franquicias set en_portada = false where slug like $1", [`${MARCA}-%`]);
    }
  });

  test("«Lo más nuevo», «Últimas piezas», «Preventas por cerrar», las dos puertas y la franja de confianza (CAT-01/3, /4, /5, /6, /8)", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const ahora = Date.now();
    const DIA = 86_400_000;
    const pronto = new Date(ahora + 3 * DIA).toISOString().slice(0, 10);
    const preventa = async (nombre: string, cierreMs: number) => {
      const v = await crearVariante({ precio: 900, stock: 0, esPreventa: true, nombre, fechaEstimada: pronto });
      await consultaPg("update public.productos set preventa_cierre_en = $2 where id = $1", [
        v.productoId,
        new Date(cierreMs).toISOString(),
      ]);
      return v;
    };
    const porCerrar = `${MARCA} Preventa por cerrar`;
    const lejana = `${MARCA} Preventa de diez días`;
    const cerrada = `${MARCA} Preventa cerrada`;
    const ultima = `${MARCA} Última pieza`;
    const cuatro = `${MARCA} Cuatro piezas`;
    const agotado = `${MARCA} Agotado`;
    const nuevo = `${MARCA} Recién dado de alta`;
    const cierreProximo = ahora + 2 * DIA;
    await preventa(porCerrar, cierreProximo);
    await preventa(lejana, ahora + 10 * DIA);
    await preventa(cerrada, ahora - 3_600_000);
    // «Últimas piezas» ordena por existencias: la de 1 va delante de las de 2 y 3 que dejen otras pruebas.
    await crearVariante({ precio: 410, stock: 1, nombre: ultima });
    await crearVariante({ precio: 420, stock: 4, nombre: cuatro });
    await crearVariante({ precio: 430, stock: 0, nombre: agotado });
    // El último en darse de alta (con foto, para refrescar la tienda con él).
    const vNuevo = await crearVariante({ precio: 440, stock: 5, nombre: nuevo });
    await conFoto(vNuevo.productoId, "/stickers/saskesita-08.png");
    await refrescarTienda(page, vNuevo.productoId);

    const tarjeta = (s: ReturnType<typeof seccion>, nombreProducto: string) =>
      s.getByRole("link", { name: new RegExp(`^Ver (producto|preventa): ${nombreProducto}( \\(|$)`) });

    await page.goto("/");
    await test.step("CAT-01/4 · «Lo más nuevo»: el recién dado de alta primero; «Ver todo» lleva a /catalogo", async () => {
      const nuevos = seccion(page, "Lo más nuevo");
      await expect(nuevos.getByRole("link", { name: /^Ver (producto|preventa): / }).first()).toHaveAccessibleName(
        `Ver producto: ${nuevo}`,
      );
      await expect(nuevos.getByRole("link", { name: "Ver todo: Lo más nuevo" })).toHaveAttribute("href", "/catalogo");
    });

    await test.step("CAT-01/5 · «Últimas piezas»: la de 1 pieza sí; la de 0 y la de 4, no", async () => {
      const ultimas = seccion(page, "Últimas piezas");
      await expect(tarjeta(ultimas, ultima)).toBeVisible();
      await expect(tarjeta(ultimas, cuatro)).toHaveCount(0);
      await expect(tarjeta(ultimas, agotado)).toHaveCount(0);
      await expect(tarjeta(ultimas, porCerrar)).toHaveCount(0);
    });

    await test.step("CAT-01/6 · «Preventas por cerrar»: la de 2 días con su «Cierra el …»; ni la de 10 días ni la cerrada", async () => {
      const cierran = seccion(page, "Preventas por cerrar");
      await expect(cierran).toBeVisible();
      await expect(page.getByRole("heading", { name: "En preventa", exact: true })).toHaveCount(0);
      const suya = tarjeta(cierran, porCerrar);
      await expect(suya).toBeVisible();
      // «Cierra el …» va debajo de su tarjeta, en el mismo envoltorio.
      const envoltorio = cierran.locator("div.flex-col", {
        has: page.getByRole("link", { name: `Ver preventa: ${porCerrar}`, exact: true }),
      });
      await expect(envoltorio.locator("p")).toHaveText(
        new RegExp(`^Cierra el ${diaCentro(cierreProximo)} a las .+ \\(hora del Centro\\)$`),
      );
      await expect(tarjeta(cierran, lejana)).toHaveCount(0);
      await expect(tarjeta(cierran, cerrada)).toHaveCount(0);
      await expect(cierran.getByRole("link", { name: "Ver todo: Preventas por cerrar" })).toHaveAttribute(
        "href",
        "/catalogo?preventa=1&orden=cierre",
      );
    });

    await test.step("CAT-01/8 · la franja de confianza dice cómo se paga en la fase 1, sin tarjeta ni MSI", async () => {
      const titulo = page.getByRole("heading", { name: "Pagos seguros", exact: true });
      const bloque = titulo.locator("..");
      await expect(bloque.locator("p")).toHaveText("Transferencia y pago contra entrega");
      // Toda la franja (los tres bloques), sin prometer tarjeta ni meses sin intereses.
      const franja = bloque.locator("..");
      await expect(franja.getByRole("heading")).toHaveText(["Envío a todo México", "Pagos seguros", "Atención cercana"]);
      await expect(franja).not.toContainText(/tarjeta|MSI|meses sin intereses/i);
    });

    await test.step("CAT-01/3 · «En existencia»: solo piezas de contado con existencias", async () => {
      const puertas = page.getByRole("navigation", { name: "Comprar por tipo" });
      await puertas.getByRole("link", { name: /En existencia/ }).click();
      await expect(page).toHaveURL(/\/catalogo\?disponibles=1$/);
      const lista = page.getByRole("main");
      for (const n of [nuevo, ultima, cuatro]) {
        await expect(lista.getByRole("link", { name: `Ver producto: ${n}`, exact: true })).toBeVisible();
      }
      for (const n of [agotado, porCerrar, lejana, cerrada]) {
        await expect(lista.getByRole("link", { name: new RegExp(n) })).toHaveCount(0);
      }
      // Ninguna tarjeta de la página es preventa ni dice «Agotado»: el motivo va entre paréntesis al final
      // de su nombre accesible (TarjetaProducto). No basta buscar un «(»: la semilla trae «Manga Vol. 1
      // (ESP)», de contado y con existencias, y en una base recién reiniciada sale en esta página.
      await expect(lista.getByRole("link", { name: /^Ver preventa: / })).toHaveCount(0);
      await expect(lista.getByRole("link", { name: CON_MOTIVO })).toHaveCount(0);
    });

    await test.step("CAT-01/3 · «Preventas»: las preventas y nada de contado", async () => {
      await page.goto("/");
      await page.getByRole("navigation", { name: "Comprar por tipo" }).getByRole("link", { name: /Preventas/ }).click();
      await expect(page).toHaveURL(/\/catalogo\?preventa=1$/);
      const lista = page.getByRole("main");
      for (const n of [porCerrar, lejana]) {
        await expect(lista.getByRole("link", { name: `Ver preventa: ${n}`, exact: true })).toBeVisible();
      }
      await expect(lista.getByRole("link", { name: /^Ver producto: / })).toHaveCount(0);
    });
  });

  test("el aviso que la dueña captura sale en la marquesina; el vencido y el que no empieza, no (CAT-02/3, CAT-01/9)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const vigente = `Vigente ${MARCA}`;
    const vencido = `Vencido ${MARCA}`;
    const futuro = `Futuro ${MARCA}`;
    const ahora = Date.now();
    const DIA = 86_400_000;

    await page.goto("/panel/portada");
    const marquesina = page.getByRole("region", { name: "Marquesina de avisos" });
    // Quita lo que hubiera (se devuelve al final) y captura tres avisos.
    while ((await marquesina.getByRole("button", { name: /^Quitar aviso / }).count()) > 0) {
      await marquesina.getByRole("button", { name: /^Quitar aviso / }).first().click();
    }
    const avisos: [string, string, string][] = [
      [vigente, horaCentro(ahora - DIA), horaCentro(ahora + DIA)],
      [vencido, horaCentro(ahora - 2 * DIA), horaCentro(ahora - DIA)],
      [futuro, horaCentro(ahora + DIA), ""],
    ];
    for (const [i, [texto, desde, hasta]] of avisos.entries()) {
      await marquesina.getByRole("button", { name: "+ Agregar aviso" }).click();
      await marquesina.getByLabel(`Texto del aviso ${i + 1}`).fill(texto);
      await marquesina.getByLabel(`Desde (aviso ${i + 1})`).fill(desde);
      if (hasta) await marquesina.getByLabel(`Hasta (aviso ${i + 1})`).fill(hasta);
    }
    await Promise.all([
      page.waitForEvent("load"),
      marquesina.getByRole("button", { name: "Guardar marquesina" }).click(),
    ]);
    const { data: guardada } = await admin().from("configuracion").select("valor").eq("clave", "portada").single();
    expect((guardada!.valor as { marquesina: { texto: string }[] }).marquesina.map((a) => a.texto)).toEqual([
      vigente,
      vencido,
      futuro,
    ]);

    try {
      // guardarConfigAction invalida `portada`: la tienda la lee al momento.
      await page.goto("/");
      const cinta = page.getByRole("region", { name: "Avisos de la tienda" });
      await expect(cinta.getByRole("listitem")).toHaveText([vigente]);
      await expect(page.getByText(vencido)).toHaveCount(0);
      await expect(page.getByText(futuro)).toHaveCount(0);
    } finally {
      // Se devuelve la fila de antes; el cambio de destacado invalida `portada` (como portada-panel).
      const a = admin();
      if (portadaPrevia) {
        await a.from("configuracion").upsert({ clave: "portada", valor: portadaPrevia.valor }, { onConflict: "clave" });
      } else {
        await a.from("configuracion").delete().eq("clave", "portada");
      }
      const v = await crearVariante({ precio: 450, stock: 2 });
      await conFoto(v.productoId, "/stickers/saskesita-09.png");
      await refrescarTienda(page, v.productoId);
      await page.goto("/");
      await expect(page.getByText(vigente)).toHaveCount(0);
    }
  });
});
