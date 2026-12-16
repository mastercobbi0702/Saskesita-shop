/**
 * E2E DINERO · editor de producto con fabricante, serie y especificaciones
 * (Sección 6 §2.9, fase 7a). MUTA la base local (todo con MARCA).
 *
 * Reglas bajo prueba:
 *  - al elegir un fabricante, `marca` pasa a ser su nombre (espejo);
 *  - sin fabricante, la marca heredada se muestra y NO se toca al guardar;
 *  - la validación de especificaciones corta antes de llamar al servidor.
 */
import "./helpers/setup-ws";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

const SESION_ADMIN = "tests/.auth/admin.json";
const HAY_SESION_ADMIN = existsSync(resolve(process.cwd(), SESION_ADMIN));

test.use({
  storageState: HAY_SESION_ADMIN ? SESION_ADMIN : { cookies: [], origins: [] },
});

const FABRICANTE = `${MARCA} Kotobukiya`;
const SERIE = `${MARCA} Sailor Moon`;

async function insertar(tabla: "fabricantes" | "franquicias", fila: object) {
  const { data, error } = await admin().from(tabla).insert(fila).select("id").single();
  if (error || !data) throw new Error(`siembra ${tabla}: ${error?.message}`);
  return (data as { id: string }).id;
}

test.describe("Editor de producto · fabricante, serie y especificaciones", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión admin (tests/.auth/admin.json): se omite.");

  let fabricanteId = "";
  let serieId = "";

  test.beforeAll(async () => {
    fabricanteId = await insertar("fabricantes", {
      nombre: FABRICANTE,
      slug: `${MARCA}-kotobukiya`,
    });
    serieId = await insertar("franquicias", { nombre: SERIE, slug: `${MARCA}-sailor-moon` });
  });

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("elegir fabricante, serie y especificaciones guarda todo y espeja la marca", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const { productoId } = await crearVariante({ precio: 900, stock: 2 });

    await page.goto(`/panel/productos/${productoId}/editar`);
    await page.getByLabel("Fabricante", { exact: true }).selectOption({ label: FABRICANTE });
    await page.getByLabel("Serie", { exact: true }).selectOption({ label: SERIE });
    await page.getByLabel("Escala", { exact: true }).fill("1/7");
    await page.getByLabel("Altura (cm)").fill("25.5");
    await page.getByLabel("Material", { exact: true }).fill("PVC");
    await page.getByLabel("País de origen").fill("Japón");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.waitForURL("**/panel/productos");

    const { data } = await admin()
      .from("productos")
      .select("fabricante_id, franquicia_id, marca, escala, altura_cm, material, pais_origen")
      .eq("id", productoId)
      .single();
    expect(data).toEqual({
      fabricante_id: fabricanteId,
      franquicia_id: serieId,
      marca: FABRICANTE,
      escala: "1/7",
      altura_cm: 25.5,
      material: "PVC",
      pais_origen: "Japón",
    });
  });

  test("sin fabricante muestra la marca heredada y no la toca al guardar", async ({ page }) => {
    test.setTimeout(90_000);
    const heredada = `${MARCA} Heredada`;
    const { productoId } = await crearVariante({ precio: 300, stock: 1 });
    await admin().from("productos").update({ marca: heredada }).eq("id", productoId);

    await page.goto(`/panel/productos/${productoId}/editar`);
    await expect(page.getByText(`Marca heredada: ${heredada}`)).toBeVisible();
    await page.getByLabel("Escala", { exact: true }).fill("1/8");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.waitForURL("**/panel/productos");

    const { data } = await admin()
      .from("productos")
      .select("fabricante_id, marca, escala")
      .eq("id", productoId)
      .single();
    expect(data).toEqual({ fabricante_id: null, marca: heredada, escala: "1/8" });
  });

  test("una altura de 0 muestra el error y no guarda", async ({ page }) => {
    const { productoId } = await crearVariante({ precio: 300, stock: 1 });
    await page.goto(`/panel/productos/${productoId}/editar`);
    await page.getByLabel("Altura (cm)").fill("0");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(
      page.getByText("La altura debe ser mayor que 0 y menor que 1000 cm."),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/panel/productos/${productoId}/editar`);
  });
});
