/**
 * Sección 3 §6 y §7 · tarjeta viva: la segunda foto solo se pide al pasar el
 * cursor (nunca en el celular), etiquetas con punto y la banda «AGOTADO».
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

async function nombreDe(id: string): Promise<string> {
  const { data } = await admin().from("productos").select("nombre").eq("id", id).single();
  return (data as { nombre: string }).nombre;
}

async function conFotos(id: string, fotos: string[]): Promise<void> {
  const { error } = await admin().from("productos").update({ imagenes: fotos }).eq("id", id);
  if (error) throw new Error(error.message);
}

test.describe("E2E · tarjeta viva", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("escritorio: la segunda foto se pide solo al pasar el cursor", async ({ page }) => {
    const v = await crearVariante({ precio: 410, stock: 9 });
    await conFotos(v.productoId, ["/stickers/saskesita-03.png", "/stickers/saskesita-04.png"]);
    const nombre = await nombreDe(v.productoId);
    const pedidas: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("saskesita-04.png")) pedidas.push(r.url());
    });
    await page.goto(`/catalogo?q=${encodeURIComponent(nombre)}`);
    expect(pedidas).toEqual([]);
    const tarjeta = page.getByRole("link", { name: `Ver producto: ${nombre}` });
    await tarjeta.locator("[data-segunda-foto]").hover();
    await expect.poll(() => pedidas.length).toBeGreaterThan(0);
    await expect(tarjeta.locator("img.sk-foto-b")).toHaveCSS("opacity", "1");
  });

  test.describe("celular", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("a 390 px la segunda foto nunca se pide", async ({ page }) => {
      const v = await crearVariante({ precio: 410, stock: 9 });
      await conFotos(v.productoId, ["/stickers/saskesita-05.png", "/stickers/saskesita-06.png"]);
      const nombre = await nombreDe(v.productoId);
      const pedidas: string[] = [];
      page.on("request", (r) => {
        if (r.url().includes("saskesita-06.png")) pedidas.push(r.url());
      });
      await page.goto(`/catalogo?q=${encodeURIComponent(nombre)}`);
      await page.mouse.wheel(0, 800);
      await page.waitForTimeout(1500);
      expect(pedidas).toEqual([]);
    });
  });

  // La etiqueta larga («Preventa · llega marzo de 2027») no puede tapar el ♡ en
  // la rejilla de 2 columnas (tarjeta de ~154 px a 390, ~139 a 360).
  for (const ancho of [390, 360]) {
    test.describe(`etiqueta y corazón a ${ancho} px`, () => {
      test.use({ viewport: { width: ancho, height: 844 }, hasTouch: true, isMobile: true });

      test("la etiqueta no se superpone al corazón y el clic marca el favorito", async ({ page }) => {
        const pre = await crearVariante({ precio: 900, esPreventa: true, fechaEstimada: "2027-03-15" });
        const nombre = await nombreDe(pre.productoId);
        await page.goto(`/catalogo?q=${encodeURIComponent(nombre)}`);
        const enlace = page.getByRole("link", { name: `Ver preventa: ${nombre}` });
        const tarjeta = page.locator("div.group", { has: enlace });
        const etiqueta = await tarjeta.getByText("Preventa · llega marzo de 2027").boundingBox();
        const corazon = tarjeta.getByRole("button", { name: "Agregar a favoritos" });
        const caja = await corazon.boundingBox();
        const marco = await tarjeta.boundingBox();
        expect(etiqueta && caja && marco).toBeTruthy();
        // Sin traslape horizontal (la etiqueta queda a la izquierda del ♡) y sin salirse de la tarjeta.
        expect(etiqueta!.x + etiqueta!.width).toBeLessThanOrEqual(caja!.x);
        expect(etiqueta!.x + etiqueta!.width).toBeLessThanOrEqual(marco!.x + marco!.width);
        const url = page.url();
        await corazon.click();
        await expect(page.getByRole("button", { name: "Quitar de favoritos" })).toHaveAttribute("aria-pressed", "true");
        expect(page.url()).toBe(url);
      });
    });
  }

  test("preventa con mes y año y punto que palpita; últimas N piezas", async ({ page }) => {
    const pre = await crearVariante({ precio: 900, esPreventa: true, fechaEstimada: "2027-03-15" });
    const pocas = await crearVariante({ precio: 300, stock: 2 });
    await page.goto(`/catalogo?q=${encodeURIComponent(MARCA)}`);
    const tPre = page.getByRole("link", { name: `Ver preventa: ${await nombreDe(pre.productoId)}` });
    await expect(tPre).toContainText("Preventa · llega marzo de 2027");
    await expect(tPre.locator(".sk-punto--vivo")).toHaveCount(1);
    await expect(page.getByRole("link", { name: `Ver producto: ${await nombreDe(pocas.productoId)}` })).toContainText(
      "¡Últimas 2 piezas!",
    );
  });

  // Tienda apagada (la de esta suite): sin aviso de privacidad no hay «Avísame» (S21).
  // La CTA «Avísame cuando vuelva» con la tienda encendida está en avisame.encendido.
  test("favorito agotado: foto en gris, banda decorativa y «Agotado» sin «Avísame»", async ({ page }) => {
    // Un producto real: /favoritos se pone al día con la BD y quita los ids que no existen (B2 T12).
    const v = await crearVariante({ precio: 300, stock: 0, nombre: `${MARCA} Pieza QA agotada` });
    await conFotos(v.productoId, ["/stickers/saskesita-02.png"]);
    await page.addInitScript((f) => window.localStorage.setItem("saskesita_favoritos_v1", JSON.stringify(f)), [
      {
        id: v.productoId,
        categoria: "Figura",
        nombre: "Pieza QA agotada",
        precio: "300.00",
        agotado: true,
        href: "/catalogo",
        imagen: "/stickers/saskesita-02.png",
      },
    ]);
    await page.goto("/favoritos");
    const tarjeta = page.getByRole("link", { name: /Ver producto: .*Pieza QA agotada/ });
    await expect(tarjeta).toContainText("Agotado · sin piezas");
    // Con toda la suite encendida (B7 T2), la CTA de la banda es «Avísame cuando vuelva»
    // (lo mismo que afirma avisame.encendido.spec.ts).
    if (TIENDA_ENCENDIDA) {
      await expect(tarjeta.locator(".border-dorado")).toHaveText("Avísame cuando vuelva");
    } else {
      await expect(tarjeta.locator(".border-dorado")).toHaveText("Agotado");
      await expect(tarjeta).not.toContainText("Avísame");
    }
    await expect(tarjeta.locator(".sk-banda")).toHaveAttribute("aria-hidden", "true");
    await expect(tarjeta.locator(".sk-agotado")).toHaveCount(1);
    const axe = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
    expect(axe.violations.filter((x) => x.impact === "serious" || x.impact === "critical")).toEqual([]);
  });
});
