/**
 * Pruebas de INTEGRACIÓN del boletín contra la Supabase LOCAL (B6 T1, 0050).
 *
 * Desde la 0050, `suscribir_boletin(email)` solo la llama el servidor
 * (service_role): la acción del pie la llama con el cliente de servicio, así que
 * nadie puede apuntar correos ajenos llamándola directo como anónimo. Contrato:
 * devuelve 'ok' (alta o reactivación idempotente, correo normalizado a
 * minúsculas y sin espacios) o 'invalido' (formato o más de 254 caracteres).
 * Cada fila lleva su `baja_token` (uuid único): el enlace «Darme de baja» llama
 * `baja_boletin(token)`, que borra la fila (D2: «Boletín: hasta que te das de
 * baja») y devuelve si había algo que borrar.
 *
 * Se SALTAN si no hay credenciales (CI sin Docker). Los correos llevan la MARCA
 * y se borran en `afterAll` (limpieza propia: `limpiarPorMarca` no conoce la
 * tabla `suscriptores`).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anonimo,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SIN_PERMISO = "42501";
const TOKEN_INEXISTENTE = "00000000-0000-4000-8000-000000000000";

interface Suscriptor {
  email: string;
  activo: boolean;
  baja_token: string;
}

/** Lee un suscriptor por email exacto con service_role (omite RLS). */
async function suscriptorDe(email: string): Promise<Suscriptor | null> {
  const { data } = await admin()
    .from("suscriptores")
    .select("email, activo, baja_token")
    .eq("email", email)
    .maybeSingle();
  return (data as Suscriptor | null) ?? null;
}

/** Alta por el único camino que queda: el servidor (service_role). */
async function suscribir(email: string | null) {
  return admin().rpc("suscribir_boletin", { p_email: email });
}

async function darDeBaja(token: string) {
  return admin().rpc("baja_boletin", { p_token: token });
}

/** Correo de exactamente `largo` caracteres, con la MARCA para la limpieza. */
function correoDeLargo(largo: number): string {
  const inicio = `${MARCA}-largo-`;
  const dominio = "@saskesita.test";
  return inicio + "a".repeat(largo - inicio.length - dominio.length) + dominio;
}

describe.skipIf(!HAY_DB)("Integración · boletín (suscribir_boletin y baja_boletin)", () => {
  let cliente: UsuarioPrueba;

  beforeAll(async () => {
    cliente = await crearUsuario();
  });

  afterAll(async () => {
    await admin().from("suscriptores").delete().like("email", `${MARCA}-%`);
    await limpiarTodo();
  });

  it("alta nueva: devuelve 'ok' y crea el suscriptor activo con su baja_token (uuid)", async () => {
    const email = `${MARCA}-alta@saskesita.test`;
    const { data, error } = await suscribir(email);
    expect(error).toBeNull();
    expect(data).toBe("ok");
    const fila = await suscriptorDe(email);
    expect(fila).not.toBeNull();
    expect(fila!.activo).toBe(true);
    expect(fila!.baja_token).toMatch(UUID);
  });

  it("normaliza el correo: minúsculas y sin espacios alrededor", async () => {
    const email = `${MARCA}-mayus@saskesita.test`;
    const { data } = await suscribir(`   ${email.toUpperCase()}   `);
    expect(data).toBe("ok");
    // Se guardó en minúsculas (la versión en mayúsculas NO existe).
    expect(await suscriptorDe(email)).not.toBeNull();
    expect(await suscriptorDe(email.toUpperCase())).toBeNull();
  });

  it("duplicado idempotente: una sola fila y el mismo token", async () => {
    const email = `${MARCA}-dupe@saskesita.test`;
    const primera = await suscribir(email);
    const token = (await suscriptorDe(email))!.baja_token;
    const segunda = await suscribir(email);
    expect(primera.data).toBe("ok");
    expect(segunda.error).toBeNull();
    expect(segunda.data).toBe("ok"); // no truena por el unique(email)
    const { count } = await admin()
      .from("suscriptores")
      .select("id", { count: "exact", head: true })
      .eq("email", email);
    expect(count).toBe(1);
    expect((await suscriptorDe(email))!.baja_token).toBe(token);
  });

  it("reactiva a un suscriptor inactivo (activo=false → true)", async () => {
    const email = `${MARCA}-inactivo@saskesita.test`;
    await suscribir(email);
    await admin().from("suscriptores").update({ activo: false }).eq("email", email);
    const { data } = await suscribir(email);
    expect(data).toBe("ok");
    expect((await suscriptorDe(email))!.activo).toBe(true);
  });

  it("rechaza correos inválidos con 'invalido' y no inserta nada", async () => {
    // Sin arroba, sin dominio con punto, con espacios, vacío y null.
    const invalidos = [
      `${MARCA}-sin-arroba.test`,
      `${MARCA}-sin-punto@dominio`,
      `${MARCA} con-espacios@x.test`,
      "",
      null,
    ];
    for (const email of invalidos) {
      const { data, error } = await suscribir(email);
      expect(error).toBeNull();
      expect(data, String(email)).toBe("invalido");
    }
    const { count } = await admin()
      .from("suscriptores")
      .select("id", { count: "exact", head: true })
      .like("email", `%${MARCA}-sin-%`);
    expect(count).toBe(0);
  });

  it("acepta un correo de 254 caracteres y rechaza uno de 255 ('invalido')", async () => {
    const justo = correoDeLargo(254);
    const largo = correoDeLargo(255);
    expect(justo).toHaveLength(254);
    expect(largo).toHaveLength(255);
    expect((await suscribir(justo)).data).toBe("ok");
    const r = await suscribir(largo);
    expect(r.error).toBeNull();
    expect(r.data).toBe("invalido");
    expect(await suscriptorDe(largo)).toBeNull();
  });

  it("anónimo y cliente autenticado no pueden llamar suscribir_boletin (42501)", async () => {
    const email = `${MARCA}-directo@saskesita.test`;
    const anon = await anonimo().rpc("suscribir_boletin", { p_email: email });
    expect(anon.error?.code).toBe(SIN_PERMISO);
    const cli = await cliente.sb.rpc("suscribir_boletin", { p_email: email });
    expect(cli.error?.code).toBe(SIN_PERMISO);
    expect(await suscriptorDe(email)).toBeNull();
  });

  it("baja_boletin(token): true y borra la fila; la segunda vez y con token inexistente, false", async () => {
    const email = `${MARCA}-se-va@saskesita.test`;
    await suscribir(email);
    const token = (await suscriptorDe(email))!.baja_token;

    const primera = await darDeBaja(token);
    expect(primera.error).toBeNull();
    expect(primera.data).toBe(true);
    expect(await suscriptorDe(email)).toBeNull(); // se borra, no queda inactiva (D2)

    const segunda = await darDeBaja(token);
    expect(segunda.error).toBeNull();
    expect(segunda.data).toBe(false);

    const inexistente = await darDeBaja(TOKEN_INEXISTENTE);
    expect(inexistente.error).toBeNull();
    expect(inexistente.data).toBe(false);
  });

  it("anónimo y cliente autenticado no pueden llamar baja_boletin (42501) ni borran nada", async () => {
    const email = `${MARCA}-se-queda@saskesita.test`;
    await suscribir(email);
    const token = (await suscriptorDe(email))!.baja_token;
    const anon = await anonimo().rpc("baja_boletin", { p_token: token });
    expect(anon.error?.code).toBe(SIN_PERMISO);
    const cli = await cliente.sb.rpc("baja_boletin", { p_token: token });
    expect(cli.error?.code).toBe(SIN_PERMISO);
    expect(await suscriptorDe(email)).not.toBeNull();
  });

  it("quien se suscribe de nuevo después de la baja recibe un token distinto", async () => {
    const email = `${MARCA}-vuelve@saskesita.test`;
    await suscribir(email);
    const antes = (await suscriptorDe(email))!.baja_token;
    expect((await darDeBaja(antes)).data).toBe(true);
    expect((await suscribir(email)).data).toBe("ok");
    const despues = (await suscriptorDe(email))!.baja_token;
    expect(despues).toMatch(UUID);
    expect(despues).not.toBe(antes);
    // El enlace viejo ya no da de baja a nadie.
    expect((await darDeBaja(antes)).data).toBe(false);
    expect(await suscriptorDe(email)).not.toBeNull();
  });

  it("dos suscriptoras tienen tokens distintos, y en toda la tabla no se repite ninguno", async () => {
    const una = `${MARCA}-una@saskesita.test`;
    const otra = `${MARCA}-otra@saskesita.test`;
    await suscribir(una);
    await suscribir(otra);
    const t1 = (await suscriptorDe(una))!.baja_token;
    const t2 = (await suscriptorDe(otra))!.baja_token;
    expect(t1).not.toBe(t2);
    const [fila] = await consultaPg<{ unicos: boolean; sin_nulos: boolean; indice: boolean }>(
      `select count(*) = count(distinct baja_token) as unicos,
              count(*) filter (where baja_token is null) = 0 as sin_nulos,
              exists (select 1 from pg_indexes
                       where schemaname = 'public' and tablename = 'suscriptores'
                         and indexname = 'suscriptores_baja_token_key'
                         and indexdef ilike 'create unique index%') as indice
         from public.suscriptores`,
    );
    expect(fila).toEqual({ unicos: true, sin_nulos: true, indice: true });
  });
});
