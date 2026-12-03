/**
 * Helpers e2e del editor de producto (fase 6): subir una foto de prueba y borrar
 * del bucket las que dejó la corrida. No importan Vitest.
 */
import { expect, type Page } from "@playwright/test";
import { admin } from "./clientes";
import { PNG_1X1 } from "./panel-cobro";

/** Sube una foto de 1×1 por el editor y espera a que aparezca su miniatura. */
export async function subirFotoDePrueba(page: Page): Promise<void> {
  const miniaturas = page.getByRole("img", { name: "Imagen del producto" });
  const antes = await miniaturas.count();
  await page
    .locator('input[type="file"][accept="image/*"]')
    .setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: PNG_1X1 });
  await expect(miniaturas).toHaveCount(antes + 1, { timeout: 15_000 });
}

/**
 * Borra del bucket `productos` las fotos de los productos cuyo slug empieza con
 * `marca`. Se llama antes de `limpiarTodo()`, que borra las filas.
 * shortcut: no alcanza las fotos de un intento que no llegó a crear el producto; quedan en el Storage local.
 */
export async function borrarFotosDeMarca(marca: string): Promise<void> {
  const sb = admin();
  const { data } = await sb.from("productos").select("imagenes").like("slug", `${marca}-%`);
  const rutas = (data ?? []).flatMap((p) =>
    (p.imagenes as string[])
      .map((url) => url.split("/object/public/productos/")[1])
      .filter((r): r is string => Boolean(r)),
  );
  if (rutas.length > 0) await sb.storage.from("productos").remove(rutas);
}
