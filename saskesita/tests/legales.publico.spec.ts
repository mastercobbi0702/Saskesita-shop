import { test, expect } from "./fixtures";
import { TIENDA_ENCENDIDA } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";

/**
 * Páginas legales (`/legal/*`) y de contacto (`/contacto`), sin sesión.
 *
 * Verifica que cada página responde 200 con su `<h1>` y su contenido clave
 * (en el aviso de privacidad, los correos de privacidad y de derechos ARCO),
 * y que los enlaces del footer llevan a ellas de verdad. No crea datos.
 *
 * Con toda la suite encendida (`TIENDA_ENCENDIDA=1`, B7 T2) los Términos son la versión
 * publicada y Devoluciones es la política fase 3 (legales-fase3.encendido.spec.ts la revisa
 * entera); aquí se afirma lo equivalente.
 */

/** El h1 de /legal/devoluciones: la política fase 3 con la tienda encendida. */
const H1_DEVOLUCIONES = TIENDA_ENCENDIDA ? "Cancelaciones, devoluciones y reembolsos" : "Devoluciones y Garantía";

// Correos oficiales del Aviso de Privacidad (texto legal del cliente).
const EMAIL_PRIVACIDAD = "administrador@saskesitashop.com.mx";
const EMAIL_ARCO = "saskesiita@gmail.com";

test.describe("Páginas legales y contacto", () => {
  test("/legal/terminos responde 200 con su h1 y el apartado de preventas", async ({
    page,
  }) => {
    const respuesta = await page.goto("/legal/terminos");
    expect(respuesta?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: "Términos y Condiciones" }),
    ).toBeVisible();

    if (TIENDA_ENCENDIDA) {
      // La versión vigente de terminos_versiones (la misma que acepta el checkout).
      const [vigente] = await consultaPg<{ texto: string }>(
        `select texto from public.terminos_versiones
          order by publicado_en desc, string_to_array(version, '.')::int[] desc limit 1`,
      );
      const inicio = vigente.texto.split("\n")[0].trim().slice(0, 40);
      await expect(page.getByRole("main").getByText(inicio).first()).toBeVisible();
      return;
    }
    // Apartados clave del texto oficial.
    await expect(
      page.getByRole("heading", { name: "A) Preventas" }),
    ).toBeVisible();
    await expect(
      page.getByText("no hay derecho de reembolso").first(),
    ).toBeVisible();
  });

  test("/legal/aviso-privacidad responde 200 con su h1 y los correos de privacidad y ARCO", async ({
    page,
  }) => {
    const respuesta = await page.goto("/legal/aviso-privacidad");
    expect(respuesta?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: "Aviso de Privacidad" }),
    ).toBeVisible();
    if (TIENDA_ENCENDIDA) {
      // Encendida, la tienda publica el Aviso de privacidad nuevo (`legal_aviso_privacidad`; la
      // compuerta aviso_privacidad del activar lo exige).
      const [aviso] = await consultaPg<{ contenido: string }>(
        "select valor ->> 'contenido' as contenido from public.configuracion where clave = 'legal_aviso_privacidad'",
      );
      const inicio = aviso.contenido.split("\n")[0].trim().slice(0, 40);
      await expect(page.getByRole("main").getByText(inicio).first()).toBeVisible();
      return;
    }

    // Sección de derechos ARCO con su correo y plazo de respuesta.
    await expect(
      page.getByRole("heading", { name: "Derechos ARCO" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: EMAIL_ARCO }).first(),
    ).toBeVisible();
    await expect(page.getByText("20 días hábiles")).toBeVisible();

    // Correo de privacidad (negativa a finalidades secundarias y contacto);
    // aparece varias veces, basta con que el primero sea visible y sea mailto.
    const correoPrivacidad = page
      .getByRole("link", { name: EMAIL_PRIVACIDAD })
      .first();
    await expect(correoPrivacidad).toBeVisible();
    await expect(correoPrivacidad).toHaveAttribute(
      "href",
      `mailto:${EMAIL_PRIVACIDAD}`,
    );
  });

  test("/legal/devoluciones responde 200 con su h1 y las condiciones de garantía", async ({
    page,
  }) => {
    const respuesta = await page.goto("/legal/devoluciones");
    expect(respuesta?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: H1_DEVOLUCIONES }),
    ).toBeVisible();
    if (TIENDA_ENCENDIDA) {
      await expect(
        page.getByRole("heading", { name: "Resumen: qué pasa con tu dinero" }),
      ).toBeVisible();
      return;
    }

    await expect(
      page.getByRole("heading", { name: "1. Garantía de los artículos" }),
    ).toBeVisible();
    await expect(
      page.getByText("no cuentan con garantía").first(),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "3. Daños de paquetería" }),
    ).toBeVisible();

    // Enlaza a los Términos y Condiciones de los que forma parte.
    await expect(
      page.getByRole("main").getByRole("link", {
        name: "Términos y Condiciones",
      }),
    ).toHaveAttribute("href", "/legal/terminos");
  });

  test("/contacto responde 200 con su h1, la ubicación y el enlace a /ayuda", async ({
    page,
  }) => {
    const respuesta = await page.goto("/contacto");
    expect(respuesta?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: "Contacto" }),
    ).toBeVisible();

    // La tarjeta de ubicación se muestra siempre (no depende de la config).
    await expect(page.getByRole("heading", { name: "Ubicación" })).toBeVisible();
    await expect(
      page.getByText("desde Acapulco para todo México").first(),
    ).toBeVisible();

    // Remite a /ayuda para dudas de envíos, pagos y preventas.
    await expect(
      page.getByRole("main").getByRole("link", { name: "Ayuda" }),
    ).toHaveAttribute("href", "/ayuda");
  });
});

test.describe("Enlaces del footer hacia legales y contacto", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test('"Aviso de Privacidad" navega a /legal/aviso-privacidad', async ({
    page,
  }) => {
    await page
      .getByRole("contentinfo")
      // `exact`: con la tienda encendida el formulario del boletín también enlaza al aviso.
      .getByRole("link", { name: "Aviso de Privacidad", exact: true })
      .click();

    await expect(page).toHaveURL(/\/legal\/aviso-privacidad$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Aviso de Privacidad" }),
    ).toBeVisible();
  });

  test('"Términos y condiciones" navega a /legal/terminos', async ({
    page,
  }) => {
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Términos y condiciones" })
      .click();

    await expect(page).toHaveURL(/\/legal\/terminos$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Términos y Condiciones" }),
    ).toBeVisible();
  });

  test('"Devoluciones" navega a /legal/devoluciones', async ({ page }) => {
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Devoluciones" })
      .click();

    await expect(page).toHaveURL(/\/legal\/devoluciones$/);
    await expect(
      page.getByRole("heading", { level: 1, name: H1_DEVOLUCIONES }),
    ).toBeVisible();
  });

  test('"Contacto" navega a /contacto', async ({ page }) => {
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Contacto" })
      .click();

    await expect(page).toHaveURL(/\/contacto$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Contacto" }),
    ).toBeVisible();
  });
});
