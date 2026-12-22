/**
 * Fase 4 · «Avísame» con la tienda APAGADA (S21): la ficha agotada conserva el
 * «Agotado» deshabilitado, sin formulario ni correos recogidos; la baja desde
 * el correo pide confirmar (abrir el enlace no da de baja). Con la tienda
 * encendida, ver avisame.encendido.spec.ts.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

async function slugDe(productoId: string): Promise<string> {
  const { data } = await admin().from("productos").select("slug").eq("id", productoId).single();
  return data!.slug as string;
}

test.describe("E2E · «Avísame» con la tienda apagada", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("sin piezas: «Agotado» deshabilitado y ningún formulario que recoja correos", async ({ page }) => {
    test.skip(
      TIENDA_ENCENDIDA,
      "Solo con la tienda apagada. Encendida, la ficha agotada ofrece el formulario «Avísame cuando vuelva»: avisame.encendido.spec.ts, en la misma pasada.",
    );
    const v = await crearVariante({ precio: 350, stock: 0 });
    await page.goto(`/producto/${await slugDe(v.productoId)}`);
    await expect(page.getByRole("button", { name: "Agotado" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Agregar al carrito" })).toHaveCount(0);
    await expect(page.getByRole("form", { name: "Avísame cuando vuelva" })).toHaveCount(0);
    await expect(page.getByLabel("Avísame cuando vuelva")).toHaveCount(0);
    // «Triste» (Sección 3 §5: agotado): decorativa; el mensaje va en texto («Agotado»).
    const triste = page.locator('img[src="/adornos/mascota/saskesita-02.v1.avif"]');
    await expect(triste).toBeVisible();
    await expect(triste).toHaveAttribute("alt", "");
    await expect(triste).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator('img[src^="/adornos/mascota/"]')).toHaveCount(1);
  });

  test("darse de baja pide confirmar y borra la suscripción", async ({ page }) => {
    const v = await crearVariante({ precio: 350, stock: 0 });
    const correo = `${MARCA}-e2e-baja@saskesita.test`;
    const alta = await admin().rpc("suscribir_avisame", {
      p_tipo: "reposicion",
      p_objetivo: v.varianteId,
      p_email: correo,
    });
    expect(alta.data).toBe("ok");
    const [fila] = await consultaPg<{ baja_token: string }>(
      "select baja_token from public.avisame where email = $1",
      [correo],
    );
    await page.goto(`/avisame/baja/${fila.baja_token}`);
    expect(await consultaPg("select 1 from public.avisame where email = $1", [correo])).toHaveLength(1);
    await page.getByRole("button", { name: "Darme de baja" }).click();
    await expect(page.getByRole("heading", { name: "Listo" })).toBeVisible();
    expect(await consultaPg("select 1 from public.avisame where email = $1", [correo])).toHaveLength(0);
  });
});
