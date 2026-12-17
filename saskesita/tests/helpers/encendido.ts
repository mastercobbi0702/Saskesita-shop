/**
 * Enciende y apaga la fase 3 en la base LOCAL para los e2e `*.encendido.spec.ts`.
 * Guarda los valores previos de las claves que toca y los regresa tal cual.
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

let respaldo: { clave: string; valor: unknown }[] | null = null;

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

/** Invalida la etiqueta `config` del servidor de la suite (tras tocar `configuracion` por SQL). */
export async function revalidarConfig(): Promise<void> {
  const r = await fetch(`${servidor()}/api/cron/revalidar-config`, {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  });
  if (!r.ok) throw new Error(`revalidar-config respondió ${r.status}`);
  // `revalidateTag` solo marca la caché en memoria: la copia en disco
  // (.next/cache/fetch-cache) sigue vigente y un servidor nuevo la serviría
  // (tienda encendida para las demás suites). Una lectura la regraba al día.
  await fetch(`${servidor()}/checkout`);
}

export async function encenderTienda(): Promise<void> {
  await conPg(async (c) => {
    respaldo = (
      await c.query<{ clave: string; valor: unknown }>(
        "select clave, valor from public.configuracion where clave = any($1)",
        [CLAVES],
      )
    ).rows;
    for (const [clave, valor] of Object.entries(VALORES)) {
      await c.query("update public.configuracion set valor = $2::jsonb where clave = $1", [clave, JSON.stringify(valor)]);
    }
  });
  await revalidarConfig();
}

export async function apagarTienda(): Promise<void> {
  if (!respaldo) return;
  const previos = respaldo;
  await conPg(async (c) => {
    for (const { clave, valor } of previos) {
      await c.query("update public.configuracion set valor = $2::jsonb where clave = $1", [clave, JSON.stringify(valor)]);
    }
  });
  respaldo = null;
  await revalidarConfig();
}
