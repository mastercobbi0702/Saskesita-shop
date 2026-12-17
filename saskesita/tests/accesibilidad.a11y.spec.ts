import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";

/**
 * Accesibilidad automatizada (QA-06) sobre las rutas PÚBLICAS, con axe-core.
 *
 * Por cada ruta navegamos, analizamos el DOM con axe contra las reglas
 * WCAG 2.0 A/AA y WCAG 2.2 AA, y aplicamos el "gate":
 *
 *   GATE (lo que hace fallar el test): NINGUNA violación de impacto "critical".
 *   Esto bloquea regresiones graves de accesibilidad sin volver la suite
 *   inestable por hallazgos menores.
 *
 *   INFORME (no falla): las violaciones "serious"/"moderate" se imprimen con
 *   console.warn como resumen por ruta, para irlas resolviendo de forma
 *   iterativa. Cuando bajen a cero podremos endurecer el gate.
 *
 * Corre dentro del proyecto "a11y" (ver `playwright.config.ts`), sin sesión y
 * contra el build de producción que levanta el `webServer`.
 */

// Rutas públicas (sin sesión) que cubrimos.
const RUTAS_PUBLICAS = [
  "/",
  "/catalogo",
  // Sección 6 §2.4: búsqueda con resultados, búsqueda sin resultados y Preventas.
  "/catalogo?q=pokemon",
  "/catalogo?q=zzzzqx",
  "/catalogo?preventa=1",
  // C-040: la ficha de producto (página de dinero dinámica) también entra al
  // gate de axe. Usa el slug del seed.
  "/producto/figura-nendoroid-sakura",
  "/carrito",
  "/checkout",
  // B2 T14: favoritos (vacía). Con avisos y datos, el gate de axe corre en
  // favoritos-frescos y checkout-precios `.dinero.spec.ts`.
  "/favoritos",
  "/contacto",
  "/login",
  // B1 T7: el aviso de enlace vencido también pasa el gate.
  "/login?error=auth",
  "/registro",
  // Contenido informativo/legal: también debe pasar el gate de axe.
  "/ayuda",
  "/legal/terminos",
  "/legal/aviso-privacidad",
  "/legal/devoluciones",
  // Fase 3g: recuperar el enlace de «Mi pedido» (pública, sin datos).
  "/pedido/recuperar",
] as const;

// Conjunto de reglas: WCAG 2.0 nivel A, nivel AA y las nuevas de WCAG 2.2 AA.
const TAGS_WCAG = ["wcag2a", "wcag2aa", "wcag22aa"];

test.describe("Accesibilidad pública (axe / WCAG)", () => {
  // La aparición al desplazar (`sk-aparece`, Sección 3 pieza 12) deja las secciones
  // bajo el pliegue a media opacidad y encogidas hasta que entran en pantalla; axe
  // no puede evaluar contraste ni tamaño de objetivo en ese estado intermedio.
  // Se analiza la pose de reposo, la misma que ve quien pide reducir el movimiento.
  test.use({ reducedMotion: "reduce" });

  for (const ruta of RUTAS_PUBLICAS) {
    test(`sin violaciones críticas de a11y en ${ruta}`, async ({ page }) => {
      await page.goto(ruta);

      const r = await new AxeBuilder({ page }).withTags(TAGS_WCAG).analyze();

      // Informe (no falla): resumimos serious/moderate por ruta para iterar.
      const informe = r.violations.filter(
        (v) => v.impact === "serious" || v.impact === "moderate",
      );
      if (informe.length > 0) {
        const resumen = informe.map(
          (v) =>
            `${v.impact}:${v.id} (${v.nodes.length}) → ${v.nodes
              .map((n) => n.target.join(" "))
              .join(" | ")}`,
        );
        console.warn(
          `[a11y] ${ruta} → serious/moderate:\n  ${resumen.join("\n  ")}`,
        );
      } else {
        console.warn(`[a11y] ${ruta} → sin violaciones serious/moderate`);
      }

      // Gate (falla): no debe haber violaciones de impacto "critical" NI
      // "serious". Tras la ronda 3 las rutas públicas quedaron sin violaciones
      // serious, así que subimos el listón para blindar regresiones (las
      // "moderate" siguen como informe).
      const graves = r.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      expect(graves, JSON.stringify(graves.map((v) => v.id))).toEqual([]);
    });
  }
});

test.describe("Accesibilidad del catálogo en el celular (Sección 6 §2.4)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("sin violaciones serious ni critical con «Filtros» abierto", async ({ page }) => {
    await page.goto("/catalogo");
    await page.locator("summary", { hasText: "Filtros" }).click();
    const r = await new AxeBuilder({ page }).withTags(TAGS_WCAG).analyze();
    const graves = r.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(graves, JSON.stringify(graves.map((v) => v.id))).toEqual([]);
  });
});
