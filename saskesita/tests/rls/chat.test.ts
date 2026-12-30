/**
 * RLS · chat (0053; diseño 6.3 y 15.1). Cada tarea de la Parte 1 agrega su `describe` al final:
 * T1 las tablas y el depósito; T3 las seis funciones de la clienta; T4 las nueve del personal.
 * Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  borrarFotosChatDePrueba,
  bytesFoto,
  sembrarConversacion,
  sembrarMensaje,
  subirAlDeposito,
} from "../helpers/chat";
import { admin, anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const TABLAS = ["conversaciones", "mensajes", "mensajes_fotos"] as const;
const SIN_PERMISO_TABLA = /permission denied for table/;

describe.skipIf(!HAY_DB)("RLS · chat (0053): tablas y depósito (P1·T1)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let ana: UsuarioPrueba;
  let conv = "";
  let ruta = "";

  beforeAll(async () => {
    [jefa, aux, almacen, ana] = await Promise.all([
      crearAdmin(),
      crearAdmin("auxiliar"),
      crearAdmin("almacen"),
      crearUsuario(),
    ]);
    conv = await sembrarConversacion({ clienteId: ana.clienteId! });
    await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Hola, ¿tienen la figura?" });
    ruta = `${conv}/${randomUUID()}.jpg`;
    await subirAlDeposito(ruta, bytesFoto("image/jpeg"), "image/jpeg");
  }, 120_000);

  afterAll(async () => {
    await borrarFotosChatDePrueba();
    await limpiarTodo();
  }, 120_000);

  it("RLS encendida, una política de lectura por tabla y el disparador de los mensajes", async () => {
    const rls = await consultaPg<{ tabla: string; rls: boolean }>(
      `select c.relname::text as tabla, c.relrowsecurity as rls from pg_class c
        where c.oid in ('public.conversaciones'::regclass, 'public.mensajes'::regclass, 'public.mensajes_fotos'::regclass)
        order by 1`,
    );
    expect(rls).toEqual(TABLAS.map((t) => ({ tabla: t, rls: true })));
    const politicas = await consultaPg(
      `select tablename::text as tabla, policyname::text as politica, cmd, roles::text[] as roles
         from pg_policies where schemaname = 'public' and tablename = any($1) order by 1, 2`,
      [TABLAS],
    );
    expect(politicas).toEqual([
      { tabla: "conversaciones", politica: "conversaciones_lee_personal", cmd: "SELECT", roles: ["authenticated"] },
      { tabla: "mensajes", politica: "mensajes_lee_personal", cmd: "SELECT", roles: ["authenticated"] },
      { tabla: "mensajes_fotos", politica: "mensajes_fotos_lee_personal", cmd: "SELECT", roles: ["authenticated"] },
    ]);
    const disparadores = await consultaPg<{ tgname: string }>(
      "select tgname::text from pg_trigger where tgrelid = 'public.mensajes'::regclass and not tgisinternal",
    );
    expect(disparadores).toEqual([{ tgname: "mensajes_inmutables" }]);
  });

  it("permisos de las tablas: solo authenticated lee; nadie escribe, ni el service role", async () => {
    const privilegios = await consultaPg(
      `select t as tabla, r as rol, p as privilegio
         from unnest($1::text[]) t, unnest(array['anon', 'authenticated', 'service_role']) r,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
        where has_table_privilege(r, 'public.' || t, p)
        order by 1, 2, 3`,
      [TABLAS],
    );
    expect(privilegios).toEqual(TABLAS.map((t) => ({ tabla: t, rol: "authenticated", privilegio: "SELECT" })));
  });

  it("anon no lee; la clienta y el almacén leen 0 filas; la administradora y la auxiliar sí leen", async () => {
    for (const t of TABLAS) {
      const r = await anonimo().from(t).select("*").limit(1);
      expect(r.error?.message ?? "", `anon ${t}`).toMatch(SIN_PERMISO_TABLA);
    }
    for (const quien of [ana, almacen]) {
      const c = await quien.sb.from("conversaciones").select("id").eq("id", conv);
      expect(c.error).toBeNull();
      expect(c.data).toEqual([]);
      const m = await quien.sb.from("mensajes").select("id").eq("conversacion_id", conv);
      expect(m.error).toBeNull();
      expect(m.data).toEqual([]);
    }
    for (const quien of [jefa, aux]) {
      const c = await quien.sb.from("conversaciones").select("id, cliente_id").eq("id", conv);
      expect(c.error, c.error?.message).toBeNull();
      expect(c.data).toEqual([{ id: conv, cliente_id: ana.clienteId }]);
      const m = await quien.sb.from("mensajes").select("texto").eq("conversacion_id", conv);
      expect(m.data).toEqual([{ texto: "Hola, ¿tienen la figura?" }]);
    }
  }, 60_000);

  it("nadie escribe directo por la API: ni la clienta, ni la administradora, ni el service role", async () => {
    for (const sb of [ana.sb, jefa.sb, admin()]) {
      const nueva = await sb.from("conversaciones").insert({ cliente_id: jefa.clienteId });
      expect(nueva.error?.message ?? "").toMatch(SIN_PERMISO_TABLA);
      const mensaje = await sb.from("mensajes").insert({ conversacion_id: conv, autor: "clienta", texto: "Directo" });
      expect(mensaje.error?.message ?? "").toMatch(SIN_PERMISO_TABLA);
      const cambio = await sb.from("conversaciones").update({ estado: "resuelta" }).eq("id", conv);
      expect(cambio.error?.message ?? "").toMatch(SIN_PERMISO_TABLA);
      const borra = await sb.from("mensajes").delete().eq("conversacion_id", conv);
      expect(borra.error?.message ?? "").toMatch(SIN_PERMISO_TABLA);
    }
    const [n] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.mensajes where conversacion_id = $1",
      [conv],
    );
    expect(n.n).toBe(1);
  }, 60_000);

  it("depósito mensajes: privado, de 5 MB, solo jpeg, png y webp, con una sola política de lectura", async () => {
    const [b] = await consultaPg<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      "select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'mensajes'",
    );
    expect(b.public).toBe(false);
    expect(Number(b.file_size_limit)).toBe(5_242_880);
    expect([...b.allowed_mime_types].sort()).toEqual(["image/jpeg", "image/png", "image/webp"]);
    const politicas = await consultaPg(
      `select policyname::text as politica, cmd, roles::text[] as roles from pg_policies
        where schemaname = 'storage' and tablename = 'objects'
          and (coalesce(qual, '') like '%''mensajes''%' or coalesce(with_check, '') like '%''mensajes''%')`,
    );
    expect(politicas).toEqual([{ politica: "mensajes_select_personal", cmd: "SELECT", roles: ["authenticated"] }]);
  });

  it("la clienta no lista, no baja ni sube; el almacén no firma; la administradora y la auxiliar firman", async () => {
    const lista = await ana.sb.storage.from("mensajes").list(conv);
    expect(lista.data ?? []).toEqual([]);
    const baja = await ana.sb.storage.from("mensajes").download(ruta);
    expect(baja.error).not.toBeNull();
    const sube = await ana.sb.storage
      .from("mensajes")
      .upload(`${conv}/${randomUUID()}.jpg`, bytesFoto("image/jpeg"), { contentType: "image/jpeg" });
    expect(sube.error).not.toBeNull();
    const firmaAlmacen = await almacen.sb.storage.from("mensajes").createSignedUrl(ruta, 60);
    expect(firmaAlmacen.data?.signedUrl ?? null).toBeNull();
    for (const quien of [jefa, aux]) {
      const ok = await quien.sb.storage.from("mensajes").createSignedUrl(ruta, 60);
      expect(ok.error, ok.error?.message).toBeNull();
      expect(ok.data?.signedUrl).toBeTruthy();
    }
  }, 60_000);

  it("nadie borra una foto salvo el service role por la API", async () => {
    const existe = async () =>
      (
        await consultaPg<{ n: number }>(
          "select count(*)::int as n from storage.objects where bucket_id = 'mensajes' and name = $1",
          [ruta],
        )
      )[0].n;
    for (const quien of [ana, jefa, aux]) {
      await quien.sb.storage.from("mensajes").remove([ruta]);
      expect(await existe(), "sigue la foto").toBe(1);
    }
    const r = await admin().storage.from("mensajes").remove([ruta]);
    expect(r.error, r.error?.message).toBeNull();
    expect(await existe()).toBe(0);
  }, 60_000);
});

/** Las seis de la clienta (5.2, 8 a 13), en el orden de la tabla. */
const FUNCIONES_CLIENTA = [
  "public.mensajes_clienta(text,text,uuid,bigint,bigint)",
  "public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)",
  "public.autorizar_foto_clienta(text,text,uuid,text,integer)",
  "public.registrar_foto_clienta(text,text,uuid,text,text)",
  "public.marcar_leida_clienta(text,text,uuid,bigint)",
  "public.foto_clienta(text,text,uuid,uuid)",
];
const ESTABLES = new Set(["public.mensajes_clienta(text,text,uuid,bigint,bigint)", "public.foto_clienta(text,text,uuid,uuid)"]);

interface AtributosFuncion {
  firma: string;
  definer: boolean | null;
  vol: string | null;
  config: string[] | null;
  anon: boolean | null;
  autenticada: boolean | null;
  servidor: boolean | null;
}

/** Atributos y permisos de cada firma, en el orden en que llegan (nulos si la firma no existe). */
async function atributos(firmas: string[]): Promise<AtributosFuncion[]> {
  return consultaPg<AtributosFuncion>(
    `select x.f as firma, p.prosecdef as definer, p.provolatile::text as vol, p.proconfig as config,
            has_function_privilege('anon', p.oid, 'execute') as anon,
            has_function_privilege('authenticated', p.oid, 'execute') as autenticada,
            has_function_privilege('service_role', p.oid, 'execute') as servidor
       from unnest($1::text[]) with ordinality as x(f, o)
       left join pg_proc p on p.oid = to_regprocedure(x.f)
      order by x.o`,
    [firmas],
  );
}

describe.skipIf(!HAY_DB)("RLS · chat (0053): las seis de la clienta (P1·T3)", () => {
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    ana = await crearUsuario();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("solo el service role las ejecuta; son security definer, con search_path vacío y la volatilidad de 5.2", async () => {
    expect(await atributos(FUNCIONES_CLIENTA)).toEqual(
      FUNCIONES_CLIENTA.map((firma) => ({
        firma,
        definer: true,
        vol: ESTABLES.has(firma) ? "s" : "v",
        config: ['search_path=""'],
        anon: false,
        autenticada: false,
        servidor: true,
      })),
    );
  });

  it("por la API: anon y una clienta con sesión reciben permission denied; el service role, CHAT_NO_DISPONIBLE con la tienda apagada", async () => {
    const args = { p_numero: null, p_token: null, p_auth_uid: ana.userId };
    for (const sb of [anonimo(), ana.sb]) {
      const r = await sb.rpc("mensajes_clienta", args);
      expect(r.error?.message ?? "").toMatch(/permission denied/i);
    }
    const r = await admin().rpc("mensajes_clienta", args);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toEqual({ ok: false, error: "CHAT_NO_DISPONIBLE" });
  }, 60_000);
});

/** Las nueve del personal (5.2, 14 a 22), en el orden de la tabla. */
const FUNCIONES_PERSONAL = [
  "public.bandeja_mensajes_panel(text,text,integer)",
  "public.conversacion_panel(uuid,bigint,bigint)",
  "public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)",
  "public.abrir_conversacion_panel(uuid,uuid)",
  "public.marcar_leida_panel(uuid,bigint)",
  "public.resolver_conversacion_panel(uuid)",
  "public.autorizar_foto_panel(uuid,text,integer)",
  "public.registrar_foto_panel(uuid,text,text)",
  "public.mensajes_de_pedido_panel(uuid,integer)",
];
const LECTURAS_PERSONAL = new Set([
  "public.bandeja_mensajes_panel(text,text,integer)",
  "public.conversacion_panel(uuid,bigint,bigint)",
  "public.mensajes_de_pedido_panel(uuid,integer)",
]);

describe.skipIf(!HAY_DB)("RLS · chat (0053): las nueve del personal y las internas (P1·T4)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    [jefa, aux, almacen, ana] = await Promise.all([
      crearAdmin(),
      crearAdmin("auxiliar"),
      crearAdmin("almacen"),
      crearUsuario(),
    ]);
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("authenticated las ejecuta (revisan el rol adentro); anon y el service role no; security definer y search_path vacío", async () => {
    expect(await atributos(FUNCIONES_PERSONAL)).toEqual(
      FUNCIONES_PERSONAL.map((firma) => ({
        firma,
        definer: true,
        vol: LECTURAS_PERSONAL.has(firma) ? "s" : "v",
        config: ['search_path=""'],
        anon: false,
        autenticada: true,
        servidor: false,
      })),
    );
  });

  it("las siete internas no las ejecuta nadie, ni el service role", async () => {
    const internas = [
      "public._mensajes_inmutables()",
      "public._chat_texto(text)",
      "public._chat_crear_conversacion(uuid,uuid)",
      "public._chat_conversacion_clienta(text,text,uuid,boolean)",
      "public._chat_fotos_vivas(uuid)",
      "public._chat_sin_leer_desde(uuid,text,bigint)",
      "public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)",
    ];
    const filas = await atributos(internas);
    expect(filas.map((f) => [f.firma, f.anon, f.autenticada, f.servidor])).toEqual(
      internas.map((firma) => [firma, false, false, false]),
    );
  });

  it("por la API: anon y el service role reciben permission denied; la clienta y el almacén, ROL_INSUFICIENTE; la administradora y la auxiliar leen", async () => {
    const args = { p_filtro: "todas", p_q: null, p_pagina: 1 };
    for (const sb of [anonimo(), admin()]) {
      const r = await sb.rpc("bandeja_mensajes_panel", args);
      expect(r.error?.message ?? "").toMatch(/permission denied/i);
    }
    for (const quien of [ana, almacen]) {
      const r = await quien.sb.rpc("bandeja_mensajes_panel", args);
      expect(r.error?.message ?? "").toMatch(/ROL_INSUFICIENTE/);
    }
    for (const quien of [jefa, aux]) {
      const r = await quien.sb.rpc("bandeja_mensajes_panel", args);
      expect(r.error, r.error?.message).toBeNull();
      expect(r.data).toEqual({ total: expect.any(Number), filas: expect.any(Array) });
    }
  }, 60_000);
});

describe.skipIf(!HAY_DB)("RLS · chat (0053): fotos_mensajes_por_borrar (P2·T1)", () => {
  let jefa: UsuarioPrueba;
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    [jefa, ana] = await Promise.all([crearAdmin(), crearUsuario()]);
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("solo el service role la ejecuta: ni anon, ni una clienta con sesión, ni la administradora", async () => {
    for (const [quien, sb] of [
      ["anon", anonimo()],
      ["clienta", ana.sb],
      ["administradora", jefa.sb],
    ] as const) {
      const { data, error } = await sb.rpc("fotos_mensajes_por_borrar", { p_tope: 10 });
      expect(error?.message ?? "", quien).toMatch(/permission denied for function fotos_mensajes_por_borrar/);
      expect(data, quien).toBeNull();
    }
    const { data, error } = await admin().rpc("fotos_mensajes_por_borrar", { p_tope: 1_000_000 });
    expect(error).toBeNull();
    expect(data).toEqual({ rutas: expect.any(Array), alerta: null });
  });
});
