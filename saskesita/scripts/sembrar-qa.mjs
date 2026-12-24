/**
 * Siembra las cuentas QA que necesitan los E2E de Playwright.
 *
 * Tras un `supabase db reset` la base queda con catálogo y roles, pero SIN
 * usuarios en Auth: `auth.setup.ts` inicia sesión por la UI con las
 * credenciales de `.env.test.local`, así que hay que crearlas o todos los
 * specs de `cliente`/`admin` fallan.
 *
 * Uso:  node scripts/sembrar-qa.mjs
 *
 * Siembra la clienta, la administradora y la auxiliar QA (H4: las E2E de «Pedidos» con su rol). Las
 * variables de la auxiliar son opcionales: sin `QA_AUXILIAR_EMAIL` es qa.auxiliar@saskesita.test y
 * sin `QA_AUXILIAR_PASSWORD` entra con la contraseña de la administradora QA, así que en local no
 * hace falta tocar `.env.test.local`. tests/auth.setup.ts usa los mismos valores.
 *
 * Lee `.env.local`, `.env.test.local` y el entorno; si una variable está en los dos, manda
 * el entorno (como en el resto de la suite). El CI nocturno no tiene los archivos: pone en
 * el entorno la pila local que levantó y las cuentas QA, con contraseñas al azar en cada
 * corrida (B7 T1). Solo siembra una Supabase local (127.0.0.1 o localhost).
 */
/* eslint-disable no-console -- es una herramienta de CLI: su salida por
   consola ES la interfaz (qué cuentas creó y con qué rol). */
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import WebSocket from "ws";

// `createClient` instancia un cliente Realtime, y en Node < 22 no existe el
// `WebSocket` global, así que revienta al construirse. No usamos Realtime aquí;
// basta exponer el de `ws` (mismo shim que `tests/helpers/setup-ws.ts`).
if (!globalThis.WebSocket) globalThis.WebSocket = WebSocket;

function leerEnv(archivo) {
  const out = {};
  try {
    for (const linea of readFileSync(archivo, "utf8").split("\n")) {
      const s = linea.trim();
      if (!s || s.startsWith("#")) continue;
      const i = s.indexOf("=");
      if (i === -1) continue;
      let v = s.slice(i + 1).trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      )
        v = v.slice(1, -1);
      out[s.slice(0, i).trim()] = v;
    }
  } catch {
    /* archivo ausente: se devuelve lo que haya */
  }
  return out;
}

// El entorno manda sobre los archivos, como en tests/helpers/entorno.ts y en process.loadEnvFile
// (playwright.config.ts): la contraseña que se siembra es la misma con la que entra el setup.
const local = { ...leerEnv(".env.local"), ...process.env };
const test = { ...leerEnv(".env.test.local"), ...process.env };
const faltan = [
  [local, "NEXT_PUBLIC_SUPABASE_URL"],
  [local, "SUPABASE_SERVICE_ROLE_KEY"],
  [test, "QA_CLIENTE_EMAIL"],
  [test, "QA_CLIENTE_PASSWORD"],
  [test, "QA_ADMIN_EMAIL"],
  [test, "QA_ADMIN_PASSWORD"],
]
  .filter(([fuente, nombre]) => !fuente[nombre])
  .map(([, nombre]) => nombre);
if (faltan.length) throw new Error(`Faltan ${faltan.join(", ")} (.env.local, .env.test.local o el entorno)`);
// Crea una administradora con contraseña conocida: solo en la Supabase local (una terminal con
// las claves de otro proyecto exportadas no debe sembrarlo).
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(local.NEXT_PUBLIC_SUPABASE_URL).hostname))
  throw new Error("sembrar-qa solo siembra la Supabase local (127.0.0.1 o localhost): revisa NEXT_PUBLIC_SUPABASE_URL");

const a = createClient(
  local.NEXT_PUBLIC_SUPABASE_URL,
  local.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } },
);

/** Crea (o actualiza) un usuario confirmado y devuelve su id. Idempotente. */
async function asegurarUsuario(email, password) {
  const { data, error } = await a.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (!error && data?.user) return data.user.id;

  const { data: lista } = await a.auth.admin.listUsers({ perPage: 1000 });
  const u = (lista?.users ?? []).find((x) => x.email === email);
  if (!u)
    throw new Error(`No se pudo crear ni encontrar ${email}: ${error?.message}`);
  await a.auth.admin.updateUserById(u.id, { password, email_confirm: true });
  return u.id;
}

await asegurarUsuario(test.QA_CLIENTE_EMAIL, test.QA_CLIENTE_PASSWORD);
console.log("cliente QA listo:", test.QA_CLIENTE_EMAIL);

const adminId = await asegurarUsuario(
  test.QA_ADMIN_EMAIL,
  test.QA_ADMIN_PASSWORD,
);
console.log("admin QA listo:", test.QA_ADMIN_EMAIL);

// `es_admin()` mira usuarios_admin: sin esta fila, /panel rebota al admin.
const { error } = await a.from("usuarios_admin").upsert(
  {
    auth_user_id: adminId,
    nombre: "QA Admin",
    email: test.QA_ADMIN_EMAIL,
    rol: "administradora",
    activo: true,
  },
  { onConflict: "auth_user_id" },
);
if (error) throw new Error(`usuarios_admin: ${error.message}`);
console.log("admin QA dado de alta en usuarios_admin ✅");

// H4: la auxiliar QA, con su fila de usuarios_admin con el rol auxiliar.
const auxiliarEmail = test.QA_AUXILIAR_EMAIL || "qa.auxiliar@saskesita.test";
const auxiliarId = await asegurarUsuario(auxiliarEmail, test.QA_AUXILIAR_PASSWORD || test.QA_ADMIN_PASSWORD);
const { error: errorAuxiliar } = await a.from("usuarios_admin").upsert(
  {
    auth_user_id: auxiliarId,
    nombre: "QA Auxiliar",
    email: auxiliarEmail,
    rol: "auxiliar",
    activo: true,
  },
  { onConflict: "auth_user_id" },
);
if (errorAuxiliar) throw new Error(`usuarios_admin (auxiliar): ${errorAuxiliar.message}`);
console.log("auxiliar QA lista:", auxiliarEmail);
