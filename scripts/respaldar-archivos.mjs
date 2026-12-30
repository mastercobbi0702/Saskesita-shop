#!/usr/bin/env node
/**
 * Respaldo diario (Parte 3) · archivos de los depósitos en el proyecto de respaldos.
 * Sucesor de respaldar-comprobantes.mjs (que se queda: lo usan los scripts de producción).
 *
 * Todo lo que escribe en el proyecto de respaldos va cifrado con GPG AES256 (BACKUP_PASS) y con
 * nombre .gpg, y pasa por subirAlRespaldo(). Solo imprime cifras y tamaños: nunca rutas de
 * archivos de clientas, URLs ni claves (los registros de GitHub Actions son públicos).
 *
 * Órdenes:
 *   archivos CARPETA            lista los 5 depósitos del origen; baja lo nuevo o cambiado (lo demás
 *                               lo toma del índice más reciente); sube cada contenido UNA vez como
 *                               archivos/<sha256>.gpg; escribe CARPETA/archivos.json
 *   comprobar MANIFIESTO        cada sha256 del inventario está en archivos/
 *   subir-base CARPETA NOMBRE   paquete.tar.gz.gpg → base/NOMBRE.tar.gz.gpg y manifiesto.json.gpg →
 *                               indices/NOMBRE.json.gpg (nunca pisa)
 *   bajar-base NOMBRE|ultimo CARPETA [--max-horas N]
 *                               baja un paquete a CARPETA/paquete.tar.gz.gpg (y CARPETA/nombre.txt)
 *   limpiar [--dias 90]         borra base/ e indices/ viejos y los archivos/ que ningún índice
 *                               vigente pide; el respaldo más reciente nunca se borra
 *   restaurar MANIFIESTO        sube los archivos del inventario al proyecto RESTAURAR_* (upsert)
 *                               y los lee de vuelta
 *   pulso                       una consulta mínima a la base del proyecto de respaldos
 *
 * Entorno: ORIGEN_URL y ORIGEN_KEY (producción); RESPALDO_URL, RESPALDO_KEY y RESPALDO_DEPOSITO
 * (por omisión «respaldos»); RESTAURAR_URL y RESTAURAR_KEY (destino de «restaurar»); BACKUP_PASS.
 * Solo en pruebas: PREFIJO (una carpeta de cada depósito) y AHORA (la hora actual, ISO).
 * Salidas: 0 bien; 1 error; 2 algunos archivos del origen no se pudieron bajar.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEPOSITOS = ["comprobantes", "reembolsos", "devoluciones", "productos", "mensajes"];
const DEPOSITO = process.env.RESPALDO_DEPOSITO || "respaldos";
const NOMBRE = /^\d{4}-\d{2}-\d{2}-\d{4}$/;

class Falla extends Error {
  constructor(mensaje, codigo = 1) {
    super(mensaje);
    this.codigo = codigo;
  }
}

function exigir(...nombres) {
  const faltan = nombres.filter((n) => !process.env[n]);
  if (faltan.length) throw new Falla(`faltan variables de entorno: ${faltan.join(", ")}`);
}

/** Quita de un texto las URLs y las claves del entorno. */
function tapar(texto) {
  let t = String(texto);
  for (const v of ["ORIGEN_URL", "RESPALDO_URL", "RESTAURAR_URL", "ORIGEN_KEY", "RESPALDO_KEY", "RESTAURAR_KEY", "BACKUP_PASS"]) {
    const valor = process.env[v];
    if (valor) t = t.replaceAll(valor, `<${v}>`);
  }
  return t.replace(/https?:\/\/[^\s"')]+/g, "<url>");
}

async function cliente(urlVar, keyVar) {
  exigir(urlVar, keyVar);
  if (typeof globalThis.WebSocket === "undefined") throw new Falla("hace falta Node 22 o más reciente");
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(process.env[urlVar], process.env[keyVar], {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const ordenar = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));

/** gpg simétrico; la frase va por el descriptor 3 (nunca como argumento ni por el entorno de gpg). */
function gpg(args, entrada) {
  exigir("BACKUP_PASS");
  return new Promise((resolve, reject) => {
    const p = spawn(
      "gpg",
      ["--batch", "--quiet", "--no-symkey-cache", "--pinentry-mode", "loopback", "--passphrase-fd", "3", ...args],
      { stdio: ["pipe", "pipe", "pipe", "pipe"] },
    );
    const salida = [];
    let error = "";
    p.stdout.on("data", (d) => salida.push(d));
    p.stderr.on("data", (d) => {
      error += d;
    });
    p.on("error", () => reject(new Falla("no encuentro gpg")));
    p.on("close", (codigo) =>
      codigo === 0
        ? resolve(Buffer.concat(salida))
        : reject(new Falla(`gpg falló (${error.trim().split("\n")[0] || `salida ${codigo}`})`)),
    );
    p.stdin.on("error", () => {});
    p.stdio[3].on("error", () => {});
    p.stdio[3].end(process.env.BACKUP_PASS);
    p.stdin.end(entrada);
  });
}
const cifrar = (buf) => gpg(["--symmetric", "--cipher-algo", "AES256", "--output", "-"], buf);
const descifrar = (buf) => gpg(["--decrypt"], buf);

/** Archivos de un depósito (recorre las carpetas): { ruta, bytes, tipo, huella }. */
async function listar(sb, deposito, prefijo = "") {
  const archivos = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await sb.storage
      .from(deposito)
      .list(prefijo, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Falla(`no pude listar el depósito «${deposito}» (${error.message})`);
    for (const e of data ?? []) {
      const ruta = prefijo ? `${prefijo}/${e.name}` : e.name;
      if (e.id === null) {
        archivos.push(...(await listar(sb, deposito, ruta)));
      } else {
        const m = e.metadata ?? {};
        archivos.push({
          ruta,
          bytes: Number(m.size) || 0,
          tipo: m.mimetype || "application/octet-stream",
          huella: `${m.eTag ?? ""}|${m.size ?? ""}|${e.updated_at ?? ""}`,
        });
      }
    }
    if ((data ?? []).length < 100) break;
  }
  return archivos;
}

/** Nombre → bytes de una carpeta (sin subcarpetas) del depósito de respaldos. */
async function listarCarpeta(sb, carpeta) {
  const hay = new Map();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage
      .from(DEPOSITO)
      .list(carpeta, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Falla(`no pude listar ${carpeta}/ en el respaldo (${error.message})`);
    for (const e of data ?? []) if (e.id !== null) hay.set(e.name, Number(e.metadata?.size) || 0);
    if ((data ?? []).length < 1000) break;
  }
  return hay;
}

/** Primera corrida: crea el depósito privado. Nunca usa uno público. */
async function asegurarDeposito(sb) {
  const { data, error } = await sb.storage.getBucket(DEPOSITO);
  if (error) {
    if (!/not found/i.test(error.message)) throw new Falla(`no pude revisar el depósito «${DEPOSITO}» (${error.message})`);
    const c = await sb.storage.createBucket(DEPOSITO, { public: false });
    if (c.error) throw new Falla(`no pude crear el depósito «${DEPOSITO}» (${c.error.message})`);
    console.log(`Creé el depósito privado «${DEPOSITO}» en el proyecto de respaldos.`);
    return;
  }
  if (data?.public) {
    throw new Falla(`el depósito «${DEPOSITO}» del proyecto de respaldos es público: ponlo privado en Supabase (Storage) antes de seguir`);
  }
}

/** El ÚNICO camino para escribir en el proyecto de respaldos: solo lo cifrado (.gpg) y sin pisar. */
async function subirAlRespaldo(sb, ruta, cifrado) {
  if (!ruta.endsWith(".gpg")) throw new Falla("solo se sube al respaldo lo cifrado (.gpg)");
  const { error } = await sb.storage.from(DEPOSITO).upload(ruta, cifrado, { contentType: "application/octet-stream", upsert: false });
  if (!error) return "subido";
  if (/already exists|duplicate/i.test(error.message)) return "ya_estaba";
  throw new Falla(`no pude subir al respaldo (${error.message})`);
}

async function bajar(sb, deposito, ruta) {
  const { data, error } = await sb.storage.from(deposito).download(ruta);
  if (error || !data) throw new Falla(`no pude bajar un archivo de «${deposito}» (${error?.message || "sin mensaje"})`);
  return Buffer.from(await data.arrayBuffer());
}

async function leerIndice(sb, archivo) {
  const claro = await descifrar(await bajar(sb, DEPOSITO, `indices/${archivo}`));
  try {
    return JSON.parse(claro.toString("utf8"));
  } catch {
    throw new Falla("un índice del respaldo no es un JSON válido");
  }
}

async function indiceMasReciente(sb) {
  const nombres = [...(await listarCarpeta(sb, "indices")).keys()]
    .filter((n) => NOMBRE.test(n.replace(/\.json\.gpg$/, "")) && n.endsWith(".json.gpg"))
    .sort();
  return nombres.length ? leerIndice(sb, nombres.at(-1)) : null;
}

function leerManifiesto(ruta) {
  let m;
  try {
    m = JSON.parse(readFileSync(ruta, "utf8"));
  } catch {
    throw new Falla("no pude leer el inventario (manifiesto.json)");
  }
  if (m?.formato !== 1 || typeof m.archivos !== "object" || typeof m.tablas !== "object") {
    throw new Falla("el inventario no tiene el formato 1");
  }
  return m;
}

async function archivos(carpeta) {
  if (!carpeta) throw new Falla("uso: respaldar-archivos.mjs archivos CARPETA");
  exigir("BACKUP_PASS");
  const origen = await cliente("ORIGEN_URL", "ORIGEN_KEY");
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  await asegurarDeposito(respaldo);
  const yaEnRespaldo = await listarCarpeta(respaldo, "archivos");
  const anterior = (await indiceMasReciente(respaldo))?.archivos ?? {};
  const inventario = {};
  let bajados = 0;
  let sinCambios = 0;
  let subidos = 0;
  let fallidos = 0;
  for (const dep of DEPOSITOS) {
    const { error } = await origen.storage.getBucket(dep);
    if (error) throw new Falla(`el depósito «${dep}» no existe en el origen (${error.message})`);
    const lista = await listar(origen, dep, process.env.PREFIJO || "");
    let bytes = 0;
    for (const a of lista) {
      const clave = `${dep}/${a.ruta}`;
      const previo = anterior[clave];
      let sha;
      if (previo && previo.huella === a.huella && yaEnRespaldo.has(`${previo.sha256}.gpg`)) {
        sha = previo.sha256;
        sinCambios++;
      } else {
        let buf;
        try {
          buf = await bajar(origen, dep, a.ruta);
        } catch (e) {
          fallidos++;
          console.error(`✗ un archivo de «${dep}» no se pudo bajar (${tapar(e.message)})`);
          continue;
        }
        sha = sha256(buf);
        bajados++;
        if (!yaEnRespaldo.has(`${sha}.gpg`)) {
          if ((await subirAlRespaldo(respaldo, `archivos/${sha}.gpg`, await cifrar(buf))) === "subido") subidos++;
          yaEnRespaldo.set(`${sha}.gpg`, buf.length);
        }
      }
      inventario[clave] = { sha256: sha, bytes: a.bytes, tipo: a.tipo, huella: a.huella };
      bytes += a.bytes;
    }
    console.log(`Depósito «${dep}»: ${lista.length} archivos, ${bytes} bytes.`);
  }
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, "archivos.json"), JSON.stringify({ archivos: ordenar(inventario) }, null, 1));
  console.log(
    `Archivos: ${Object.keys(inventario).length} en el inventario; bajados ${bajados}, sin cambios ${sinCambios}; subidos al respaldo ${subidos}.`,
  );
  if (fallidos) throw new Falla(`${fallidos} archivos no se pudieron bajar del origen; el inventario va sin ellos`, 2);
}

async function comprobar(manifiesto) {
  if (!manifiesto) throw new Falla("uso: respaldar-archivos.mjs comprobar MANIFIESTO");
  const m = leerManifiesto(manifiesto);
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  const hay = await listarCarpeta(respaldo, "archivos");
  const shas = new Set(Object.values(m.archivos).map((a) => a.sha256));
  const faltan = [...shas].filter((s) => !hay.has(`${s}.gpg`)).length;
  console.log(`Inventario: ${Object.keys(m.archivos).length} archivos (${shas.size} contenidos distintos); en el respaldo: ${shas.size - faltan}.`);
  if (faltan) throw new Falla(`faltan ${faltan} archivos del inventario en archivos/ del respaldo`);
}

/** Hora UTC (ms) de un nombre AAAA-MM-DD-HHMM. */
function fechaDeNombre(nombre) {
  const [, a, mes, d, h, mi] = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})$/.exec(nombre);
  return Date.UTC(Number(a), Number(mes) - 1, Number(d), Number(h), Number(mi));
}
function ahora() {
  if (!process.env.AHORA) return Date.now();
  const t = Date.parse(process.env.AHORA);
  // Con NaN el tope de horas no frenaría nada (horas > max sale falso).
  if (Number.isNaN(t)) throw new Falla("AHORA no es una fecha (AAAA-MM-DDTHH:MM:SSZ)");
  return t;
}

async function subirBase(carpeta, nombre) {
  if (!carpeta || !NOMBRE.test(nombre ?? "")) throw new Falla("uso: respaldar-archivos.mjs subir-base CARPETA AAAA-MM-DD-HHMM");
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  await asegurarDeposito(respaldo);
  const indice = readFileSync(join(carpeta, "manifiesto.json.gpg"));
  const paquete = readFileSync(join(carpeta, "paquete.tar.gz.gpg"));
  // Primero el índice: si el paquete no llegara, la limpieza no borraría archivos que ese paquete pide.
  if ((await subirAlRespaldo(respaldo, `indices/${nombre}.json.gpg`, indice)) === "ya_estaba") {
    throw new Falla(`ya había un paquete ${nombre} en el respaldo`);
  }
  if ((await subirAlRespaldo(respaldo, `base/${nombre}.tar.gz.gpg`, paquete)) === "ya_estaba") {
    throw new Falla(`ya había un paquete ${nombre} en el respaldo`);
  }
  console.log(`Subí el paquete ${nombre} (${paquete.length} bytes) y su índice (${indice.length} bytes).`);
}

async function bajarBase(cual, carpeta, ...resto) {
  if (!cual || !carpeta) throw new Falla("uso: respaldar-archivos.mjs bajar-base AAAA-MM-DD-HHMM|ultimo CARPETA [--max-horas N]");
  const i = resto.indexOf("--max-horas");
  const max = i >= 0 ? Number(resto[i + 1]) : null;
  if (i >= 0 && !(max > 0)) throw new Falla("--max-horas necesita un número de horas");
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  const nombres = [...(await listarCarpeta(respaldo, "base")).keys()]
    .filter((n) => n.endsWith(".tar.gz.gpg"))
    .map((n) => n.replace(/\.tar\.gz\.gpg$/, ""))
    .filter((n) => NOMBRE.test(n))
    .sort();
  if (!nombres.length) throw new Falla("el respaldo no tiene ningún paquete en base/");
  const nombre = cual === "ultimo" ? nombres.at(-1) : cual;
  if (!nombres.includes(nombre)) throw new Falla(`no hay un paquete ${NOMBRE.test(nombre) ? nombre : "con ese nombre"} en el respaldo`);
  const horas = (ahora() - fechaDeNombre(nombre)) / 3_600_000;
  if (max !== null && horas > max) {
    throw new Falla(
      `el respaldo más reciente (${nombre}) tiene ${horas.toFixed(1)} horas: más de ${max}. ` +
        "¿Falló el respaldo diario? Revisa sus corridas en GitHub (Actions → «Respaldo diario»)",
    );
  }
  const buf = await bajar(respaldo, DEPOSITO, `base/${nombre}.tar.gz.gpg`);
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, "paquete.tar.gz.gpg"), buf);
  writeFileSync(join(carpeta, "nombre.txt"), `${nombre}\n`);
  console.log(`Paquete ${nombre}: ${buf.length} bytes, de hace ${horas.toFixed(1)} horas.`);
}

/** El plan gratis pausa un proyecto sin actividad de base de datos en 7 días: una consulta mínima. */
async function pulso() {
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  const { error } = await respaldo.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (error) throw new Falla(`el proyecto de respaldos no respondió (${error.message})`);
  console.log("Pulso: el proyecto de respaldos respondió (cuenta como uso de su base).");
}

async function limpiar(...args) {
  const i = args.indexOf("--dias");
  const dias = i >= 0 ? Number(args[i + 1]) : 90;
  if (!(dias >= 1)) throw new Falla("--dias necesita un número de días");
  exigir("BACKUP_PASS");
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  const corte = ahora() - dias * 86_400_000;
  const nombreDe = (n) => n.replace(/\.(tar\.gz|json)\.gpg$/, "");
  const base = await listarCarpeta(respaldo, "base");
  const indices = await listarCarpeta(respaldo, "indices");
  const todos = [...new Set([...base.keys(), ...indices.keys()].map(nombreDe).filter((n) => NOMBRE.test(n)))].sort();
  const masNuevo = todos.at(-1);
  const viejos = new Set(todos.filter((n) => n !== masNuevo && fechaDeNombre(n) < corte));
  // Antes de borrar nada se leen TODOS los índices vigentes: si uno no abre, no se borra nada.
  const vigentes = [...indices.keys()].filter((n) => NOMBRE.test(nombreDe(n)) && !viejos.has(nombreDe(n)));
  const pedidos = new Set();
  for (const n of vigentes) {
    for (const a of Object.values((await leerIndice(respaldo, n))?.archivos ?? {})) pedidos.add(`${a.sha256}.gpg`);
  }
  const archivosHay = await listarCarpeta(respaldo, "archivos");
  const borrarArchivos = vigentes.length ? [...archivosHay.keys()].filter((n) => !pedidos.has(n)) : [];
  const borrarBase = [...base.keys()].filter((n) => viejos.has(nombreDe(n)));
  const borrarIndices = [...indices.keys()].filter((n) => viejos.has(nombreDe(n)));
  const rutas = [
    ...borrarBase.map((n) => `base/${n}`),
    ...borrarIndices.map((n) => `indices/${n}`),
    ...borrarArchivos.map((n) => `archivos/${n}`),
  ];
  for (let j = 0; j < rutas.length; j += 100) {
    const { error } = await respaldo.storage.from(DEPOSITO).remove(rutas.slice(j, j + 100));
    if (error) throw new Falla(`no pude borrar en el respaldo (${error.message})`);
  }
  const suma = (mapa, quitar) => [...mapa].filter(([n]) => !quitar.includes(n)).reduce((a, [, b]) => a + b, 0);
  const total = suma(base, borrarBase) + suma(indices, borrarIndices) + suma(archivosHay, borrarArchivos);
  console.log(
    `Limpieza: borré ${borrarBase.length} paquetes y ${borrarIndices.length} índices de más de ${dias} días, ` +
      `y ${borrarArchivos.length} archivos que ya no pide ningún índice. ` +
      `Quedan ${base.size - borrarBase.length} paquetes, ${archivosHay.size - borrarArchivos.length} archivos y ${total} bytes.`,
  );
  if (total > 800 * 1024 * 1024) {
    const prefijo = process.env.GITHUB_ACTIONS === "true" ? "::warning::" : "AVISO: ";
    console.log(`${prefijo}el proyecto de respaldos ya usa ${Math.round(total / 1048576)} MiB de 1 GiB del plan gratis. Avísale a Claude.`);
  }
}

async function restaurar(manifiesto) {
  if (!manifiesto) throw new Falla("uso: respaldar-archivos.mjs restaurar MANIFIESTO");
  const m = leerManifiesto(manifiesto);
  exigir("BACKUP_PASS", "RESTAURAR_URL", "RESTAURAR_KEY");
  if (process.env.RESTAURAR_URL === process.env.RESPALDO_URL) {
    throw new Falla("el destino de la restauración es el proyecto de respaldos: ahí no se restaura");
  }
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  // El destino de una restauración (un proyecto nuevo o la pila temporal), nunca el respaldo.
  const objetivo = await cliente("RESTAURAR_URL", "RESTAURAR_KEY");
  const porSha = new Map();
  for (const [clave, a] of Object.entries(m.archivos)) {
    const i = clave.indexOf("/");
    if (i < 1) throw new Falla("el inventario trae un archivo sin depósito");
    if (!porSha.has(a.sha256)) porSha.set(a.sha256, []);
    porSha.get(a.sha256).push({ deposito: clave.slice(0, i), ruta: clave.slice(i + 1), tipo: a.tipo || "application/octet-stream" });
  }
  for (const dep of new Set([...porSha.values()].flat().map((x) => x.deposito))) {
    const { error } = await objetivo.storage.getBucket(dep);
    if (error) {
      // Solo «no existe» manda a restaurar la base; una clave mal pegada o una falla de red se dicen tal cual.
      if (!/not found/i.test(error.message)) throw new Falla(`no pude revisar el depósito «${dep}» del destino (${error.message})`);
      throw new Falla(`el depósito «${dep}» no existe en el destino: restaura primero la base (trae storage.buckets)`);
    }
  }
  let restaurados = 0;
  let bytes = 0;
  let leidos = 0;
  for (const [sha, items] of porSha) {
    const buf = await descifrar(await bajar(respaldo, DEPOSITO, `archivos/${sha}.gpg`));
    if (sha256(buf) !== sha) throw new Falla("un archivo del respaldo no coincide con su sha256 al descifrarlo");
    for (const x of items) {
      // upsert: la fila de storage.objects ya llegó con la base; sin upsert la subida dice «ya existe».
      const { error } = await objetivo.storage.from(x.deposito).upload(x.ruta, buf, { contentType: x.tipo, upsert: true });
      if (error) throw new Falla(`no pude subir un archivo a «${x.deposito}» del destino (${error.message})`);
      restaurados++;
      bytes += buf.length;
    }
  }
  for (const [sha, items] of porSha) {
    for (const x of items) {
      if (sha256(await bajar(objetivo, x.deposito, x.ruta)) !== sha) {
        throw new Falla(`un archivo de «${x.deposito}» no se lee igual en el destino`);
      }
      leidos++;
    }
  }
  console.log(
    `Archivos: ${restaurados} del inventario (${porSha.size} contenidos distintos, ${bytes} bytes) restaurados; ${leidos} leídos de vuelta con su sha256.`,
  );
}

// ── Órdenes disponibles ──
const ORDENES = {
  archivos,
  comprobar,
  "subir-base": subirBase,
  "bajar-base": bajarBase,
  pulso,
  limpiar,
  restaurar,
};

const [orden, ...args] = process.argv.slice(2);
try {
  if (!Object.hasOwn(ORDENES, orden ?? "")) throw new Falla(`uso: respaldar-archivos.mjs ${Object.keys(ORDENES).join("|")} …`);
  await ORDENES[orden](...args);
} catch (e) {
  const mensaje = e instanceof Falla ? e.message : `error inesperado (${e?.message ?? e})`;
  console.error(`respaldar-archivos.mjs ${orden ?? ""}: ${tapar(mensaje)}`);
  process.exit(e instanceof Falla ? e.codigo : 1);
}
