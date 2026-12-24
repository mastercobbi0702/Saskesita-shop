/**
 * Fase 4 · `avisameAction` contra la Supabase local, con los dobles de 3g
 * (next/headers y cliente admin): valida, revisa el origen y la bandera de la
 * tienda, limita por correo y por IP y apunta sin revelar si ya estaba (H3: y la baja, el origen).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => (await import("../helpers/acciones-servidor")).moduloHeaders);
vi.mock("@/lib/supabase/admin", async () => (await import("../helpers/acciones-servidor")).moduloAdmin);
// La bandera de la fase 3 la decide cada prueba: la de la base local no se toca (S21).
const tienda = vi.hoisted(() => ({ activo: true }));
vi.mock("@/lib/datos/config-publica", () => ({
  obtenerConfigCheckout: async () => ({ pedidoConfiableActivo: tienda.activo }),
}));

import { avisameAction, bajaAvisameAction } from "@/lib/datos/acciones-avisame";
import { estado, reiniciar } from "../helpers/acciones-servidor";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

const MUCHOS = "Hiciste muchos intentos. Espera un rato y vuelve a intentarlo.";

/** La clave del límite por IP de «Avísame»: `limitePorIp("avisame", 10, 3600)` → `avisame:<ip>`. */
const claveIp = (ip: string) => `avisame:${ip}`;

/** Una IP de esta corrida (la limpieza borra sus contadores por la MARCA). */
const ipDe = (nombre: string) => `prueba-${MARCA}-${nombre}`;

/**
 * B7 T7 · La ventana de `consumir_rate_limit` es FIJA y se alinea a la hora del reloj de la base
 * (0020): si la prueba cruza el cambio de hora, el conteo vuelve a empezar, como está diseñado, y la
 * 11.ª alta entraría. Antes de cada alta se deja el conteo de la hora en curso y el de la siguiente
 * en lo que ya se consumió: caiga en la hora que caiga, el alta n cuenta como la n.ª de su hora, sin
 * depender del reloj.
 */
async function yaHubo(ip: string, altas: number): Promise<void> {
  await consultaPg(
    `insert into public.rate_limits (clave, ventana_inicio, conteo)
     select $1, h.inicio, $2
       from (select to_timestamp(floor(extract(epoch from now()) / 3600) * 3600) as hora) s
       cross join lateral (values (s.hora), (s.hora + interval '1 hour')) as h(inicio)
     on conflict (clave, ventana_inicio) do update set conteo = excluded.conteo`,
    [claveIp(ip), altas],
  );
}

/** Una alta desde `ip`. */
async function altaDesde(ip: string, correo: string, objetivo: string) {
  reiniciar();
  estado.cabeceras.set("x-real-ip", ip);
  return avisameAction({}, datos({ tipo: "reposicion", objetivo, correo }));
}

function datos(campos: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
}

describe.skipIf(!credencialesPresentes())("Integración · avisameAction", () => {
  let agotada = "";
  beforeAll(async () => {
    agotada = (await crearVariante({ precio: 200, stock: 0 })).varianteId;
  });
  beforeEach(() => {
    reiniciar();
    tienda.activo = true;
  });
  afterAll(async () => {
    // Los contadores por IP de la corrida y los de cada correo con la MARCA (`avisame:<correo>`,
    // dentroDelLimite): sin borrarlos se quedaban en la base un día entero.
    await consultaPg("delete from public.rate_limits where clave like $1 or clave like $2", [
      `${claveIp(ipDe(""))}%`,
      `avisame:${MARCA.toLowerCase()}-%`,
    ]);
    await limpiarTodo();
  });

  it("apunta a la clienta y responde igual la segunda vez", async () => {
    const correo = `${MARCA}-accion@saskesita.test`;
    const f = datos({ tipo: "reposicion", objetivo: agotada, correo: correo.toUpperCase() });
    expect(await avisameAction({}, f)).toEqual({ ok: true });
    expect(await avisameAction({}, f)).toEqual({ ok: true });
    expect(await consultaPg("select 1 from public.avisame where email = $1", [correo])).toHaveLength(1);
  });

  it("rechaza correo, tipo u objetivo inválidos", async () => {
    const correo = `${MARCA}-x@saskesita.test`;
    expect(await avisameAction({}, datos({ tipo: "reposicion", objetivo: agotada, correo: "nada" }))).toEqual({
      error: "Escribe un correo válido.",
    });
    expect(await avisameAction({}, datos({ tipo: "otro", objetivo: agotada, correo }))).toEqual({
      error: "No pudimos identificar el producto.",
    });
    expect(await avisameAction({}, datos({ tipo: "reposicion", objetivo: "1; drop", correo }))).toEqual({
      error: "No pudimos identificar el producto.",
    });
  });

  // B7-bis T3 · CAT-07/4: la respuesta de suscribir_avisame llega a la clienta como un mensaje claro.
  it("con la página vieja y la pieza ya con existencias: «¡Ya hay piezas! Recarga…» y no apunta a nadie", async () => {
    const conPiezas = (await crearVariante({ precio: 210, stock: 2 })).varianteId;
    const correo = `${MARCA}-yahay@saskesita.test`;
    expect(await avisameAction({}, datos({ tipo: "reposicion", objetivo: conPiezas, correo }))).toEqual({
      error: "¡Ya hay piezas! Recarga la página para comprarla.",
    });
    expect(await consultaPg("select 1 from public.avisame where email = $1", [correo])).toHaveLength(0);
  });

  it("si el producto ya no está (inactivo o que no existe): «Ese producto ya no está disponible.»", async () => {
    const inactivo = (await crearVariante({ precio: 220, stock: 0, estado: "inactivo" })).varianteId;
    const correo = `${MARCA}-yanoesta@saskesita.test`;
    for (const objetivo of [inactivo, "00000000-0000-4000-8000-000000000000"]) {
      expect(await avisameAction({}, datos({ tipo: "reposicion", objetivo, correo }))).toEqual({
        error: "Ese producto ya no está disponible.",
      });
    }
    expect(await consultaPg("select 1 from public.avisame where email = $1", [correo])).toHaveLength(0);
  });

  it("con otro origen no apunta a nadie", async () => {
    estado.cabeceras.set("origin", "https://otro.example");
    const correo = `${MARCA}-origen@saskesita.test`;
    const r = await avisameAction({}, datos({ tipo: "reposicion", objetivo: agotada, correo }));
    expect(r.error).toMatch(/Recarga la página/);
    expect(await consultaPg("select 1 from public.avisame where email = $1", [correo])).toHaveLength(0);
  });

  it("con la tienda apagada no apunta a nadie (S21: sin aviso de privacidad no se recogen correos)", async () => {
    tienda.activo = false;
    const correo = `${MARCA}-apagada@saskesita.test`;
    const r = await avisameAction({}, datos({ tipo: "reposicion", objetivo: agotada, correo }));
    expect(r.error).toMatch(/todavía no está disponible/);
    expect(await consultaPg("select 1 from public.avisame where email = $1", [correo])).toHaveLength(0);
  });

  it("limita por correo: la sexta vez en el día ya no entra", async () => {
    const correo = `${MARCA}-limite@saskesita.test`;
    for (let i = 0; i < 5; i++) {
      reiniciar();
      expect((await avisameAction({}, datos({ tipo: "reposicion", objetivo: agotada, correo }))).ok).toBe(true);
    }
    reiniciar();
    const r = await avisameAction({}, datos({ tipo: "reposicion", objetivo: agotada, correo }));
    expect(r.error).toMatch(/muchos intentos/);
  });

  // B7 T7 (inv: Catálogo 14): 10 altas por hora por IP. Mal calibrado, bloquearía a las clientas
  // que comparten red (o no frenaría a un bot que apunta correos ajenos).
  it("limita por IP: 10 altas en la hora entran y la 11.ª devuelve el mensaje de límite sin apuntar a nadie", async () => {
    const ip = ipDe("limite-ip");
    const correo = (n: number) => `${MARCA}-ip${n}@saskesita.test`;
    for (let n = 1; n <= 10; n++) {
      await yaHubo(ip, n - 1);
      expect(await altaDesde(ip, correo(n), agotada), `alta ${n}`).toEqual({ ok: true });
    }
    await yaHubo(ip, 10);
    expect(await altaDesde(ip, correo(11), agotada)).toEqual({ error: MUCHOS });

    const apuntadas = await consultaPg<{ email: string }>(
      "select email from public.avisame where email like $1 order by email",
      [`${MARCA}-ip%`],
    );
    expect(apuntadas.map((a) => a.email).sort()).toEqual(
      Array.from({ length: 10 }, (_, i) => correo(i + 1)).sort(),
    );
    // El conteo es por la IP y de una hora: la ventana que consumió la 11.ª alta empieza en punto y
    // llegó a 11. B7-bis T2: solo esa fila (la única que pasa de 10; yaHubo dejó las dos en 10). Con
    // `ventana_inicio <= now()`, si la hora cambiaba a media prueba salían las dos.
    expect(
      await consultaPg(
        `select (extract(epoch from ventana_inicio)::bigint % 3600)::int as segundos_tras_la_hora, conteo
           from public.rate_limits where clave = $1 and conteo > 10`,
        [claveIp(ip)],
      ),
    ).toEqual([{ segundos_tras_la_hora: 0, conteo: 11 }]);
  });

  it("el límite es de cada IP: con una bloqueada, otra IP sí entra", async () => {
    const llena = ipDe("llena");
    await yaHubo(llena, 10);
    expect(await altaDesde(llena, `${MARCA}-llena@saskesita.test`, agotada)).toEqual({ error: MUCHOS });
    expect(await altaDesde(ipDe("otra"), `${MARCA}-otra@saskesita.test`, agotada)).toEqual({ ok: true });
    expect(await consultaPg("select 1 from public.avisame where email = $1", [`${MARCA}-llena@saskesita.test`])).toHaveLength(0);
  });

  // H3 · CAT-07/11: «Darme de baja» es una Server Action y, antes de borrar, revisa que la petición
  // venga de la propia tienda web (exigirMismoOrigen). Un sitio ajeno, o una petición hecha a mano
  // sin Origin, no da de baja a nadie aunque traiga el token bueno de la suscripción.
  describe("bajaAvisameAction · origen de la petición", () => {
    /** Una suscripción real (alta por la acción) y su token de baja. */
    async function apuntada(nombre: string): Promise<{ correo: string; token: string }> {
      const correo = `${MARCA}-baja-${nombre}@saskesita.test`;
      expect(await altaDesde(ipDe(`baja-${nombre}`), correo, agotada)).toEqual({ ok: true });
      const [{ baja_token: token }] = await consultaPg<{ baja_token: string }>(
        "select baja_token from public.avisame where email = $1",
        [correo],
      );
      return { correo, token };
    }
    const baja = (token: string) => bajaAvisameAction(datos({ token }));
    const sigue = (correo: string) => consultaPg("select 1 from public.avisame where email = $1", [correo]);

    it.each([
      { caso: "de otro sitio", nombre: "otro-sitio", origen: "https://otro.example" },
      { caso: "del mismo host en otro puerto", nombre: "otro-puerto", origen: "http://localhost:4000" },
      { caso: "«null» (un iframe aislado)", nombre: "nulo", origen: "null" },
      { caso: "ausente (una petición hecha a mano)", nombre: "sin-origin", origen: null },
    ])("con el Origin $caso: ORIGEN_INVALIDO, no redirige y la suscripción sigue", async ({ nombre, origen }) => {
      const { correo, token } = await apuntada(nombre);
      reiniciar();
      if (origen === null) estado.cabeceras.delete("origin");
      else estado.cabeceras.set("origin", origen);
      await expect(baja(token)).rejects.toThrow("ORIGEN_INVALIDO");
      expect(await sigue(correo)).toHaveLength(1);
    });

    it("con el mismo origen borra solo la suya y va a ?hecho=1", async () => {
      const suya = await apuntada("mismo-origen");
      const otra = await apuntada("se-queda");
      reiniciar();
      await expect(baja(suya.token)).rejects.toMatchObject({
        digest: expect.stringContaining(`;/avisame/baja/${suya.token}?hecho=1;`),
      });
      expect(await sigue(suya.correo)).toHaveLength(0);
      expect(await sigue(otra.correo)).toHaveLength(1);
    });
  });
});
