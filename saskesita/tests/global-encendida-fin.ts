/**
 * B7 T2 · globalTeardown de Playwright con `TIENDA_ENCENDIDA=1`: corre `0036_desactivar.sql`,
 * regresa las claves que tocó tests/global-encendida.ts (y borra las que no existían), borra
 * `node_modules/.cache/suite-encendida.json` e invalida `config` y `legales`. La base local queda apagada.
 */
import type { FullConfig } from "@playwright/test";
import { servidorDe } from "./global-encendida";
import { revalidarConfig } from "./helpers/encendido";
import { apagarSuite } from "./helpers/suite-encendida";

export default async function globalTeardown(config: FullConfig): Promise<void> {
  const base = servidorDe(config);
  await apagarSuite({ revalidar: () => revalidarConfig(base) });
}
