/**
 * E2E DINERO · CRUD REAL de productos desde el panel (MUTA la BD local).
 *
 * A diferencia de `admin-productos.admin.spec.ts` (que solo verifica estructura
 * sin guardar nada), esta suite CREA un producto de verdad por el formulario de
 * `/panel/productos/nuevo` (nombre con MARCA, categoría, precio, variante con
 * SKU y stock), comprueba que aparece en el listado del panel Y en el catálogo
 * público, lo EDITA (cambio de precio) y lo DESACTIVA (la UI no ofrece borrado:
 * el retiro del catálogo se hace poniendo el estado en "Inactivo"), verificando
 * cada paso en la UI y en la base de datos.
 *
 * Corre en el proyecto Playwright `dinero`, que NO define `storageState` ni
 * depende del proyecto `setup`; por eso la sesión de admin se carga aquí con
 * `test.use` desde `tests/.auth/admin.json` (la guarda `auth.setup.ts`). Si el
 * archivo no existe (setup omitido por falta de QA_ADMIN_*), la suite se salta
 * elegante. También se salta sin credenciales de la Supabase local.
 *
 * Todos los residuos se limpian por `MARCA` al terminar (el slug del producto
 * empieza con `MARCA-`, que es la llave de `limpiarPorMarca`).
 */
import "./helpers/setup-ws";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { borrarFotosDeMarca, subirFotoDePrueba } from "./helpers/editor-producto";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

// Sesión de administradora guardada por `auth.setup.ts` (mismo archivo que usa
// el proyecto `admin` en playwright.config.ts).
const SESION_ADMIN = "tests/.auth/admin.json";
const HAY_SESION_ADMIN = existsSync(resolve(process.cwd(), SESION_ADMIN));

// El proyecto `dinero` no define storageState: la cargamos aquí. Si el archivo
// no existe, usamos un estado VACÍO para que Playwright no truene al crear el
// contexto (los tests igualmente se saltan más abajo).
test.use({
  storageState: HAY_SESION_ADMIN
    ? SESION_ADMIN
    : { cookies: [], origins: [] },
});

test.describe("E2E · CRUD de productos por el panel (crea/edita/desactiva de verdad)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(
    !HAY_SESION_ADMIN,
    "Sin sesión admin (tests/.auth/admin.json): se omite.",
  );

  test.afterAll(async () => {
    await borrarFotosDeMarca(MARCA);
    await limpiarTodo();
  });

  test("alta real por el formulario, visible en panel y catálogo; editar precio; desactivar lo retira del catálogo", async ({
    page,
  }) => {
    // Recorrido largo (alta + catálogo público + 2 ediciones): más margen.
    test.setTimeout(150_000);

    const nombre = `${MARCA} Peluche CRUD`;
    const slug = `${MARCA}-crud`;
    const sku = `${MARCA}-crud-sku`;

    // ——— ALTA ———
    await page.goto("/panel/productos/nuevo");
    await page.getByLabel("Nombre del producto").fill(nombre);
    await page.getByLabel("Slug (URL)").fill(slug);

    // Categoría real: la primera opción después de "Sin categoría".
    const categoria = page.getByLabel("Categoría", { exact: true });
    const nombreCategoria =
      (await categoria.locator("option").nth(1).textContent())?.trim() ?? "";
    await categoria.selectOption({ index: 1 });

    await page.getByLabel("Precio base").fill("450");
    await page.getByLabel("Estado").selectOption("activo");
    // Fase 6 (spec panel-hoy §6): publicar pide foto y país de origen.
    await page.getByLabel("País de origen").fill("Japón");
    await subirFotoDePrueba(page);

    // Variante única: talla U (primer input con placeholder "—"), SKU marcado
    // y stock 5 (primer input numérico de la fila; el segundo es el precio).
    const filaVariante = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Variantes" }) })
      .locator("tbody tr")
      .first();
    await filaVariante.getByPlaceholder("—").first().fill("U");
    await filaVariante.getByPlaceholder("SKU").fill(sku);
    await filaVariante.locator('input[type="number"]').first().fill("5");

    await page.getByRole("button", { name: "Crear producto" }).click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });

    // Panel: la fila nueva aparece (el listado ordena por más recientes) con
    // precio formateado, insignia "Activo" y su categoría.
    const fila = page.getByRole("row").filter({ hasText: nombre });
    await expect(fila).toBeVisible({ timeout: 10_000 });
    await expect(fila.getByText("$450.00")).toBeVisible();
    await expect(fila.getByText("Activo", { exact: true })).toBeVisible();
    if (nombreCategoria) {
      await expect(fila.getByText(nombreCategoria)).toBeVisible();
    }

    // BD: producto activo con su variante e inventario inicial.
    const { data: prod } = await admin()
      .from("productos")
      .select("id, estado, precio_base")
      .eq("slug", slug)
      .single();
    expect(prod).not.toBeNull();
    expect(prod!.estado).toBe("activo");
    expect(Number(prod!.precio_base)).toBe(450);
    const { data: variante } = await admin()
      .from("variantes")
      .select("id, producto_id")
      .eq("sku", sku)
      .single();
    expect(variante!.producto_id).toBe(prod!.id);
    const { data: inv } = await admin()
      .from("inventario")
      .select("stock_actual")
      .eq("variante_id", variante!.id)
      .single();
    expect(inv!.stock_actual).toBe(5);

    // Catálogo PÚBLICO: buscando por su nombre aparece la tarjeta con el CTA
    // accesible "Ver producto: …". La invalidación usa stale-while-revalidate
    // (revalidateTag "max"): la PRIMERA visita puede servir la caché vieja y
    // disparar el refresco en segundo plano → recargamos hasta ver lo fresco.
    await page.goto(`/catalogo?q=${encodeURIComponent(nombre)}`);
    await expect(async () => {
      await page.reload();
      await expect(
        page.getByRole("link", { name: `Ver producto: ${nombre}` }),
      ).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });

    // Y su ficha pública responde con el nombre y el precio.
    await page.goto(`/producto/${slug}`);
    await expect(
      page.getByRole("heading", { level: 1, name: nombre }),
    ).toBeVisible();
    await expect(page.getByText("$450.00").first()).toBeVisible();

    // ——— EDICIÓN (cambio de precio) ———
    await page.goto("/panel/productos");
    await page
      .getByRole("row")
      .filter({ hasText: nombre })
      .getByRole("link", { name: "Editar" })
      .click();
    await page.waitForURL("**/editar");
    await expect(
      page.getByRole("heading", { level: 1, name: "Editar producto" }),
    ).toBeVisible();

    await page.getByLabel("Precio base").fill("525");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });

    // Panel y BD reflejan el precio nuevo.
    const filaEditada = page.getByRole("row").filter({ hasText: nombre });
    await expect(filaEditada.getByText("$525.00")).toBeVisible({
      timeout: 10_000,
    });
    const { data: prodEditado } = await admin()
      .from("productos")
      .select("precio_base")
      .eq("slug", slug)
      .single();
    expect(Number(prodEditado!.precio_base)).toBe(525);

    // ——— DESACTIVACIÓN (la UI no borra: estado → Inactivo) ———
    await filaEditada.getByRole("link", { name: "Editar" }).click();
    await page.waitForURL("**/editar");
    await page.getByLabel("Estado").selectOption("inactivo");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });

    // El panel lo conserva con la insignia "Inactivo"…
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: nombre })
        .getByText("Inactivo", { exact: true }),
    ).toBeVisible({ timeout: 10_000 });

    // …y el catálogo público YA NO lo lista (búsqueda por su nombre completo,
    // que es único por MARCA). Igual que en el alta: la primera visita puede
    // servir la caché vieja (stale-while-revalidate) → recarga hasta lo fresco.
    await page.goto(`/catalogo?q=${encodeURIComponent(nombre)}`);
    await expect(async () => {
      await page.reload();
      await expect(
        page.getByRole("link", { name: `Ver producto: ${nombre}` }),
      ).toHaveCount(0, { timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    // Acotado a `main`: tras el `reload` React aún deja la copia OCULTA del
    // streaming (`#S:0`, fuera de `main`) y un selector global resuelve a dos.
    await expect(
      page.locator("main").getByText(/No encontramos productos para/),
    ).toBeVisible();

    // BD: quedó inactivo (no borrado).
    const { data: prodFinal } = await admin()
      .from("productos")
      .select("estado")
      .eq("slug", slug)
      .single();
    expect(prodFinal!.estado).toBe("inactivo");
  });

  test("no permite crear un producto con un slug ya existente (error claro y sin residuo)", async ({
    page,
  }) => {
    test.setTimeout(90_000);

    // Siembra un producto propio (borrador: jamás toca el catálogo público) y
    // lee su slug real para provocar el choque de UNIQUE.
    const v = await crearVariante({ precio: 100, estado: "borrador" });
    const { data: existente } = await admin()
      .from("productos")
      .select("slug")
      .eq("id", v.productoId)
      .single();
    const slugOcupado = existente!.slug as string;

    await page.goto("/panel/productos/nuevo");
    await page.getByLabel("Nombre del producto").fill(`${MARCA} Duplicado`);
    await page.getByLabel("Slug (URL)").fill(slugOcupado);
    await page.getByLabel("Precio base").fill("100");
    await page.getByRole("button", { name: "Crear producto" }).click();

    // El servidor rechaza el duplicado, se muestra el error y seguimos en /nuevo.
    await expect(
      page.getByText(/Ya existe un producto con el slug/),
    ).toBeVisible({ timeout: 15_000 });
    expect(new URL(page.url()).pathname).toBe("/panel/productos/nuevo");

    // BD: sigue habiendo UN solo producto con ese slug y no quedó el intento.
    const { count: conSlug } = await admin()
      .from("productos")
      .select("id", { count: "exact", head: true })
      .eq("slug", slugOcupado);
    expect(conSlug).toBe(1);
    const { count: duplicados } = await admin()
      .from("productos")
      .select("id", { count: "exact", head: true })
      .eq("nombre", `${MARCA} Duplicado`);
    expect(duplicados).toBe(0);
  });
});
