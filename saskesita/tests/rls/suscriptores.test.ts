/**
 * Pruebas de RLS de la tabla `suscriptores` contra la Supabase LOCAL.
 *
 * La lista de correos del boletín es dato personal. Desde la 0045 §1b solo la
 * administradora la lee y la borra (las pruebas por rol del personal están en
 * `personal-permisos-0045.test.ts`), y nadie inserta ni cambia directo. Desde la
 * 0050 (B6 T1), el alta (`suscribir_boletin`) y la baja (`baja_boletin`) solo
 * las llama el servidor: ni el anónimo ni una cliente pueden apuntar correos
 * ajenos ni borrarlos llamando las RPC directo.
 *
 * Se SALTAN si no hay credenciales (CI sin Docker).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anonimo,
  crearAdmin,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("RLS · suscriptores (boletín)", () => {
  let cliente: UsuarioPrueba;
  let adminUser: UsuarioPrueba;
  const EMAIL = `${MARCA}-boletin-rls@saskesita.test`;

  beforeAll(async () => {
    cliente = await crearUsuario();
    adminUser = await crearAdmin();
    // Siembra por el único camino que queda: el servidor (0050).
    const { data, error } = await admin().rpc("suscribir_boletin", {
      p_email: EMAIL,
    });
    if (error || data !== "ok")
      throw new Error(`siembra boletín: ${error?.message ?? data}`);
  });

  afterAll(async () => {
    await admin().from("suscriptores").delete().like("email", `${MARCA}-%`);
    await limpiarTodo();
  });

  // ───────────────────── Lectura: solo admin ─────────────────────
  it("un visitante ANÓNIMO no puede leer suscriptores", async () => {
    const { data } = await anonimo()
      .from("suscriptores")
      .select("email")
      .eq("email", EMAIL);
    expect(data ?? []).toEqual([]); // la fila existe pero RLS la oculta
  });

  it("un CLIENTE autenticado (no admin) tampoco puede leer suscriptores", async () => {
    const { data } = await cliente.sb
      .from("suscriptores")
      .select("email")
      .eq("email", EMAIL);
    expect(data ?? []).toEqual([]);
  });

  it("un ADMIN (usuarios_admin) sí puede leer la lista", async () => {
    const { data, error } = await adminUser.sb
      .from("suscriptores")
      .select("email, activo")
      .eq("email", EMAIL);
    expect(error).toBeNull();
    expect((data ?? []).map((s) => s.email)).toContain(EMAIL);
  });

  // ───────────────────── Escritura directa: prohibida ─────────────────────
  it("un ANÓNIMO no puede INSERTAR directamente en suscriptores", async () => {
    const { error } = await anonimo()
      .from("suscriptores")
      .insert({ email: `${MARCA}-directo-anon@saskesita.test` });
    expect(error).not.toBeNull();
  });

  it("un CLIENTE no puede INSERTAR directamente en suscriptores", async () => {
    const { error } = await cliente.sb
      .from("suscriptores")
      .insert({ email: `${MARCA}-directo-cli@saskesita.test` });
    expect(error).not.toBeNull();
  });

  it("un CLIENTE no puede ACTUALIZAR un suscriptor (darlo de baja)", async () => {
    const { data } = await cliente.sb
      .from("suscriptores")
      .update({ activo: false })
      .eq("email", EMAIL)
      .select();
    expect(data ?? []).toEqual([]); // RLS no expone la fila → 0 afectadas
    const real = await admin()
      .from("suscriptores")
      .select("activo")
      .eq("email", EMAIL)
      .single();
    expect(real.data!.activo).toBe(true); // intacto
  });

  it("un ANÓNIMO no puede BORRAR suscriptores", async () => {
    const { data } = await anonimo()
      .from("suscriptores")
      .delete()
      .eq("email", EMAIL)
      .select();
    expect(data ?? []).toEqual([]);
    const sigue = await admin()
      .from("suscriptores")
      .select("id")
      .eq("email", EMAIL)
      .maybeSingle();
    expect(sigue.data).not.toBeNull(); // sigue existiendo
  });

  // ──────────── Las RPC del boletín: solo el servidor (0050) ────────────
  it("un ANÓNIMO no puede llamar suscribir_boletin (42501) ni deja fila", async () => {
    const email = `${MARCA}-alta-anon@saskesita.test`;
    const { error } = await anonimo().rpc("suscribir_boletin", { p_email: email });
    expect(error?.code).toBe("42501");
    const fila = await admin()
      .from("suscriptores")
      .select("email")
      .eq("email", email)
      .maybeSingle();
    expect(fila.data).toBeNull();
  });

  it("un CLIENTE autenticado tampoco puede llamar suscribir_boletin (42501)", async () => {
    const email = `${MARCA}-alta-cli@saskesita.test`;
    const { error } = await cliente.sb.rpc("suscribir_boletin", { p_email: email });
    expect(error?.code).toBe("42501");
    const fila = await admin()
      .from("suscriptores")
      .select("email")
      .eq("email", email)
      .maybeSingle();
    expect(fila.data).toBeNull();
  });

  it("ni el ANÓNIMO ni un CLIENTE pueden llamar baja_boletin (42501); la fila sigue", async () => {
    const { data: fila } = await admin()
      .from("suscriptores")
      .select("baja_token")
      .eq("email", EMAIL)
      .single();
    const token = (fila as { baja_token: string }).baja_token;
    expect((await anonimo().rpc("baja_boletin", { p_token: token })).error?.code).toBe("42501");
    expect((await cliente.sb.rpc("baja_boletin", { p_token: token })).error?.code).toBe("42501");
    const sigue = await admin()
      .from("suscriptores")
      .select("id")
      .eq("email", EMAIL)
      .maybeSingle();
    expect(sigue.data).not.toBeNull();
  });
});
