/**
 * B1 T1 · 0045 §1: qué lee y qué escribe cada rol del personal (FX-11/1-4,
 * F10/7, Aviso §8 «comprobantes… solo los ve el personal que revisa pagos»,
 * P-14 «acceso restringido por roles»).
 *
 * - Catálogo: lo lee todo el personal; lo escribe solo la administradora.
 * - Cupones, promociones y boletín: solo la administradora.
 * - Datos personales y dinero de las clientas: solo los lee la administradora;
 *   nadie del personal los escribe directo (van por RPC y triggers).
 * - Pedidos y revisión de pagos: administradora y auxiliar; el almacén no.
 * - Fotos del catálogo (Storage `productos`): solo la administradora.
 * - §2 (B1 T3, F2/9): `soy_personal()` dice si la sesión es del personal
 *   activo, también en aal1 con factor; decide el destino al entrar.
 * - B1 T6 (F12/2, F12/3): nadie se da de alta ni se asciende solo en
 *   `usuarios_admin`, y una baja surte efecto en la siguiente consulta.
 * - B3 (0047, D3): la marca «Me escribió a tiempo» la ponen la administradora y
 *   la auxiliar; el almacén y anon no.
 *
 * Cada caso usa la sesión de la persona y la llave pública, y se comprueba
 * también en la BD con service role. Se SALTA sin Supabase local.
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
import {
  comoUsuario,
  conComprobante,
  consultaPg,
  crearPedidoPrueba,
  enTransaccion,
  type PedidoPrueba,
} from "../helpers/pedido-confiable";
import {
  asegurarConfig,
  crearVariante,
  limpiarTodo,
  type Variante,
} from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

type Rol = "administradora" | "auxiliar" | "almacen";
const TODOS: Rol[] = ["administradora", "auxiliar", "almacen"];
const PEDIDOS: Rol[] = ["administradora", "auxiliar"];
const JEFA: Rol[] = ["administradora"];
const RLS = /row-level security/i;

/** PNG mínimo (firma + relleno): el bucket `productos` solo acepta imágenes. */
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from(MARCA),
]);

describe.skipIf(!HAY_DB)("0045 §1 · cada rol del personal lee y escribe solo lo suyo", () => {
  const quien: Partial<Record<Rol, UsuarioPrueba>> = {};
  let amiga: UsuarioPrueba;
  let pedido: PedidoPrueba;
  let borrador: Variante;
  let comprobanteId: string;
  let auditoriaId: string;
  let cuponId: string;
  const BOLETIN = `${MARCA}-boletin-0045@saskesita.test`;
  const BOLETIN_BORRAR = `${MARCA}-boletin-0045-borrar@saskesita.test`;
  const rutasStorage: string[] = [];

  /**
   * Quién del personal ve la fila AJENA (de la clienta o del catálogo en
   * borrador, que no es público) de cada tabla. Para ampliarla basta otra fila.
   * `sinPrivilegio`: la tabla no da ni SELECT a authenticated (la leen solo las
   * funciones definer), así que la consulta debe fallar con 42501.
   */
  const MATRIZ: {
    tabla: string;
    columna: string;
    valor: () => string;
    lee: Rol[];
    sinPrivilegio?: true;
  }[] = [
    { tabla: "productos", columna: "id", valor: () => borrador.productoId, lee: TODOS },
    { tabla: "variantes", columna: "id", valor: () => borrador.varianteId, lee: TODOS },
    { tabla: "inventario", columna: "variante_id", valor: () => borrador.varianteId, lee: TODOS },
    { tabla: "pedidos", columna: "id", valor: () => pedido.id, lee: PEDIDOS },
    { tabla: "pagos", columna: "id", valor: () => pedido.pagoId, lee: PEDIDOS },
    { tabla: "pedido_items", columna: "pedido_id", valor: () => pedido.id, lee: PEDIDOS },
    { tabla: "comprobantes", columna: "id", valor: () => comprobanteId, lee: PEDIDOS },
    { tabla: "auditoria_pedidos", columna: "id", valor: () => auditoriaId, lee: PEDIDOS },
    { tabla: "clientes", columna: "id", valor: () => amiga.clienteId!, lee: JEFA },
    { tabla: "direcciones", columna: "cliente_id", valor: () => amiga.clienteId!, lee: JEFA },
    { tabla: "cuenta_puntos", columna: "cliente_id", valor: () => amiga.clienteId!, lee: JEFA },
    { tabla: "movimientos_puntos", columna: "cliente_id", valor: () => amiga.clienteId!, lee: JEFA },
    { tabla: "saldos_a_favor", columna: "cliente_id", valor: () => amiga.clienteId!, lee: JEFA },
    { tabla: "cupones", columna: "id", valor: () => cuponId, lee: JEFA },
    { tabla: "suscriptores", columna: "email", valor: () => BOLETIN, lee: JEFA },
    // B2 (0046, D/H03): ningún rol del personal la lee.
    { tabla: "saldo_consumos", columna: "pedido_id", valor: () => pedido.id, lee: [], sinPrivilegio: true },
  ];

  const yo = (rol: Rol) => quien[rol]!;
  const puntosDeAmiga = async () =>
    (
      await consultaPg<{ puntos: number }>(
        "select puntos from public.cuenta_puntos where cliente_id = $1",
        [amiga.clienteId],
      )
    )[0].puntos;

  beforeAll(async () => {
    await asegurarConfig();
    quien.administradora = await crearAdmin();
    quien.auxiliar = await crearAdmin("auxiliar");
    quien.almacen = await crearAdmin("almacen");
    amiga = await crearUsuario();
    pedido = await crearPedidoPrueba({ cliente: amiga });
    comprobanteId = await conComprobante(pedido.pagoId);
    borrador = await crearVariante({ precio: 100, estado: "borrador" });

    const a = admin();
    const id = amiga.clienteId!;
    const sembrar = async (que: string, p: PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await p;
      if (error) throw new Error(`siembra ${que}: ${error.message}`);
    };
    await sembrar("cuenta_puntos", a.from("cuenta_puntos").upsert({ cliente_id: id, puntos: 50 }));
    await sembrar(
      "movimientos_puntos",
      a.from("movimientos_puntos").insert({ cliente_id: id, delta: 50, motivo: `${MARCA}-siembra` }),
    );
    await sembrar(
      "saldos_a_favor",
      a.from("saldos_a_favor").insert({ cliente_id: id, monto: 10, origen: "otro" }),
    );
    await sembrar(
      "direcciones",
      a.from("direcciones").insert({
        cliente_id: id,
        nombre_destinatario: "Amiga de Prueba",
        calle: "Calle 1",
        ciudad: "Acapulco",
        estado: "Guerrero",
        cp: "39300",
      }),
    );
    const cupon = await a
      .from("cupones")
      .insert({ codigo: `${MARCA}-0045`, tipo: "porcentaje", valor: 10, activo: false })
      .select("id")
      .single();
    if (cupon.error) throw new Error(`siembra cupón: ${cupon.error.message}`);
    cuponId = cupon.data.id as string;
    for (const email of [BOLETIN, BOLETIN_BORRAR]) {
      // Desde la 0050 (B6 T1) el alta del boletín solo la llama el servidor.
      const r = await a.rpc("suscribir_boletin", { p_email: email });
      if (r.error || r.data !== "ok") throw new Error(`siembra boletín: ${r.error?.message ?? r.data}`);
    }
    const [aud] = await consultaPg<{ id: string }>(
      `insert into public.auditoria_pedidos (tabla, registro_id, accion)
       values ('pedidos', $1, 'PRUEBA_0045') returning id::text`,
      [pedido.id],
    );
    auditoriaId = aud.id;
    await consultaPg("insert into public.saldo_consumos (pedido_id, monto) values ($1, 1)", [pedido.id]);
  }, 120_000);

  afterAll(async () => {
    const a = admin();
    if (rutasStorage.length > 0) await a.storage.from("productos").remove(rutasStorage);
    await a.from("cupones").delete().like("codigo", `${MARCA}-%`);
    await a.from("suscriptores").delete().like("email", `${MARCA}-%`);
    await limpiarTodo();
  }, 120_000);

  // ───────────────────────── Invariantes en pg_policies ─────────────────────────

  it("ninguna política de escritura usa es_admin()", async () => {
    const filas = await consultaPg(
      `select schemaname, tablename, policyname, cmd from pg_policies
        where schemaname in ('public','storage') and cmd <> 'SELECT'
          and (coalesce(qual,'') ~ 'es_admin\\(\\)' or coalesce(with_check,'') ~ 'es_admin\\(\\)')
        order by 1, 2, 3`,
    );
    expect(filas).toEqual([]);
  });

  it("nadie del personal escribe directo en dinero ni datos personales; en pedidos solo UPDATE", async () => {
    const personal = `(coalesce(qual,'') ~ 'es_(admin|administradora|personal)\\(' or coalesce(with_check,'') ~ 'es_(admin|administradora|personal)\\(')`;
    const filas = await consultaPg(
      `select tablename, policyname, cmd from pg_policies
        where schemaname = 'public' and cmd <> 'SELECT' and ${personal}
          and tablename in ('clientes','direcciones','cuenta_puntos','movimientos_puntos','saldos_a_favor',
                            'pagos','pedido_items','comprobantes','auditoria_pedidos','mp_eventos_webhook')
        order by 1, 2`,
    );
    expect(filas).toEqual([]);
    const enPedidos = await consultaPg(
      `select policyname, cmd from pg_policies
        where schemaname = 'public' and tablename = 'pedidos' and cmd <> 'SELECT' and ${personal}`,
    );
    expect(enPedidos).toEqual([{ policyname: "pedidos_update_personal", cmd: "UPDATE" }]);
  });

  // ───────────────────────── Lectura: la matriz ─────────────────────────

  it.each(TODOS)("%s ve justo lo que le toca de cada tabla", async (rol) => {
    const visto: Record<string, boolean> = {};
    const esperado: Record<string, boolean> = {};
    for (const fila of MATRIZ) {
      const r = await yo(rol).sb.from(fila.tabla).select(fila.columna).eq(fila.columna, fila.valor());
      if (fila.sinPrivilegio) expect(r.error?.code, `${fila.tabla}: ${r.error?.message}`).toBe("42501");
      else expect(r.error, `${fila.tabla}: ${r.error?.message}`).toBeNull();
      visto[fila.tabla] = (r.data ?? []).length > 0;
      esperado[fila.tabla] = fila.lee.includes(rol);
    }
    expect(visto).toEqual(esperado);
  });

  // ───────────────────────── Auxiliar y almacén: escritura ─────────────────────────

  it.each(["auxiliar", "almacen"] as const)("%s no escribe catálogo, cupones, puntos ni fotos", async (rol) => {
    const sb = yo(rol).sb;
    const a = admin();

    const codigo = `${MARCA}-100-${rol}`;
    const cupon = await sb.from("cupones").insert({ codigo, tipo: "porcentaje", valor: 100, activo: true });
    expect(cupon.error?.message ?? "").toMatch(RLS);
    expect((await a.from("cupones").select("id").eq("codigo", codigo)).data).toEqual([]);

    const puntos = await sb.from("cuenta_puntos").update({ puntos: 9999 }).eq("cliente_id", amiga.clienteId!).select();
    expect(puntos.data ?? []).toEqual([]);
    expect(await puntosDeAmiga()).toBe(50);

    const mov = await sb
      .from("movimientos_puntos")
      .insert({ cliente_id: amiga.clienteId!, delta: 9999, motivo: `${MARCA}-${rol}` });
    expect(mov.error).not.toBeNull();
    expect((await a.from("movimientos_puntos").select("id").eq("motivo", `${MARCA}-${rol}`)).data).toEqual([]);

    const precio = await sb.from("productos").update({ precio_base: 1 }).eq("id", borrador.productoId).select();
    expect(precio.data ?? []).toEqual([]);
    const prod = await a.from("productos").select("precio_base").eq("id", borrador.productoId).single();
    expect(Number(prod.data!.precio_base)).toBe(100);

    const stock = await sb
      .from("inventario")
      .update({ stock_actual: 999 })
      .eq("variante_id", borrador.varianteId)
      .select();
    expect(stock.data ?? []).toEqual([]);
    const inv = await a.from("inventario").select("stock_actual").eq("variante_id", borrador.varianteId).single();
    expect(inv.data!.stock_actual).toBe(10);

    const ruta = `${MARCA}/${rol}-x.png`;
    const subida = await sb.storage.from("productos").upload(ruta, PNG, { contentType: "image/png" });
    if (!subida.error) rutasStorage.push(ruta);
    expect(subida.error).not.toBeNull();
  });

  it.each(["auxiliar", "almacen"] as const)("%s solo ve su propia ficha y sus propias direcciones", async (rol) => {
    const u = yo(rol);
    const fichas = await u.sb.from("clientes").select("id, auth_user_id");
    expect(fichas.error).toBeNull();
    expect((fichas.data ?? []).length).toBeGreaterThan(0);
    expect((fichas.data ?? []).every((f) => f.auth_user_id === u.userId)).toBe(true);

    const dirs = await u.sb.from("direcciones").select("cliente_id");
    expect(dirs.error).toBeNull();
    expect((dirs.data ?? []).every((d) => d.cliente_id === u.clienteId)).toBe(true);
  });

  // ───────────────────────── Administradora ─────────────────────────

  it("la administradora escribe catálogo y cupones (control positivo)", async () => {
    const sb = yo("administradora").sb;
    const precio = await sb.from("productos").update({ precio_base: 120 }).eq("id", borrador.productoId).select("id");
    expect(precio.error).toBeNull();
    expect(precio.data).toHaveLength(1);
    await admin().from("productos").update({ precio_base: 100 }).eq("id", borrador.productoId);

    const cupon = await sb
      .from("cupones")
      .insert({ codigo: `${MARCA}-jefa`, tipo: "porcentaje", valor: 5, activo: false })
      .select("id");
    expect(cupon.error).toBeNull();
    expect(cupon.data).toHaveLength(1);
  });

  it("la administradora no crea pedidos ni cambia datos o puntos de la clienta directo", async () => {
    const sb = yo("administradora").sb;
    const email = `${MARCA}-directo@saskesita.test`;
    const ins = await sb.from("pedidos").insert({ numero: `${MARCA}-DIRECTO`, email });
    expect(ins.error).not.toBeNull();
    expect((await admin().from("pedidos").select("id").eq("email", email)).data).toEqual([]);

    const ficha = await sb.from("clientes").update({ nombre: "x" }).eq("id", amiga.clienteId!).select();
    expect(ficha.data ?? []).toEqual([]);
    const [c] = await consultaPg<{ nombre: string | null }>("select nombre from public.clientes where id = $1", [
      amiga.clienteId,
    ]);
    expect(c.nombre).not.toBe("x");

    const puntos = await sb.from("cuenta_puntos").update({ puntos: 9999 }).eq("cliente_id", amiga.clienteId!).select();
    expect(puntos.data ?? []).toEqual([]);
    expect(await puntosDeAmiga()).toBe(50);
  });

  // Solo la subida: desde la 0010 nadie tiene SELECT sobre el bucket `productos`
  // (las fotos se sirven por la URL pública), así que el borrado con sesión no
  // encuentra la fila; el panel no borra fotos y la limpieza usa service role.
  it("la administradora sube una foto del catálogo", async () => {
    const ruta = `${MARCA}/jefa.png`;
    const subida = await yo("administradora")
      .sb.storage.from("productos")
      .upload(ruta, PNG, { contentType: "image/png", upsert: false });
    expect(subida.error).toBeNull();
    rutasStorage.push(ruta);
    const [o] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from storage.objects where bucket_id = 'productos' and name = $1",
      [ruta],
    );
    expect(o.n).toBe(1);
  });

  // ───────────────────────── Revisión de pagos (B3, D3) ─────────────────────────
  // «Me escribió a tiempo» (0047): la administradora y la auxiliar sí la ponen;
  // el almacén no, y anon ni la invoca. Con un pago que no existe, quien pasa la
  // regla de rol llega a PAGO_INEXISTENTE.

  it("registrar_clienta_escribio: administradora y auxiliar sí; almacén y anon no", async () => {
    const args = {
      p_pago_id: "00000000-0000-0000-0000-000000000000",
      p_escribio_en: "2026-01-01T00:00:00Z",
      p_nota: "Prueba de permisos",
    };
    for (const rol of PEDIDOS) {
      const r = await yo(rol).sb.rpc("registrar_clienta_escribio", args);
      expect(r.error?.message ?? "", rol).toContain("PAGO_INEXISTENTE");
    }
    const almacen = await yo("almacen").sb.rpc("registrar_clienta_escribio", args);
    expect(almacen.error?.message ?? "", "almacen").toContain("ROL_INSUFICIENTE");
    const anon = await anonimo().rpc("registrar_clienta_escribio", args);
    expect(anon.error?.message ?? "", "anon").toMatch(/permission denied/i);
  });

  // ───────────────────────── Boletín (§1b) ─────────────────────────

  it.each(["auxiliar", "almacen"] as const)("%s no lee ni borra suscriptores", async (rol) => {
    const sb = yo(rol).sb;
    expect((await sb.from("suscriptores").select("email").eq("email", BOLETIN)).data ?? []).toEqual([]);
    const borra = await sb.from("suscriptores").delete().eq("email", BOLETIN).select();
    expect(borra.data ?? []).toEqual([]);
    expect((await admin().from("suscriptores").select("id").eq("email", BOLETIN)).data).toHaveLength(1);
  });

  it("la administradora lee y borra suscriptores, pero no los crea ni los cambia directo", async () => {
    const sb = yo("administradora").sb;
    const a = admin();
    const nuevo = `${MARCA}-boletin-0045-directo@saskesita.test`;
    expect((await sb.from("suscriptores").insert({ email: nuevo })).error).not.toBeNull();
    expect((await a.from("suscriptores").select("id").eq("email", nuevo)).data).toEqual([]);

    const cambio = await sb.from("suscriptores").update({ activo: false }).eq("email", BOLETIN).select();
    expect(cambio.error).not.toBeNull();
    expect((await a.from("suscriptores").select("activo").eq("email", BOLETIN).single()).data!.activo).toBe(true);

    const borra = await sb.from("suscriptores").delete().eq("email", BOLETIN_BORRAR).select("email");
    expect(borra.error).toBeNull();
    expect(borra.data).toEqual([{ email: BOLETIN_BORRAR }]);
    expect((await a.from("suscriptores").select("id").eq("email", BOLETIN_BORRAR)).data).toEqual([]);
  });

  it("suscriptores: solo las dos políticas de la administradora y sin permisos de más", async () => {
    const pol = await consultaPg<{ nombres: string }>(
      `select string_agg(policyname, ',' order by policyname) as nombres
         from pg_policies where schemaname = 'public' and tablename = 'suscriptores'`,
    );
    expect(pol[0].nombres).toBe("suscriptores_borra_administradora,suscriptores_lee_administradora");
    const [p] = await consultaPg<Record<string, boolean>>(
      `select has_table_privilege('anon', 'public.suscriptores', 'SELECT,INSERT,UPDATE,DELETE') as anon,
              has_table_privilege('authenticated', 'public.suscriptores', 'INSERT,UPDATE') as escribe,
              has_table_privilege('authenticated', 'public.suscriptores', 'SELECT') as lee,
              has_table_privilege('authenticated', 'public.suscriptores', 'DELETE') as borra`,
    );
    expect(p).toEqual({ anon: false, escribe: false, lee: true, borra: true });
  });

  // ───────────────────────── usuarios_admin (F12/2, F12/3) ─────────────────────────
  // Altas, bajas y cambios de rol del personal son solo por SQL (runbook): nadie
  // del personal ni ninguna clienta se los hace con su sesión.

  describe("usuarios_admin: nadie se asciende ni se da de alta solo", () => {
    it.each(["auxiliar", "almacen"] as const)("%s no se cambia el rol a administradora", async (rol) => {
      const u = yo(rol);
      const r = await u.sb
        .from("usuarios_admin")
        .update({ rol: "administradora" })
        .eq("auth_user_id", u.userId)
        .select();
      expect(r.error, r.error?.message).toBeNull();
      expect(r.data).toEqual([]);
      const fila = await admin().from("usuarios_admin").select("rol").eq("auth_user_id", u.userId).single();
      expect(fila.data!.rol).toBe(rol);
    });

    it("una clienta no se da de alta como administradora", async () => {
      const r = await amiga.sb.from("usuarios_admin").insert({
        auth_user_id: amiga.userId,
        nombre: "Amiga de Prueba",
        email: amiga.email,
        rol: "administradora",
        activo: true,
      });
      expect(r.error?.message ?? "").toMatch(RLS);
      expect((await admin().from("usuarios_admin").select("id").eq("auth_user_id", amiga.userId)).data).toEqual([]);
    });

    it("dada de baja, la auxiliar deja de ver pedidos al instante y no se reactiva sola", async () => {
      const baja = await crearAdmin("auxiliar");
      expect((await baja.sb.from("pedidos").select("id").eq("id", pedido.id)).data).toHaveLength(1);

      const { error } = await admin()
        .from("usuarios_admin")
        .update({ activo: false })
        .eq("auth_user_id", baja.userId);
      expect(error, error?.message).toBeNull();

      // Misma sesión, sin volver a entrar: la siguiente consulta ya no ve nada.
      const r = await baja.sb.from("pedidos").select("id").eq("id", pedido.id);
      expect(r.error, r.error?.message).toBeNull();
      expect(r.data).toEqual([]);

      const reactiva = await baja.sb
        .from("usuarios_admin")
        .update({ activo: true })
        .eq("auth_user_id", baja.userId)
        .select();
      expect(reactiva.data ?? []).toEqual([]);
      const fila = await admin().from("usuarios_admin").select("activo").eq("auth_user_id", baja.userId).single();
      expect(fila.data!.activo).toBe(false);
    });
  });

  // ───────────────────────── §2 · soy_personal() (F2/9) ─────────────────────────
  // Decide a dónde va alguien al entrar; no da permisos. A diferencia de
  // es_admin(), no mira el nivel aal: el personal con 2FA que entra en aal1
  // debe ir a /panel (ahí se le pide el código), no a /cuenta.

  describe("§2 · soy_personal() dice si la sesión es del personal activo", () => {
    it("la auxiliar recibe true y la clienta false", async () => {
      const aux = await yo("auxiliar").sb.rpc("soy_personal");
      expect(aux.error, aux.error?.message).toBeNull();
      expect(aux.data).toBe(true);
      const clienta = await amiga.sb.rpc("soy_personal");
      expect(clienta.error, clienta.error?.message).toBeNull();
      expect(clienta.data).toBe(false);
    });

    it("anon no la puede ejecutar", async () => {
      const r = await anonimo().rpc("soy_personal");
      expect(r.error?.message ?? "").toMatch(/permission denied/i);
      const [p] = await consultaPg<Record<string, boolean>>(
        `select has_function_privilege('anon', 'public.soy_personal()', 'execute') as anon,
                has_function_privilege('authenticated', 'public.soy_personal()', 'execute') as auth`,
      );
      expect(p).toEqual({ anon: false, auth: true });
    });

    it("dada de baja (activo = false), la auxiliar recibe false", async () => {
      const baja = await crearAdmin("auxiliar");
      expect((await baja.sb.rpc("soy_personal")).data).toBe(true);
      const { error } = await admin()
        .from("usuarios_admin")
        .update({ activo: false })
        .eq("auth_user_id", baja.userId);
      expect(error, error?.message).toBeNull();
      const r = await baja.sb.rpc("soy_personal");
      expect(r.error, r.error?.message).toBeNull();
      expect(r.data).toBe(false);
    });

    it("con un factor verificado y la sesión en aal1: soy_personal sí, es_admin no", async () => {
      const jefa = yo("administradora");
      const fila = await enTransaccion(async (c) => {
        await c.query(
          `insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
           values (gen_random_uuid(), $1, $2, 'totp', 'verified', now(), now())`,
          [jefa.userId, `${MARCA}-0045`],
        );
        await comoUsuario(c, jefa.userId);
        const { rows } = await c.query(
          "select public.soy_personal() as soy_personal, public.es_admin() as es_admin",
        );
        return rows[0];
      });
      expect(fila).toEqual({ soy_personal: true, es_admin: false });
    });
  });
});
