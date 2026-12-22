/**
 * Fase 5 · editor de productos (spec preventas §6): cierre en hora del Centro, cupo
 * y límite por persona se guardan; el aviso del cierre posterior a la llegada no
 * bloquea; una preventa en borrador también necesita fecha (§1).
 *
 * B5 T4 (B/PV-02, inv:preventas/PV-02/4, PV-06/1 y PV-06/4; T&C 6.1): con pedidos
 * por llegar el editor no mueve la fecha; «Cambiar fecha y avisar» en Preventas sí,
 * y la ficha y las compras nuevas toman la fecha nueva.
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { borrarFotosDeMarca, subirFotoDePrueba } from "./helpers/editor-producto";
import { credencialesPresentes, MARCA, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { apartar, crearPreventaProducto, enFila } from "./helpers/fila";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { sql } from "./helpers/pedido-y-pago";
import { fechaCentro } from "./helpers/preventas-bd";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

const enDias = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const AVISO = "Ojo: el cierre queda después de la fecha estimada de llegada.";

test.describe("E2E · editor con cierre, cupo y límite (fase 5)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  // R14: cada prueba con su propia IP, para no chocar con el límite por IP de otras suites.
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await borrarFotosDeMarca(MARCA);
    await limpiarTodo();
  });

  async function llenarPreventa(page: import("@playwright/test").Page, slug: string, estado: "activo" | "borrador") {
    await page.goto("/panel/productos/nuevo");
    await page.getByLabel("Nombre del producto").fill(`${MARCA} ${slug}`);
    await page.getByLabel("Slug (URL)").fill(slug);
    await page.getByLabel("Precio base").fill("900");
    await page.getByLabel("Estado", { exact: true }).selectOption(estado);
    await page.getByLabel("País de origen").fill("Japón");
    await page.getByRole("checkbox", { name: /^Es preventa/ }).check();
    await page.getByLabel("% de anticipo").fill("40");
  }

  test("guarda cierre, cupo y límite; el aviso del cierre tardío no bloquea", async ({ page }) => {
    const slug = `${MARCA}-e2e-cupo`;
    await llenarPreventa(page, slug, "activo");
    // Fase 6 (spec panel-hoy §6): publicar pide foto.
    await subirFotoDePrueba(page);
    await page.getByLabel("Fecha estimada de llegada").fill(enDias(30));
    const cierre = page.getByLabel("Cierre de la preventa (hora del Centro)");
    await cierre.fill(`${enDias(40)}T18:00`);
    await expect(page.getByText(AVISO)).toBeVisible();
    await cierre.fill(`${enDias(20)}T18:00`);
    await expect(page.getByText(AVISO)).toHaveCount(0);
    await page.getByLabel("Cupo (piezas)").fill("12");
    await page.getByLabel("Límite por persona").fill("2");
    await page.getByRole("button", { name: "Crear producto" }).click();
    await page.waitForURL("**/panel/productos");

    const [fila] = await sql<{ cierre: string; cupo: number; limite: number }>(
      `select to_char(preventa_cierre_en at time zone 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI') as cierre,
              preventa_cupo as cupo, preventa_limite_por_persona as limite
         from public.productos where slug = $1`,
      [slug],
    );
    expect(fila).toEqual({ cierre: `${enDias(20)}T18:00`, cupo: 12, limite: 2 });
  });

  test("una preventa en borrador sin fecha no se guarda", async ({ page }) => {
    const slug = `${MARCA}-e2e-borrador`;
    await llenarPreventa(page, slug, "borrador");
    await page.getByRole("button", { name: "Crear producto" }).click();
    await expect(page.getByText("Una preventa necesita su fecha estimada de llegada, aunque esté en borrador.")).toBeVisible();
    expect(await sql("select id from public.productos where slug = $1", [slug])).toHaveLength(0);
  });

  // Fix ronda 2 de la Tarea 7: `cierreDesdeCampo` da null con un campo ilegible (año de 5 dígitos,
  // segundos, texto libre) y null también significa «sin cierre»; sin la regla del Step 5.6 se
  // guardaría una preventa sin tope de tiempo sin avisar. Chromium deja teclear el año de 5 dígitos.
  test("un cierre ilegible no se guarda como «sin cierre»", async ({ page }) => {
    const slug = `${MARCA}-e2e-cierre-ilegible`;
    await llenarPreventa(page, slug, "activo");
    await page.getByLabel("Fecha estimada de llegada").fill(enDias(30));
    await page.getByLabel("Cierre de la preventa (hora del Centro)").fill("20261-12-15T17:30");
    await page.getByRole("button", { name: "Crear producto" }).click();
    await expect(page.getByText("La fecha y hora de cierre no son válidas.")).toBeVisible();
    expect(await sql("select id from public.productos where slug = $1", [slug])).toHaveLength(0);
  });
});

/**
 * Como la ficha con la tienda apagada pinta «Llega aprox. <día de mes>» (mismo cálculo que la página).
 * Ojo con la zona: ese bloque viejo hace `new Date("AAAA-MM-DD")` (medianoche UTC) y lo formatea sin
 * `timeZone`, en la zona del proceso; en una máquina con la hora del Centro sale el día ANTERIOR a la
 * fecha guardada (en un servidor en UTC, el mismo día). Aquí se calcula igual a propósito, en la misma
 * máquina que el servidor de prueba: se compara con lo que pinta la página, no con la fecha real. El
 * bloque con la tienda encendida («Llega a la tienda aprox. en <mes año>», preventas-ficha.encendido)
 * formatea en UTC al mediodía y no tiene ese desfase.
 */
const diaMes = (f: string) => new Date(f).toLocaleDateString("es-MX", { day: "numeric", month: "long" });
/** El mes y año del bloque con la tienda encendida (`mesAnio` de src/lib/checkout/entrega, en UTC). */
const mesAnio = (f: string) =>
  new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${f}T12:00:00Z`),
  );
/** El bloque de preventa de la ficha y cómo pinta la llegada, según el modo de la tienda (B7 T2). */
const bloquePreventa = (page: Page) =>
  TIENDA_ENCENDIDA
    ? page.getByRole("region", { name: "Preventa" })
    : page.getByText("Producto en preventa", { exact: true }).locator("..");
const llegaEn = (f: string) =>
  TIENDA_ENCENDIDA ? `Llega a la tienda aprox. en ${mesAnio(f)}.` : `Llega aprox. ${diaMes(f)}.`;

/** Una preventa con un pedido verificado (por llegar), con su slug, su fecha y la promesa del pedido. */
async function preventaConPedido(jefa: UsuarioPrueba) {
  const pv = await crearPreventaProducto();
  const pedido = await enFila(jefa, pv.varianteId, 1); // anticipo verificado: preventa por llegar
  const [p] = await sql<{ slug: string; fecha: string }>(
    "select slug, fecha_estimada_llegada::text as fecha from public.productos where id = $1",
    [pv.productoId],
  );
  const [i] = await sql<{ prometida: string }>(
    "select llegada_prometida::text as prometida from public.pedido_items where pedido_id = $1",
    [pedido.id],
  );
  return { pv, pedido, slug: p.slug, fechaVieja: p.fecha, prometidaVieja: i.prometida };
}

test.describe("E2E · B5 T4: la fecha de una preventa con pedidos por llegar se cambia avisando", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    jefa = await crearAdmin();
  });
  // R14: cada prueba con su propia IP, para no chocar con el límite por IP de otras suites.
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("con pedidos por llegar, la fecha se cambia solo en Preventas", async ({ page }) => {
    test.setTimeout(90_000);
    const { pv, fechaVieja } = await preventaConPedido(jefa);
    await page.goto(`/panel/productos/${pv.productoId}/editar`);
    await expect(page.getByLabel("Fecha estimada de llegada")).toBeDisabled();
    await expect(page.getByRole("link", { name: /Cambiar fecha y avisar/ })).toHaveAttribute(
      "href",
      `/panel/preventas/${pv.productoId}#nueva-fecha`,
    );

    // Lo demás se sigue guardando; la fecha no se mueve.
    const nombre = `${MARCA} Preventa renombrada`;
    await page.getByLabel("Nombre del producto").fill(nombre);
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.waitForURL("**/panel/productos");
    const [p] = await sql<{ nombre: string; fecha: string }>(
      "select nombre, fecha_estimada_llegada::text as fecha from public.productos where id = $1",
      [pv.productoId],
    );
    expect(p).toEqual({ nombre, fecha: fechaVieja });
  });

  test.describe("cambio por pantalla y lo que ve la clienta", () => {
    // Las dos pruebas siguen a la misma preventa: la segunda mira lo que dejó la primera.
    test.describe.configure({ mode: "serial" });
    let caso: Awaited<ReturnType<typeof preventaConPedido>>;
    const fechaNueva = fechaCentro(150);
    /** Cuándo se pidió por primera vez la ficha (el slug es nuevo: su caché nace después). */
    let vistaVieja = 0;

    test.beforeAll(async () => {
      test.setTimeout(120_000);
      caso = await preventaConPedido(jefa);
    });

    test("«Cambiar fecha y avisar» por pantalla mueve la fecha y avisa, sin tocar la promesa (PV-06/1)", async ({ page }) => {
      test.setTimeout(90_000);
      const { pv, pedido, slug, fechaVieja, prometidaVieja } = caso;
      // La ficha ya se vio con la fecha vieja: queda en el caché de 60 s (riesgo (e) de T4).
      vistaVieja = Date.now();
      await page.goto(`/producto/${slug}`);
      await expect(bloquePreventa(page)).toContainText(llegaEn(fechaVieja));

      await page.goto(`/panel/preventas/${pv.productoId}`);
      await page.getByLabel("Nueva fecha estimada de llegada").fill(fechaNueva);
      await page.getByRole("button", { name: "Cambiar fecha y avisar" }).click();
      // Se confirma a mano: el manejador de aceptarConfirmaciones solo salta antes de otra acción
      // en la página, y después de este clic la prueba ya solo mira la BD.
      const dialogo = page.locator("dialog[data-confirmacion][open]");
      await expect(dialogo).toContainText("Se manda el correo «Nueva fecha estimada» a cada clienta");
      await dialogo.locator("[data-confirmar]").click();

      await expect
        .poll(
          async () =>
            (
              await sql<{ fecha: string }>(
                "select fecha_estimada_llegada::text as fecha from public.productos where id = $1",
                [pv.productoId],
              )
            )[0].fecha,
          { timeout: 20_000 },
        )
        .toBe(fechaNueva);
      const avisos = await sql<{ tipo: string }>("select tipo from public.avisos where clave_idem = $1", [
        `fecha:${pedido.id}:${pv.productoId}:${fechaNueva}`,
      ]);
      expect(avisos).toEqual([{ tipo: "preventa_nueva_fecha" }]);
      const [i] = await sql<{ prometida: string }>(
        "select llegada_prometida::text as prometida from public.pedido_items where pedido_id = $1",
        [pedido.id],
      );
      expect(i.prometida).toBe(prometidaVieja);
    });

    test("la ficha y la compra nueva usan la fecha nueva (PV-06/4)", async ({ page }) => {
      test.setTimeout(90_000);
      const { pv, slug, fechaVieja, prometidaVieja } = caso;
      // Con la tienda apagada la ficha muestra el bloque «Producto en preventa»; con la
      // tienda encendida, «Llega a la tienda aprox. en <mes año>» (preventas-ficha.encendido).
      // Una sola carga, sin recargar hasta que salga: la fecha nueva tiene que venir de que
      // «Cambiar fecha y avisar» invalidó el caché, no de que caducaron sus 60 s.
      expect(vistaVieja, "la prueba anterior vio la ficha vieja").toBeGreaterThan(0);
      await page.goto(`/producto/${slug}`);
      const bloque = bloquePreventa(page);
      await expect(bloque).toContainText(llegaEn(fechaNueva));
      await expect(bloque).not.toContainText(TIENDA_ENCENDIDA ? mesAnio(fechaVieja) : diaMes(fechaVieja));
      expect(
        Date.now() - vistaVieja,
        "menos de 60 s desde que se vio la ficha vieja (si no, el caché habría caducado solo)",
      ).toBeLessThan(60_000);

      const nuevo = await apartar(pv.varianteId);
      const [r] = await sql<{ prometida: string; esperada: string }>(
        `select i.llegada_prometida::text as prometida,
                greatest(public._fin_de_mes($2::date), (now() at time zone 'America/Mexico_City')::date)::text as esperada
           from public.pedido_items i where i.pedido_id = $1`,
        [nuevo.id, fechaNueva],
      );
      expect(r.prometida).toBe(r.esperada);
      expect(r.prometida).not.toBe(prometidaVieja);
    });
  });
});
