/**
 * E2E · acceso a «Mi cuenta» (B1) contra la Supabase LOCAL.
 *
 * T2 (H-B1-N1; F8/6, F6/1): con las políticas del personal (0045 §1) la RLS ya
 * no basta para «Mi cuenta». La administradora que abre /cuenta debe ver solo
 * lo suyo: ni los pedidos ni el saldo a favor de las clientas.
 *
 * F5/7 (caracterización, T&C 11.4): el pedido hecho como invitada NO aparece
 * en /cuenta al crear después la cuenta con el mismo correo; ese pedido se
 * maneja por su enlace.
 *
 * T8 (F1/3, F1/4, PANT-AUTH/1): el registro por la pantalla llega a /cuenta
 * con la ficha de clienta; con un correo ya registrado sale el mensaje con la
 * pista de Google y el nombre y el correo no se borran.
 *
 * T9 (F1/6, F3/3, F4/2-3, F4/7, F1/7, F3/5): el enlace del correo lleva
 * `token_hash` y se canjea en el callback aunque se abra en «otro aparato»
 * (contexto nuevo, sin cookies). La clienta llega a /cuenta, la
 * administradora a /panel y la recuperación a /restablecer; el mismo enlace
 * no sirve dos veces. El correo real se lee de Mailpit. La cuenta de Google
 * muestra «Conectado con Google». El botón de Google con el regreso por un
 * code PKCE válido se prueba en auth-callback-pkce.dinero.spec.ts (H7).
 *
 * T10 (F4/6, F9/3, PANT-AUTH/6): el camino feliz de la recuperación. Con
 * sesión abierta en dos aparatos, la clienta cambia la contraseña desde el
 * enlace en uno, llega a /login?reset=ok y el otro aparato pierde la sesión
 * (cierre global). La contraseña vieja ya no entra; la nueva, sí.
 *
 * T11 (F9/1, PANT-CUENTA/1): «Cerrar sesión» del menú lateral de Mi cuenta
 * cierra solo la sesión de ese aparato. Con sesión en dos aparatos, el que
 * sale llega a /login y /cuenta le pide entrar; el otro sigue en /cuenta.
 *
 * T12 (F8/2, F8/3): en Mis datos, «Guardar cambios» guarda el nombre y el
 * teléfono (siguen tras recargar); el nombre vacío no se guarda y «Cancelar»
 * regresa los valores.
 *
 * Cada prueba crea sus propias cuentas (MARCA), entra por la pantalla con su
 * propia IP (`nuevoContexto`) y `limpiarTodo` borra todo al final.
 */
import "./helpers/setup-ws";
import { readFileSync } from "node:fs";
import { test, expect } from "./fixtures";
import { admin, crearAdmin, crearUsuario } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { crearPedidoPrueba } from "./helpers/pedido-confiable";
import { pedir } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

/** `hashed_token` de un enlace generado por service role (no manda correo). */
async function hashDeEnlace(type: "magiclink" | "recovery", email: string): Promise<string> {
  const { data, error } = await admin().auth.admin.generateLink({ type, email });
  expect(error).toBeNull();
  const h = data.properties?.hashed_token ?? "";
  expect(h).not.toBe("");
  return h;
}

/**
 * API de Mailpit de la pila local. El puerto sale de `[local_smtp]` (o
 * `[inbucket]`) de `supabase/config.toml`, como la BD en `helpers/limpieza.ts`:
 * aquí es 54334, no el 54324 por defecto.
 */
function urlMailpit(): string {
  const toml = readFileSync("supabase/config.toml", "utf8");
  const seccion = toml.split(/^\[(?:local_smtp|inbucket)\]\s*$/m)[1]?.split(/^\[/m)[0] ?? "";
  const puerto = seccion.match(/^\s*port\s*=\s*(\d+)/m)?.[1] ?? "54324";
  return `http://127.0.0.1:${puerto}`;
}

/**
 * Asunto y primer enlace al callback del último correo que recibió `correo`
 * en Mailpit.
 */
async function enlaceDelCorreo(correo: string): Promise<{ asunto: string; enlace: string }> {
  const base = urlMailpit();
  let id = "";
  await expect
    .poll(
      async () => {
        const r = await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${correo}"`)}`);
        const { messages } = (await r.json()) as { messages: { ID: string }[] };
        id = messages[0]?.ID ?? "";
        return id;
      },
      {
        timeout: 15_000,
        // La pila local deja salir 2 correos de Auth por hora (email_sent = 2
        // en config.toml); pasado eso GoTrue no manda nada y la acción
        // responde igual de genérico.
        message: "No llegó el correo a Mailpit (¿se agotó email_sent = 2 por hora de la pila?)",
      },
    )
    .not.toBe("");
  const r = await fetch(`${base}/api/v1/message/${id}`);
  const { HTML, Subject } = (await r.json()) as { HTML: string; Subject: string };
  const href = HTML.match(/href="([^"]*\/auth\/callback[^"]*)"/)?.[1] ?? "";
  return { asunto: Subject, enlace: href.replaceAll("&amp;", "&") };
}

test.describe("E2E · Acceso a Mi cuenta", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("La administradora en Mi cuenta solo ve lo suyo", async ({ browser }) => {
    // Otra clienta con un pedido y saldo a favor disponible.
    const amiga = await crearUsuario();
    const ajeno = await crearPedidoPrueba({ cliente: amiga });
    const saldo = await admin()
      .from("saldos_a_favor")
      .insert({ cliente_id: amiga.clienteId, monto: 120, origen: "otro" });
    expect(saldo.error).toBeNull();

    // Una administradora nueva, con nombre en su ficha de clienta.
    const jefa = await crearAdmin();
    const ficha = await admin()
      .from("clientes")
      .update({ nombre: "Jefa de Prueba" })
      .eq("id", jefa.clienteId!);
    expect(ficha.error).toBeNull();

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await entrarPorPantalla(page, jefa.email, jefa.password);

      await page.goto("/cuenta");
      await expect(page.getByText("Hola, Jefa de Prueba")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Aún no tienes pedidos" })).toBeVisible();
      await expect(page.getByText(ajeno.numero)).toHaveCount(0);

      await page.goto("/cuenta/preventas");
      const tarjeta = page.getByText("Saldo a favor disponible").locator("..");
      await expect(tarjeta).toContainText("$0.00");
    } finally {
      await contexto.close();
    }
  });

  test("El pedido de invitada no aparece al crear la cuenta con su correo (F5/7, T&C 11.4)", async ({ browser }) => {
    const email = `${MARCA}-invitada-f57@saskesita.test`;
    const password = "Prueba1234!";
    const v = await crearVariante({ precio: 250, stock: 3 });
    const deInvitada = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email });

    const { error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
    expect(error).toBeNull();

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await entrarPorPantalla(page, email, password);
      await page.goto("/cuenta");
      await expect(page.getByRole("heading", { name: "Aún no tienes pedidos" })).toBeVisible();
      await expect(page.getByText(deInvitada.numero)).toHaveCount(0);
    } finally {
      await contexto.close();
    }
  });

  test("Contraseña equivocada: mensaje claro y el correo no se borra (F2/4, T7)", async ({ browser }) => {
    const clienta = await crearUsuario();
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await page.goto("/login");
      const correo = page.getByRole("textbox", { name: "Correo" });
      await correo.fill(clienta.email);
      await page.getByRole("textbox", { name: "Contraseña" }).fill("NoEsLaBuena9!");
      await page.getByRole("button", { name: "Iniciar sesión" }).click();

      await expect(
        page.getByRole("main").getByRole("alert").filter({ hasText: /\S/ }),
      ).toHaveText("Correo o contraseña incorrectos.");
      await expect(correo).toHaveValue(clienta.email);
      await expect(page).toHaveURL(/\/login$/);
    } finally {
      await contexto.close();
    }
  });

  test("Enlace vencido o ya usado: /login lo explica y lleva a /recuperar (F1/7, F3/4, T7)", async ({ browser }) => {
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      // Un enlace de recuperación que ya no sirve: el callback manda a /login?error=auth.
      await page.goto("/auth/callback?token_hash=vencido-o-usado&type=recovery");
      await expect(page).toHaveURL(/\/login\?error=auth$/);

      const aviso = page.getByRole("main").getByRole("alert").filter({ hasText: /\S/ });
      await expect(aviso).toHaveText(
        "El enlace que abriste ya no sirve: venció o ya se usó. Pide uno nuevo en «¿Olvidaste tu contraseña?» o inicia sesión.",
      );
      await expect(aviso.getByRole("link", { name: "¿Olvidaste tu contraseña?" })).toHaveAttribute(
        "href",
        "/recuperar",
      );
    } finally {
      await contexto.close();
    }
  });

  test("Registro por la pantalla: llega a /cuenta con su ficha de clienta (F1/3, PANT-AUTH/1, T8)", async ({ browser }) => {
    const correo = `${MARCA}-reg-${Date.now().toString(36)}@saskesita.test`;
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await page.goto("/registro");
      await page.getByRole("textbox", { name: "Nombre" }).fill("Ana Prueba");
      await page.getByRole("textbox", { name: "Correo" }).fill(correo);
      await page.getByRole("textbox", { name: "Contraseña" }).fill("Prueba1234!");
      await page.getByRole("checkbox", { name: /He leído y acepto/ }).check();
      await page.getByRole("button", { name: "Crear cuenta" }).click();

      await expect(page).toHaveURL(/\/cuenta$/);
      await expect(page.getByText("Hola, Ana")).toBeVisible();

      const { data, error } = await admin()
        .from("clientes")
        .select("nombre, proveedor_login")
        .eq("email", correo)
        .single();
      expect(error).toBeNull();
      expect(data).toEqual({ nombre: "Ana Prueba", proveedor_login: "email" });
    } finally {
      await contexto.close();
    }
  });

  test("Correo ya registrado: mensaje con la pista de Google y no se borra lo escrito (F1/4, T8)", async ({ browser }) => {
    const yaExiste = await crearUsuario();
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await page.goto("/registro");
      const nombre = page.getByRole("textbox", { name: "Nombre" });
      const correo = page.getByRole("textbox", { name: "Correo" });
      await nombre.fill("Ana Prueba");
      await correo.fill(yaExiste.email);
      await page.getByRole("textbox", { name: "Contraseña" }).fill("Prueba1234!");
      await page.getByRole("checkbox", { name: /He leído y acepto/ }).check();
      await page.getByRole("button", { name: "Crear cuenta" }).click();

      await expect(
        page.getByRole("main").getByRole("alert").filter({ hasText: /\S/ }),
      ).toHaveText(
        "Ese correo ya está registrado. Inicia sesión o recupera tu contraseña. Si te registraste con Google, usa «Continuar con Google».",
      );
      await expect(nombre).toHaveValue("Ana Prueba");
      await expect(correo).toHaveValue(yaExiste.email);
      await expect(page).toHaveURL(/\/registro$/);
    } finally {
      await contexto.close();
    }
  });

  test("Enlace con token_hash en otro aparato: la clienta llega a /cuenta con su sesión (F4/7, T9)", async ({ browser }) => {
    const clienta = await crearUsuario();
    const h = await hashDeEnlace("magiclink", clienta.email);

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await page.goto(`/auth/callback?token_hash=${h}&type=email`);
      await expect(page).toHaveURL(/\/cuenta$/);

      await page.goto("/cuenta/datos");
      await expect(page.getByRole("textbox", { name: "Correo electrónico" })).toHaveValue(clienta.email);
    } finally {
      await contexto.close();
    }
  });

  test("Enlace con token_hash de la administradora: llega a /panel (F1/6, F3/3, T9)", async ({ browser }) => {
    const jefa = await crearAdmin();
    const h = await hashDeEnlace("magiclink", jefa.email);

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await page.goto(`/auth/callback?token_hash=${h}&type=email`);
      await expect(page).toHaveURL(/\/panel$/);
    } finally {
      await contexto.close();
    }
  });

  test("Recuperación con token_hash: abre /restablecer y el mismo enlace no sirve dos veces (F4/3, F1/7, T9)", async ({ browser }) => {
    const clienta = await crearUsuario();
    const h = await hashDeEnlace("recovery", clienta.email);

    const primero = await nuevoContexto(browser);
    const otro = await nuevoContexto(browser);
    try {
      const page = await primero.newPage();
      await page.goto(`/auth/callback?token_hash=${h}&type=recovery`);
      await expect(page).toHaveURL(/\/restablecer$/);
      await expect(page.getByRole("heading", { name: "Nueva contraseña" })).toBeVisible();

      const otraVez = await otro.newPage();
      await otraVez.goto(`/auth/callback?token_hash=${h}&type=recovery`);
      await expect(otraVez).toHaveURL(/\/login\?error=auth$/);
      await expect(
        otraVez.getByRole("main").getByRole("alert").filter({ hasText: /\S/ }),
      ).toHaveText(
        "El enlace que abriste ya no sirve: venció o ya se usó. Pide uno nuevo en «¿Olvidaste tu contraseña?» o inicia sesión.",
      );
    } finally {
      await primero.close();
      await otro.close();
    }
  });

  // Usa la plantilla declarada en supabase/config.toml
  // ([auth.email.template.recovery]). Sin ella GoTrue manda la suya en inglés
  // con `/auth/v1/verify?token=…` y esta prueba falla (comprobado en 116c3a2).
  test("Correo real de recuperación: el enlace lleva token_hash y abre /restablecer en otro aparato (F4/2, T9)", async ({ browser, baseURL }) => {
    const clienta = await crearUsuario();

    const pide = await nuevoContexto(browser);
    const abre = await nuevoContexto(browser);
    try {
      const page = await pide.newPage();
      await page.goto("/recuperar");
      await page.getByRole("textbox", { name: "Correo" }).fill(clienta.email);
      await page.getByRole("button", { name: "Enviar enlace" }).click();
      await expect(page).toHaveURL(/\/recuperar\?enviado=1$/);

      const { asunto, enlace } = await enlaceDelCorreo(clienta.email);
      expect(asunto).toBe("Cambia tu contraseña de Saskesita");
      expect(enlace).toContain("/auth/callback?token_hash=");
      expect(enlace).toContain("type=recovery");

      // El correo apunta al site_url de la pila; se abre contra la tienda web de la prueba.
      const recibido = new URL(enlace);
      const page2 = await abre.newPage();
      await page2.goto(new URL(`${recibido.pathname}${recibido.search}`, baseURL).toString());
      await expect(page2).toHaveURL(/\/restablecer$/);
    } finally {
      await pide.close();
      await abre.close();
    }
  });

  test("Cambiar la contraseña con el enlace: cierra la sesión en todos los aparatos y solo entra la nueva (F4/6, F9/3, T10)", async ({ browser }) => {
    const clienta = await crearUsuario();
    const nueva = "OtraClave5678!";

    const a = await nuevoContexto(browser);
    const b = await nuevoContexto(browser);
    try {
      // 1. La clienta tiene sesión en dos aparatos (A y B).
      const pa = await a.newPage();
      await entrarPorPantalla(pa, clienta.email, clienta.password);
      const pb = await b.newPage();
      await entrarPorPantalla(pb, clienta.email, clienta.password);
      await expect(pb).toHaveURL(/\/cuenta$/);

      // 2. En A abre el enlace de recuperación y escribe la nueva dos veces.
      const h = await hashDeEnlace("recovery", clienta.email);
      await pa.goto(`/auth/callback?token_hash=${h}&type=recovery`);
      await expect(pa).toHaveURL(/\/restablecer$/);
      await pa.getByLabel("Contraseña", { exact: true }).fill(nueva);
      await pa.getByLabel("Confirmar contraseña").fill(nueva);
      await pa.getByRole("button", { name: "Guardar contraseña" }).click();
      await expect(pa).toHaveURL(/\/login\?reset=ok$/, { timeout: 15_000 });
      await expect(pa.getByText(/¡Contraseña actualizada!/)).toBeVisible();

      // 3. B recarga /cuenta y ya no tiene sesión: termina en /login.
      await pb.reload();
      await expect(pb).toHaveURL(/\/login\?redirect=%2Fcuenta$/);

      // 4. La contraseña vieja ya no entra; la nueva, sí.
      await pa.getByRole("textbox", { name: "Correo" }).fill(clienta.email);
      await pa.getByRole("textbox", { name: "Contraseña" }).fill(clienta.password);
      await pa.getByRole("button", { name: "Iniciar sesión" }).click();
      await expect(
        pa.getByRole("main").getByRole("alert").filter({ hasText: /\S/ }),
      ).toHaveText("Correo o contraseña incorrectos.");
      await entrarPorPantalla(pa, clienta.email, nueva);
      await expect(pa).toHaveURL(/\/cuenta$/);
    } finally {
      await a.close();
      await b.close();
    }
  });

  test("Cerrar sesión en un aparato no cierra el otro (F9/1, PANT-CUENTA/1, T11)", async ({ browser }) => {
    const clienta = await crearUsuario();

    const a = await nuevoContexto(browser);
    const b = await nuevoContexto(browser);
    try {
      // 1. La clienta tiene sesión en dos aparatos (A y B).
      const pa = await a.newPage();
      await entrarPorPantalla(pa, clienta.email, clienta.password);
      await expect(pa).toHaveURL(/\/cuenta$/);
      const pb = await b.newPage();
      await entrarPorPantalla(pb, clienta.email, clienta.password);
      await expect(pb).toHaveURL(/\/cuenta$/);

      // 2. En A pulsa «Cerrar sesión» del menú lateral: llega a /login y
      //    /cuenta le vuelve a pedir que entre.
      await pa
        .getByRole("complementary")
        .getByRole("button", { name: "Cerrar sesión" })
        .click();
      await expect(pa).toHaveURL(/\/login$/, { timeout: 15_000 });
      await pa.goto("/cuenta");
      await expect(pa).toHaveURL(/\/login\?redirect=%2Fcuenta$/);

      // 3. B recarga /cuenta y sigue con su sesión.
      await pb.reload();
      await expect(pb).toHaveURL(/\/cuenta$/);
      await expect(pb.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
    } finally {
      await a.close();
      await b.close();
    }
  });

  test("Cuenta de Google: Mis datos dice «Conectado con Google» (F3/5, T9)", async ({ browser }) => {
    const email = `${MARCA}-google-${Date.now().toString(36)}@saskesita.test`;
    const password = "Prueba1234!";
    const { data, error } = await admin().auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { provider: "google", providers: ["google"] },
      user_metadata: { full_name: "Gaby" },
    });
    expect(error).toBeNull();
    // GoTrue (admin.createUser) inserta la usuaria con provider «email» y pone
    // el app_metadata después, así que el trigger deja proveedor_login='email'.
    // Con Google de verdad el proveedor ya viene en el INSERT (lo caracteriza
    // tests/integracion/cuenta-ficha-google.test.ts); aquí se ajusta la ficha.
    const ficha = await admin()
      .from("clientes")
      .update({ proveedor_login: "google" })
      .eq("auth_user_id", data.user!.id)
      .select("nombre, proveedor_login")
      .single();
    expect(ficha.error).toBeNull();
    expect(ficha.data).toEqual({ nombre: "Gaby", proveedor_login: "google" });

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await entrarPorPantalla(page, email, password);
      await page.goto("/cuenta/datos");
      await expect(page.getByText("Conectado con Google")).toBeVisible();
      await expect(page.getByText("Gestionado por Google.")).toBeVisible();
    } finally {
      await contexto.close();
    }
  });

  test("Mis datos: «Guardar cambios» guarda nombre y teléfono y siguen tras recargar (F8/2, T12)", async ({ browser }) => {
    const clienta = await crearUsuario();
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await entrarPorPantalla(page, clienta.email, clienta.password);
      await page.goto("/cuenta/datos");
      const nombre = page.getByRole("textbox", { name: "Nombre" });
      const telefono = page.getByRole("textbox", { name: "Teléfono (WhatsApp)" });
      await nombre.fill("Lupita Prueba");
      await telefono.fill("7445550101");
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      await expect(page.getByText("Datos guardados.")).toBeVisible();

      await page.reload();
      await expect(nombre).toHaveValue("Lupita Prueba");
      await expect(telefono).toHaveValue("7445550101");
      const { data } = await admin()
        .from("clientes")
        .select("nombre, telefono")
        .eq("id", clienta.clienteId!)
        .single();
      expect(data).toEqual({ nombre: "Lupita Prueba", telefono: "7445550101" });
    } finally {
      await contexto.close();
    }
  });

  test("Mis datos: el nombre vacío no se guarda y «Cancelar» regresa los valores (F8/3, T12)", async ({ browser }) => {
    const clienta = await crearUsuario();
    const ficha = await admin()
      .from("clientes")
      .update({ nombre: "Ana Original", telefono: "7440000001" })
      .eq("id", clienta.clienteId!);
    expect(ficha.error).toBeNull();

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await entrarPorPantalla(page, clienta.email, clienta.password);
      await page.goto("/cuenta/datos");
      const nombre = page.getByRole("textbox", { name: "Nombre" });
      const telefono = page.getByRole("textbox", { name: "Teléfono (WhatsApp)" });
      await expect(nombre).toHaveValue("Ana Original");
      await nombre.fill("");
      await telefono.fill("7449999999");
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      const aviso = page.getByRole("alert").filter({ hasText: "El nombre no puede quedar vacío." });
      await expect(aviso).toBeVisible();

      await page.getByRole("button", { name: "Cancelar" }).click();
      await expect(nombre).toHaveValue("Ana Original");
      await expect(telefono).toHaveValue("7440000001");
      await expect(aviso).toHaveCount(0);
      const { data } = await admin()
        .from("clientes")
        .select("nombre, telefono")
        .eq("id", clienta.clienteId!)
        .single();
      expect(data).toEqual({ nombre: "Ana Original", telefono: "7440000001" });
    } finally {
      await contexto.close();
    }
  });
});
