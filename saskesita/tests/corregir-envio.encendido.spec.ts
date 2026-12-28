/**
 * Parte 2 (0052) · E2E · El correo «Actualizamos los datos de entrega de tu pedido» con la tienda
 * encendida: tras «Guardar datos de entrega», a la clienta le llega la dirección nueva completa y del
 * teléfono solo los últimos 4 dígitos, sin enlace a «Mi pedido». La bandeja de avisos queda en pausa
 * (encenderTienda) salvo mientras corre el caso: entonces los avisos salen al Mailpit de la pila. Se salta
 * si RESEND_API_KEY no viene vacía en la orden (nunca correos reales). Con la tienda apagada, su
 * equivalente es tests/integracion/corregir-envio.test.ts (el aviso encolado) y las pruebas de la
 * plantilla y del trabajador (unit y contract).
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 --retries=0 \
 *     tests/corregir-envio.encendido.spec.ts
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { abrirCorreccion, ENTREGA_NUEVA, llenarEntrega, zonaDireccion } from "./helpers/corregir-envio";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { borrarCorreosPara, esperarCorreo } from "./helpers/mailpit";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { pedir } from "./helpers/pedido-y-pago";
import { esperarRecarga } from "./helpers/recarga-panel";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14).
test.use({ storageState: ESTADO_SESION });

const ACEPTA = { acepta_terminos: true, acepta_privacidad: true };
/** Los avisos «para la tienda» van aquí mientras la bandeja está abierta. */
const TIENDA = `${MARCA}-tienda-0052@saskesita.test`;

/** Abre la bandeja: lo que esta corrida dejó esperando se descarta (solo sale lo del paso que se prueba). */
async function abrirBandeja(): Promise<void> {
  await consultaPg(
    `update public.avisos set descartado_en = now(), ultimo_error = 'e2e_0052'
      where enviado_en is null and descartado_en is null
        and pedido_id in (select id from public.pedidos where email like $1)`,
    [`${MARCA}%`],
  );
  await consultaPg(
    `update public.configuracion
        set valor = valor || jsonb_build_object('pausado', false, 'correos_tienda', jsonb_build_array($1::text))
      where clave = 'avisos'`,
    [TIENDA],
  );
}

async function cerrarBandeja(): Promise<void> {
  await consultaPg(
    `update public.configuracion
        set valor = valor || jsonb_build_object('pausado', true, 'correos_tienda', '[]'::jsonb)
      where clave = 'avisos'`,
  );
}

test.describe("E2E · el correo de los datos de entrega corregidos (Parte 2, 0052)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");
  test.skip(
    process.env.RESEND_API_KEY !== "",
    "Pon RESEND_API_KEY= (vacía) en la orden: así los correos van al Mailpit de la pila y nunca salen de verdad.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
    await borrarCorreosPara(TIENDA);
  });

  test("a la clienta le llega la dirección nueva completa y el teléfono solo con sus últimos 4 dígitos", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const v = await crearVariante({ precio: 470, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { extra: ACEPTA });
    const [{ email }] = await consultaPg<{ email: string }>("select email from public.pedidos where id = $1", [p.id]);
    await borrarCorreosPara(email);
    await abrirBandeja();
    try {
      await page.goto(`/panel/pedidos/${p.id}`);
      const zona = zonaDireccion(page);
      await abrirCorreccion(zona);
      await llenarEntrega(zona, ENTREGA_NUEVA);
      await esperarRecarga(page, () => zona.getByRole("button", { name: "Guardar datos de entrega" }).click());

      const texto = await esperarCorreo(email, `Actualizamos los datos de entrega de tu pedido ${p.numero}`, 60_000);
      for (const t of [
        `Cambiamos los datos de entrega del pedido ${p.numero}. Así quedaron:`,
        "Quién recibe: Ana Corregida",
        "Calle y número: Av. Nueva 22",
        "Ciudad: Chilpancingo",
        "Estado: Guerrero",
        "Código postal: 39000",
        "Teléfono: termina en 1234",
        "Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto.",
      ])
        expect(texto, t).toContain(t);
      expect(texto).not.toMatch(/744\D?555\D?1234/);
      expect(texto).not.toContain("/p/skp_");
    } finally {
      await cerrarBandeja();
    }
  });
});
