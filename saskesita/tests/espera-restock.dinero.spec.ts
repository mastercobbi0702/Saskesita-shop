/**
 * E2E de "avísame cuando vuelva" en la ficha de un producto AGOTADO (siembra
 * productos reales contra la Supabase LOCAL).
 *
 * Cubre el flujo completo del visitante y su premisa de negocio:
 *  - El agotado NO aparece en el catálogo (regla deliberada) pero su ficha SÍ
 *    es alcanzable por slug: es justo ahí donde hay que capturar la demanda.
 *  - El formulario solo existe cuando está agotado (con stock no estorba).
 *  - Al registrarse, el formulario se reemplaza por el agradecimiento Y la fila
 *    aterriza en la BD con el correo normalizado y sin avisar.
 *  - Registrarse dos veces no duplica ni revela que ya estaba (anti-enumeración).
 *
 * Va en el proyecto `dinero` porque SIEMBRA datos en la BD local. Con
 * `fullyParallel` y `retries: 2`, cada caso que ESCRIBE siembra su propia
 * variante y su propio correo: así ningún test depende del orden ni de que otro
 * haya corrido, y un reintento vuelve a partir de cero. Limpia por MARCA (la
 * tabla cuelga de `variantes` con ON DELETE CASCADE).
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

interface Sembrado {
  slug: string;
  nombre: string;
  varianteId: string;
}

let agotado: Sembrado;
let conStock: Sembrado;

/** Siembra un producto de contado SIN stock y devuelve lo que la UI necesita. */
async function sembrarAgotado(stock = 0): Promise<Sembrado> {
  const v = await crearVariante({ precio: 420, stock });
  const { data } = await admin()
    .from("productos")
    .select("slug, nombre")
    .eq("id", v.productoId)
    .single();
  const p = data as { slug: string; nombre: string };
  return { ...p, varianteId: v.varianteId };
}

// Los locators van por TEXTO y el rol se asserta aparte con `toHaveRole`:
// `getByRole("status"/"alert")` a secas choca con el anunciador de rutas de
// Next (`#__next-route-announcer__`, un role=alert vacío siempre presente) y
// con el aviso del carrito, y Playwright falla por modo estricto.
const TEXTO_ACUSE = /Te avisaremos en cuanto/;
const TEXTO_ERROR = "Escribe un correo válido.";

/** Filas de espera de una variante, leídas con service_role (RLS es cerrada). */
async function esperaDe(varianteId: string) {
  const { data } = await admin()
    .from("espera_restock")
    .select("email, avisado_en")
    .eq("variante_id", varianteId);
  return data ?? [];
}

test.describe("E2E · avísame cuando vuelva (producto agotado)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    // Solo para los casos de LECTURA; los de escritura siembran los suyos.
    [agotado, conStock] = await Promise.all([
      sembrarAgotado(),
      sembrarAgotado(5),
    ]);
  });

  test.afterAll(async () => {
    await admin().from("espera_restock").delete().like("email", `${MARCA}%`);
    await limpiarTodo();
  });

  test("el agotado se oculta del catálogo pero su ficha sigue siendo alcanzable", async ({
    page,
  }) => {
    // Se busca por NOMBRE exacto, no por la MARCA: la marca es por WORKER y la
    // comparten todos los specs que corren en él, así que `?q=MARCA` devuelve
    // decenas de productos y pagina, dejando estas tarjetas fuera de la primera
    // página.
    await page.goto(`/catalogo?q=${encodeURIComponent(conStock.nombre)}`);
    await expect(
      page.getByRole("link", { name: `Ver producto: ${conStock.nombre}` }),
      "el que tiene stock sí se lista",
    ).toBeVisible();

    // El agotado NO aparece ni buscándolo por su nombre exacto. Esa ocultación
    // es la razón de ser de esta feature: sin ella la demanda se perdería sin
    // dejar rastro.
    await page.goto(`/catalogo?q=${encodeURIComponent(agotado.nombre)}`);
    await expect(
      page.getByRole("link", { name: `Ver producto: ${agotado.nombre}` }),
    ).toHaveCount(0);

    // Pero por slug (un enlace guardado, una historia de Instagram) sí entra.
    await page.goto(`/producto/${agotado.slug}`);
    await expect(
      page.getByRole("heading", { name: agotado.nombre }),
    ).toBeVisible();
    await expect(page.getByText(/Disponibilidad:/)).toContainText("Agotado");
    await expect(page.getByRole("button", { name: "Agotado" })).toBeDisabled();
  });

  test("el formulario solo aparece cuando está agotado", async ({ page }) => {
    await page.goto(`/producto/${conStock.slug}`);
    await expect(page.getByLabel("¿Te avisamos cuando vuelva?")).toHaveCount(0);

    await page.goto(`/producto/${agotado.slug}`);
    await expect(page.getByLabel("¿Te avisamos cuando vuelva?")).toBeVisible();
  });

  test("registrarse deja la fila en la BD y agradece en pantalla", async ({
    page,
  }) => {
    const p = await sembrarAgotado();
    const correo = `${MARCA}-alta@saskesita.test`;

    await page.goto(`/producto/${p.slug}`);
    await page.getByLabel("¿Te avisamos cuando vuelva?").fill(correo);
    await page.getByRole("button", { name: "Avisarme" }).click();

    // El formulario se reemplaza por el acuse, y el acuse se ANUNCIA
    // (role=status) para quien navega con lector de pantalla.
    const acuse = page.getByText(TEXTO_ACUSE);
    await expect(acuse).toBeVisible();
    await expect(acuse).toHaveRole("status");
    await expect(acuse).toContainText(p.nombre);
    await expect(page.getByRole("button", { name: "Avisarme" })).toHaveCount(0);

    const filas = await esperaDe(p.varianteId);
    expect(filas).toHaveLength(1);
    expect(filas[0]?.email).toBe(correo);
    expect(filas[0]?.avisado_en, "nace sin avisar").toBeNull();
  });

  test("un correo mal formado se rechaza con un aviso accesible y no registra nada", async ({
    page,
  }) => {
    const p = await sembrarAgotado();

    await page.goto(`/producto/${p.slug}`);
    // `type=email` bloquearía el envío en el navegador, así que se desactiva la
    // validación nativa para llegar a la Server Action y probar SU defensa: el
    // servidor no puede confiar en la validación del cliente.
    await page
      .locator("form")
      .filter({ has: page.getByRole("button", { name: "Avisarme" }) })
      .evaluate((f: HTMLFormElement) => f.setAttribute("novalidate", ""));
    await page.getByLabel("¿Te avisamos cuando vuelva?").fill("no-es-correo@");
    await page.getByRole("button", { name: "Avisarme" }).click();

    const aviso = page.getByText(TEXTO_ERROR);
    await expect(aviso).toBeVisible();
    await expect(aviso, "el error se anuncia, no solo se pinta").toHaveRole(
      "alert",
    );
    expect(await esperaDe(p.varianteId)).toHaveLength(0);
  });

  test("registrarse dos veces no duplica ni revela que ya estaba", async ({
    page,
  }) => {
    const p = await sembrarAgotado();
    const correo = `${MARCA}-repetido@saskesita.test`;

    for (const intento of [1, 2]) {
      await page.goto(`/producto/${p.slug}`);
      await page.getByLabel("¿Te avisamos cuando vuelva?").fill(correo);
      await page.getByRole("button", { name: "Avisarme" }).click();

      // Anti-enumeración: el segundo intento da EXACTAMENTE el mismo acuse que
      // el primero, sin pistas de que el correo ya estaba registrado.
      await expect(
        page.getByText(TEXTO_ACUSE),
        `intento ${intento}`,
      ).toBeVisible();
      await expect(page.getByText(TEXTO_ERROR)).toHaveCount(0);
    }

    expect(
      await esperaDe(p.varianteId),
      "sigue habiendo una sola fila",
    ).toHaveLength(1);
  });
});
