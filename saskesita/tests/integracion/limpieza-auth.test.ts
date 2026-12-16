/**
 * La limpieza por MARCA no deja factores ni sesiones huérfanos (B1 T0).
 *
 * `limpiarPorMarca` borra `auth.users` con `session_replication_role=replica`,
 * que apaga las cascadas: sin borrar a mano factores, retos, sesiones,
 * `refresh_tokens` y `mfa_amr_claims`, se quedan en la base para siempre.
 * De paso comprueba `enrolarTotp` contra el Auth local (TOTP encendido).
 *
 * Se SALTA si no hay credenciales (CI sin Docker).
 */
import { describe, expect, it } from "vitest";
import { Client } from "pg";
import { enrolarTotp } from "../helpers/acceso";
import { crearUsuario } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { DB_URL, limpiarPorMarca } from "../helpers/limpieza";

const HAY_DB = credencialesPresentes();

async function consulta<T extends object>(
  sql: string,
  params: unknown[],
): Promise<T[]> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    return (await c.query<T>(sql, params)).rows;
  } finally {
    await c.end();
  }
}

async function contar(desde: string, params: unknown[]): Promise<number> {
  const [fila] = await consulta<{ n: number }>(
    `select count(*)::int as n from ${desde}`,
    params,
  );
  return fila.n;
}

describe.skipIf(!HAY_DB)(
  "Integración · limpieza de factores y sesiones",
  () => {
    it("borra el factor TOTP, sus retos, las sesiones y sus tokens junto con la usuaria", async () => {
      const u = await crearUsuario();
      const { factorId } = await enrolarTotp(u);
      const sesiones = (
        await consulta<{ id: string }>(
          `select id from auth.sessions where user_id = $1`,
          [u.userId],
        )
      ).map((s) => s.id);

      // Antes: existe todo lo que la limpieza debe llevarse.
      expect(
        await contar(`auth.mfa_factors where id = $1 and status = 'verified'`, [
          factorId,
        ]),
      ).toBe(1);
      expect(
        await contar(`auth.mfa_challenges where factor_id = $1`, [factorId]),
      ).toBe(1);
      expect(sesiones.length).toBeGreaterThan(0);
      expect(
        await contar(`auth.refresh_tokens where user_id = $1`, [u.userId]),
      ).toBeGreaterThan(0);
      expect(
        await contar(`auth.mfa_amr_claims where session_id = any($1::uuid[])`, [
          sesiones,
        ]),
      ).toBeGreaterThan(0);

      await limpiarPorMarca();

      expect(await contar(`auth.users where id = $1`, [u.userId])).toBe(0);
      expect(
        await contar(`auth.mfa_challenges where factor_id = $1`, [factorId]),
      ).toBe(0);
      expect(
        await contar(`auth.mfa_factors where user_id = $1`, [u.userId]),
      ).toBe(0);
      expect(
        await contar(`auth.refresh_tokens where user_id = $1`, [u.userId]),
      ).toBe(0);
      expect(
        await contar(`auth.mfa_amr_claims where session_id = any($1::uuid[])`, [
          sesiones,
        ]),
      ).toBe(0);
      expect(await contar(`auth.sessions where user_id = $1`, [u.userId])).toBe(
        0,
      );
    });
  },
);
