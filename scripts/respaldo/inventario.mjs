#!/usr/bin/env node
/**
 * Respaldo diario (Parte 3) · inventario del volcado. Sin dependencias.
 * Lee los .sql de `supabase db dump` y NUNCA imprime datos: solo nombres de tablas y cifras
 * (los registros de GitHub Actions son públicos).
 *
 *   node inventario.mjs armar CARPETA NOMBRE        escribe CARPETA/manifiesto.json
 *   node inventario.mjs filtrar DATA_SQL SALIDA     copia DATA_SQL sin los COPY vacíos
 *   node inventario.mjs columnas DATA_SQL           SQL que revisa, en el catálogo del destino, las
 *                                                   columnas de auth y storage que el respaldo llena
 *   node inventario.mjs conteos MANIFIESTO          SQL que cuenta las filas de cada tabla
 *   node inventario.mjs comparar MANIFIESTO CONTEOS compara (CONTEOS: «tabla|filas» por renglón)
 *   node inventario.mjs cron MANIFIESTO TAREAS      compara las tareas de pg_cron del destino (TAREAS:
 *                                                   «nombre|t|f» por renglón) con las del inventario
 *   node inventario.mjs activar MANIFIESTO          SQL que vuelve a activar las tareas de pg_cron que el
 *                                                   respaldo traía activas (las demás siguen pausadas)
 *   node inventario.mjs vault MANIFIESTO            los secretos de Vault que hay que crear a mano
 *                                                   (solo nombres y de dónde sale cada valor)
 *   node inventario.mjs campo MANIFIESTO a.b        imprime un campo del inventario
 *
 * Salidas: 0 bien; 1 error; 4 las filas o las tareas de pg_cron no cuadran con el inventario.
 */
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const NOMBRE = /^\d{4}-\d{2}-\d{2}-\d{4}$/;
const COPY = /^COPY "((?:[^"]|"")+)"\."((?:[^"]|"")+)"(?: \((.*)\))? FROM stdin;$/;
/** Esquemas cuyas tablas crea la plataforma (GoTrue y Storage), no el respaldo. */
const DE_PLATAFORMA = new Set(["auth", "storage"]);
/** Renglones de extras.sql (consulta-extras.sql): la tarea de pg_cron, citada con format('%L'), y el nombre de Vault. */
const CRON = /^select cron\.schedule\((E?)'((?:[^']|'')*)', /;
const CRON_PAUSADA = /^select cron\.alter_job\(job_id := \(select jobid from cron\.job where jobname = (E?)'((?:[^']|'')*)'\), active := false\);$/;
const VAULT = /^-- vault: (.*)$/;
/** De dónde sale el valor de cada secreto de Vault de la tienda (el respaldo nunca lo trae). */
const ORIGEN_VAULT = {
  saskesita_cron_secret: "el mismo valor que CRON_SECRET en Vercel (Settings → Environment Variables, Production)",
  saskesita_url_avisos: "la dirección de los avisos de la tienda web: https://<dominio de la tienda web>/api/avisos/procesar",
};

class Falla extends Error {
  constructor(mensaje, codigo = 1) {
    super(mensaje);
    this.codigo = codigo;
  }
}

const lit = (s) => `'${String(s).replaceAll("'", "''")}'`;
const ident = (s) => `"${String(s).replaceAll('"', '""')}"`;
const ordenar = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));

/** El nombre de la tarea de un renglón «select cron.schedule('nombre', …);» o, con PAUSADA, del
 *  «select cron.alter_job(… jobname = 'nombre'), active := false);» de una tarea pausada (o null). */
function nombreCron(renglon, patron = CRON) {
  const m = patron.exec(renglon);
  if (!m) return null;
  const n = m[2].replaceAll("''", "'");
  return m[1] ? n.replaceAll("\\\\", "\\") : n;
}

function leer(ruta, que) {
  if (!existsSync(ruta)) throw new Falla(`falta ${que}`);
  return readFileSync(ruta, "utf8");
}

/**
 * Los COPY de un volcado, en orden: { tabla: "esquema.nombre", esquema, nombre, columnas, filas,
 * inicio, fin } (inicio y fin: renglón del COPY y de su «\.»). Dentro de un bloque cada renglón es
 * una fila (COPY escapa los saltos de línea como \n), así que un dato que parezca un COPY nunca
 * abre otro bloque.
 */
function bloquesCopy(texto) {
  const ls = texto.split("\n");
  const bloques = [];
  for (let i = 0; i < ls.length; i++) {
    const m = COPY.exec(ls[i]);
    if (!m) continue;
    const esquema = m[1].replaceAll('""', '"');
    const nombre = m[2].replaceAll('""', '"');
    const columnas = m[3] ? m[3].split(", ").map((c) => c.replace(/^"|"$/g, "").replaceAll('""', '"')) : [];
    let j = i + 1;
    while (j < ls.length && ls[j] !== "\\.") j++;
    if (j >= ls.length) throw new Falla(`el COPY de ${esquema}.${nombre} no termina (falta «\\.»): el volcado está cortado`);
    bloques.push({ tabla: `${esquema}.${nombre}`, esquema, nombre, columnas, filas: j - i - 1, inicio: i, fin: j });
    i = j;
  }
  return bloques;
}

function leerManifiesto(ruta) {
  let m;
  try {
    m = JSON.parse(leer(ruta, "el inventario (manifiesto.json)"));
  } catch (e) {
    if (e instanceof Falla) throw e;
    throw new Falla("el inventario no es un JSON válido");
  }
  if (m?.formato !== 1 || typeof m.tablas !== "object" || typeof m.archivos !== "object") {
    throw new Falla("el inventario no tiene el formato 1");
  }
  return m;
}

function armar(carpeta, nombre) {
  if (!carpeta || !NOMBRE.test(nombre ?? "")) throw new Falla(`el nombre «${nombre ?? ""}» no es AAAA-MM-DD-HHMM`);
  const ruta = (f) => join(carpeta, f);
  leer(ruta("roles.sql"), "roles.sql en la carpeta");
  const schema = leer(ruta("schema.sql"), "schema.sql en la carpeta");
  const data = leer(ruta("data.sql"), "data.sql en la carpeta");
  const extras = leer(ruta("extras.sql"), "extras.sql en la carpeta");
  let archivos;
  try {
    archivos = JSON.parse(leer(ruta("archivos.json"), "archivos.json en la carpeta")).archivos;
  } catch (e) {
    if (e instanceof Falla) throw e;
    throw new Falla("archivos.json no es un JSON válido");
  }
  if (!archivos || typeof archivos !== "object") throw new Falla("archivos.json no trae «archivos»");
  // version_esquema() es una función (0036): su número está en el esquema, no en los datos.
  const v = /FUNCTION "public"\."version_esquema"\(\)[\s\S]*?\$\$\s*select\s+(\d+)\s*;?\s*\$\$/i.exec(schema);
  if (!v) throw new Falla("no encontré public.version_esquema() en schema.sql");
  const ultima = existsSync(ruta("ultima-migracion.txt"))
    ? readFileSync(ruta("ultima-migracion.txt"), "utf8").trim() || null
    : null;
  const tablas = {};
  for (const b of bloquesCopy(data)) tablas[b.tabla] = (tablas[b.tabla] ?? 0) + b.filas;
  const renglones = extras.split("\n");
  const manifiesto = {
    formato: 1,
    nombre,
    fecha: new Date().toISOString(),
    version_esquema: Number(v[1]),
    ultima_migracion: ultima,
    bytes: Object.fromEntries(["roles.sql", "schema.sql", "extras.sql", "data.sql"].map((f) => [f, statSync(ruta(f)).size])),
    extras: {
      politicas: renglones.filter((l) => /^create policy /i.test(l)).length,
      disparadores: renglones.filter((l) => /^CREATE (CONSTRAINT )?TRIGGER /.test(l)).length,
      cron: renglones.map((l) => nombreCron(l)).filter((n) => n !== null).sort(),
      cron_pausadas: renglones.map((l) => nombreCron(l, CRON_PAUSADA)).filter((n) => n !== null).sort(),
      vault: renglones.flatMap((l) => VAULT.exec(l)?.[1] ?? []).sort(),
    },
    tablas: ordenar(tablas),
    archivos: ordenar(archivos),
  };
  writeFileSync(ruta("manifiesto.json"), JSON.stringify(manifiesto, null, 1));
  const filas = Object.values(tablas).reduce((a, n) => a + n, 0);
  const bytesArchivos = Object.values(archivos).reduce((a, x) => a + (Number(x?.bytes) || 0), 0);
  console.log(
    `Inventario ${nombre}: ${Object.keys(tablas).length} tablas y ${filas} filas; ` +
      `${manifiesto.extras.politicas} políticas y ${manifiesto.extras.disparadores} disparadores de auth y storage; ` +
      `${Object.keys(archivos).length} archivos (${bytesArchivos} bytes); ` +
      `version_esquema ${manifiesto.version_esquema}; última migración ${ultima ?? "?"}.`,
  );
}

function filtrar(entrada, salida) {
  if (!entrada || !salida) throw new Falla("uso: inventario.mjs filtrar DATA_SQL SALIDA");
  const texto = leer(entrada, "el data.sql");
  const quitar = new Set();
  let n = 0;
  for (const b of bloquesCopy(texto)) {
    if (b.filas > 0) continue;
    for (let i = b.inicio; i <= b.fin; i++) quitar.add(i);
    n++;
  }
  writeFileSync(salida, texto.split("\n").filter((_, i) => !quitar.has(i)).join("\n"));
  console.log(`Datos: quité ${n} bloques COPY vacíos (no traen filas).`);
}

function columnas(entrada) {
  if (!entrada) throw new Falla("uso: inventario.mjs columnas DATA_SQL");
  const valores = [];
  for (const b of bloquesCopy(leer(entrada, "el data.sql"))) {
    if (!DE_PLATAFORMA.has(b.esquema) || b.filas === 0) continue;
    for (const c of b.columnas) valores.push(`(${lit(b.esquema)}, ${lit(b.nombre)}, ${lit(c)})`);
  }
  if (!valores.length) {
    console.log("select 1 where false;");
    return;
  }
  console.log(`do $columnas$
declare faltan text;
begin
  select string_agg(format('%s.%s(%s)', v.e, v.t, v.c), ', ' order by v.e, v.t, v.c) into faltan
    from (values
      ${valores.join(",\n      ")}
    ) as v(e, t, c)
   where not exists (
     select 1
       from pg_catalog.pg_attribute a
       join pg_catalog.pg_class r on r.oid = a.attrelid
       join pg_catalog.pg_namespace n on n.oid = r.relnamespace
      where n.nspname = v.e and r.relname = v.t and a.attname = v.c and a.attnum > 0 and not a.attisdropped);
  if faltan is not null then
    raise exception 'RESTAURAR_COLUMNAS_FALTAN: %', left(faltan, 600);
  end if;
end $columnas$;`);
}

function conteos(manifiesto) {
  const m = leerManifiesto(manifiesto);
  const partes = Object.keys(m.tablas).map((t) => {
    const i = t.indexOf(".");
    const id = `${ident(t.slice(0, i))}.${ident(t.slice(i + 1))}`;
    return (
      `select ${lit(t)} as tabla, case when to_regclass(${lit(id)}) is null then -1 ` +
      `else (xpath('/row/c/text()', query_to_xml(${lit(`select count(*) as c from ${id}`)}, false, true, '')))[1]::text::bigint end as filas`
    );
  });
  console.log(partes.length ? `${partes.join("\nunion all\n")}\norder by 1;` : "select '' as tabla, 0 as filas where false;");
}

function comparar(manifiesto, archivo) {
  const m = leerManifiesto(manifiesto);
  const reales = new Map();
  for (const l of leer(archivo ?? "", "el archivo de conteos").split("\n")) {
    if (!l.trim()) continue;
    const i = l.lastIndexOf("|");
    reales.set(l.slice(0, i), Number(l.slice(i + 1)));
  }
  const malas = [];
  let filas = 0;
  for (const [t, n] of Object.entries(m.tablas)) {
    filas += n;
    const r = reales.get(t);
    if (n === 0 && (r === -1 || r === 0)) continue; // una tabla vacía que el destino no tiene no pierde nada
    if (r === undefined || r === -1) malas.push(`  ✗ ${t}: inventario ${n}, restaurada sin la tabla`);
    else if (r !== n) malas.push(`  ✗ ${t}: inventario ${n}, restaurada ${r}`);
  }
  const total = Object.keys(m.tablas).length;
  if (malas.length) {
    console.log(`Filas por tabla: ${malas.length} de ${total} tablas no cuadran con el inventario:`);
    console.log(malas.join("\n"));
    throw new Falla("las filas no cuadran con el inventario", 4);
  }
  console.log(`Filas por tabla: ${total} tablas y ${filas} filas, iguales al inventario.`);
}

function cron(manifiesto, archivo) {
  const m = leerManifiesto(manifiesto);
  const esperadas = m.extras?.cron;
  if (!Array.isArray(esperadas)) throw new Falla("el inventario no trae «extras.cron»");
  const reales = new Map();
  for (const l of leer(archivo ?? "", "el archivo de tareas").split("\n")) {
    if (!l.trim()) continue;
    const i = l.lastIndexOf("|");
    reales.set(l.slice(0, i), l.slice(i + 1) === "t");
  }
  const malas = [
    ...esperadas.filter((n) => !reales.has(n)).map((n) => `  ✗ falta la tarea ${n}`),
    ...[...reales.keys()].filter((n) => !esperadas.includes(n)).map((n) => `  ✗ sobra la tarea ${n}`),
  ];
  if (malas.length) {
    console.log(`pg_cron: las tareas no cuadran con el inventario (inventario ${esperadas.length}, restauradas ${reales.size}):`);
    console.log(malas.join("\n"));
    throw new Falla("las tareas de pg_cron no cuadran con el inventario", 4);
  }
  const activas = [...reales.values()].filter(Boolean).length;
  console.log(`pg_cron: ${reales.size} tareas restauradas, las mismas del inventario; ${activas} activas.`);
}

function activar(manifiesto) {
  const extras = leerManifiesto(manifiesto).extras;
  const todas = extras?.cron;
  const pausadas = extras?.cron_pausadas;
  if (!Array.isArray(todas) || !Array.isArray(pausadas)) {
    throw new Falla("el inventario no dice qué tareas de pg_cron venían pausadas («extras.cron_pausadas»)");
  }
  if (!todas.length) {
    console.log("select 'pg_cron: el respaldo no trae tareas; no hay nada que volver a activar.';");
    return;
  }
  const activas = `array[${todas.filter((n) => !pausadas.includes(n)).map(lit).join(", ")}]::text[]`;
  console.log(`do $activar$
begin
  perform cron.alter_job(j.jobid, active := true) from cron.job j where j.jobname = any (${activas});
  if exists (select 1 from cron.job j where j.active is distinct from coalesce(j.jobname = any (${activas}), false)) then
    raise exception 'RESTAURAR_CRON_ACTIVAS: las tareas activas no son las que el respaldo traía activas';
  end if;
end $activar$;
select format('pg_cron: volví a activar %s tareas, las que el respaldo traía activas; %s siguen pausadas, como venían.',
              count(*) filter (where active), count(*) filter (where not active))
  from cron.job;`);
}

function vault(manifiesto) {
  const nombres = leerManifiesto(manifiesto).extras?.vault;
  if (!Array.isArray(nombres)) throw new Falla("el inventario no trae «extras.vault»");
  if (!nombres.length) {
    console.log("Vault: el inventario no anota secretos de Vault; no hay que crear ninguno.");
    return;
  }
  console.log(
    `Vault: el respaldo trae solo los nombres de ${nombres.length} secretos, nunca sus valores. Créalos a mano en el ` +
      "SQL Editor del proyecto nuevo, uno por uno, con el valor en lugar de <valor> (y borra la consulta al terminar):",
  );
  for (const n of nombres) {
    const origen = Object.hasOwn(ORIGEN_VAULT, n) ? ORIGEN_VAULT[n] : "no sé de dónde sale: pregúntale a Claude antes de crearlo";
    console.log(`  select vault.create_secret('<valor>', ${lit(n)});`);
    console.log(`    <valor>: ${origen}.`);
  }
}

function campo(manifiesto, ruta) {
  let v = leerManifiesto(manifiesto);
  for (const k of (ruta ?? "").split(".")) v = v?.[k];
  if (v === undefined || v === null) throw new Falla(`el inventario no trae «${ruta ?? ""}»`);
  console.log(typeof v === "object" ? JSON.stringify(v) : String(v));
}

const ORDENES = { armar, filtrar, columnas, conteos, comparar, cron, activar, vault, campo };
const [orden, ...args] = process.argv.slice(2);
try {
  if (!Object.hasOwn(ORDENES, orden ?? "")) throw new Falla(`uso: inventario.mjs ${Object.keys(ORDENES).join("|")} …`);
  ORDENES[orden](...args);
} catch (e) {
  console.error(`inventario.mjs ${orden ?? ""}: ${e instanceof Falla ? e.message : `error inesperado (${e?.code ?? e?.name ?? "?"})`}`);
  process.exit(e instanceof Falla ? e.codigo : 1);
}
