/**
 * Enciende y apaga la fase 3 en la base LOCAL para los e2e `*.encendido.spec.ts`.
 * Guarda los valores previos de las claves que toca y los regresa tal cual: con la tienda
 * ya encendida (la pasada `TIENDA_ENCENDIDA=1`, tests/global-encendida.ts) `apagarTienda()`
 * la deja encendida, no la apaga a la fuerza. Cada `apagarTienda()` regresa lo de su
 * `encenderTienda()`, aunque vayan anidados (B7 T2).
 * Solo cambia la configuración: los permisos reales del activar (§1.3-15) los pone la
 * pasada `TIENDA_ENCENDIDA=1` con `0036_activar.sql`.
 * Después de cada cambio invalida la etiqueta `config` del servidor con la
 * ruta de 3f (`/api/cron/revalidar-config`, Bearer CRON_SECRET).
 *
 * OJO: mientras está encendida, crear_pedido exige las casillas en TODO pedido.
 * Por eso el proyecto corre solo (`--workers 1`) y nunca junto a otras suites.
 */
import { test } from "@playwright/test";
import { Client } from "pg";
import { DB_URL } from "./limpieza";

const CLAVES = ["pedido_confiable", "proveedor", "tiempos_entrega", "tarifas_envio_desde_4", "avisos"];

export const PROVEEDOR_PRUEBA = {
  nombre_comercial: "Saskesita QA",
  tipo_persona: "fisica",
  titular_o_razon_social: "Persona de Prueba QA",
  rfc: "XAXX010101000",
  domicilio: { calle: "Av. Prueba", numero: "1", colonia: "Centro", cp: "39300", municipio: "Acapulco de Juárez", estado: "Guerrero" },
  telefono: "7440000000",
  correo: "qa-tienda@saskesita.test",
};

const VALORES: Record<string, unknown> = {
  pedido_confiable: { activo: true, activado_en: new Date().toISOString() },
  proveedor: PROVEEDOR_PRUEBA,
  tiempos_entrega: {
    paqueteria: { estafeta: { min: 3, max: 5 }, fedex: { min: 2, max: 4 }, correos: { min: 10, max: 20 } },
    acapulco: "de 1 a 3 días hábiles",
  },
  tarifas_envio_desde_4: { estafeta: 260, fedex: 320, correos: 150 },
  // Con la tienda encendida los avisos se encolan de verdad: la bandeja queda en
  // pausa (3f: tomar_avisos no toma nada) para que el after(procesarAvisos) de
  // crearPedidoAction no mande correos reales por Resend a direcciones de prueba.
  avisos: { pausado: true, correos_tienda: [] },
};

/** Un respaldo por cada `encenderTienda()` sin su `apagarTienda()` (el último, arriba). */
const respaldos: { clave: string; valor: unknown }[][] = [];

async function conPg<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/** El servidor de la suite (`use.baseURL` del proyecto), que no siempre es :3000. */
const servidor = () => test.info().project.use.baseURL ?? "http://localhost:3000";

/**
 * Invalida las etiquetas `config` y `legales` del servidor de la suite (tras tocar
 * `configuracion` o `terminos_versiones` por SQL).
 * `base`: fuera de una prueba (globalSetup) no hay `test.info()`; se pasa el servidor.
 */
export async function revalidarConfig(base: string = servidor()): Promise<void> {
  const r = await fetch(`${base}/api/cron/revalidar-config`, {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  });
  if (!r.ok) throw new Error(`revalidar-config respondió ${r.status}`);
  // `revalidateTag` solo marca la caché en memoria: la copia en disco
  // (.next/cache/fetch-cache) sigue vigente y un servidor nuevo la serviría
  // (tienda encendida para las demás suites). Una lectura la regraba al día.
  // La ruta también invalida «legales» (B7 T2): los documentos legales y los Términos
  // vigentes se regraban leyendo sus páginas; si no, tras una pasada encendida el
  // servidor de la siguiente seguía publicando el Aviso de privacidad de prueba.
  for (const ruta of ["/checkout", "/legal/aviso-privacidad", "/legal/terminos"]) {
    await fetch(`${base}${ruta}`);
  }
}

/** `revalidar`: por omisión `revalidarConfig()`; en Vitest no hay servidor que invalidar. */
type Opciones = { revalidar?: () => Promise<void> };

export async function encenderTienda({ revalidar = revalidarConfig }: Opciones = {}): Promise<void> {
  await conPg(async (c) => {
    respaldos.push(
      (
        await c.query<{ clave: string; valor: unknown }>(
          "select clave, valor from public.configuracion where clave = any($1)",
          [CLAVES],
        )
      ).rows,
    );
    for (const [clave, valor] of Object.entries(VALORES)) {
      await c.query("update public.configuracion set valor = $2::jsonb where clave = $1", [clave, JSON.stringify(valor)]);
    }
  });
  await revalidar();
}

export async function apagarTienda({ revalidar = revalidarConfig }: Opciones = {}): Promise<void> {
  const previos = respaldos.at(-1);
  if (!previos) return;
  await conPg(async (c) => {
    for (const { clave, valor } of previos) {
      await c.query("update public.configuracion set valor = $2::jsonb where clave = $1", [clave, JSON.stringify(valor)]);
    }
  });
  respaldos.pop();
  await revalidar();
}
