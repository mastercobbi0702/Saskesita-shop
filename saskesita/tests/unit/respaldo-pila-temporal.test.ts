/**
 * Parte 3 · el blanco de scripts/respaldo/pila-temporal.sh. La CLI de Supabase (3.5.0) toma
 * SUPABASE_PROJECT_ID antes que el config.toml: con esa variable puesta en el ambiente, «bajar»
 * apagaría y borraría OTRA pila (la de la tienda web o la de otro proyecto). Se prueba con un
 * `supabase` falso en el PATH que solo anota cómo lo llamaron: no levanta ni apaga nada real.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../../../scripts/respaldo/pila-temporal.sh", import.meta.url));
const TOML = fileURLToPath(new URL("../../../scripts/respaldo/pila-restaurar.toml", import.meta.url));
/** Un `supabase` que anota sus argumentos y si vio SUPABASE_PROJECT_ID; `status` responde como la pila temporal. */
const FALSO = `#!/bin/bash
echo "$* | SUPABASE_PROJECT_ID=\${SUPABASE_PROJECT_ID-<sin>}" >>"$REGISTRO"
if [ "$1" = status ]; then
  printf '%s\\n' 'API_URL="http://127.0.0.1:54341"' 'SERVICE_ROLE_KEY="clave-falsa-de-prueba"'
fi
exit 0
`;
/** «levantar» se niega si 54341 o 54342 ya están ocupados (p. ej. una pila temporal real prendida). */
const puertosLibres = spawnSync("bash", [
  "-c",
  'for p in 54341 54342; do if (exec 3<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null; then exit 1; fi; done',
]).status === 0;

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pila-falsa-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin", "supabase"), FALSO);
  chmodSync(join(dir, "bin", "supabase"), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function correr(...args: string[]) {
  return spawnSync("bash", [SCRIPT, ...args], {
    env: {
      ...process.env,
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
      REGISTRO: join(dir, "registro.txt"),
      SUPABASE_PROJECT_ID: "otro-proyecto",
    },
    encoding: "utf8",
  });
}

const llamadas = () => readFileSync(join(dir, "registro.txt"), "utf8").trim().split("\n");

describe("Unit · blanco de la pila temporal (scripts/respaldo/pila-temporal.sh)", () => {
  it("«bajar» detiene saskesita-restaurar por su project_id aunque SUPABASE_PROJECT_ID apunte a otra pila", () => {
    const pila = join(dir, "pila");
    mkdirSync(join(pila, "supabase"), { recursive: true });
    writeFileSync(join(pila, "supabase", "config.toml"), readFileSync(TOML));
    const r = correr("bajar", pila);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Pila temporal detenida y sus datos borrados.");
    expect(llamadas()).toEqual(["stop --project-id saskesita-restaurar --no-backup | SUPABASE_PROJECT_ID=<sin>"]);
  });

  it.skipIf(!puertosLibres)("«levantar» no le pasa SUPABASE_PROJECT_ID a la CLI: la pila sale con el project_id del toml", () => {
    const pila = join(dir, "pila");
    const r = correr("levantar", pila);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(join(pila, "supabase", "config.toml"), "utf8")).toContain('project_id = "saskesita-restaurar"');
    const l = llamadas();
    expect(l).toHaveLength(2);
    expect(l[0].startsWith(`start --workdir ${pila} -x `), l[0]).toBe(true);
    expect(l[0]).toMatch(/ \| SUPABASE_PROJECT_ID=<sin>$/);
    expect(l[1]).toBe(`status --workdir ${pila} -o env | SUPABASE_PROJECT_ID=<sin>`);
  });

  it.skipIf(!puertosLibres)("«levantar» deja pila.env con permisos 600: la clave de la pila y los datos de su base", () => {
    const pila = join(dir, "pila");
    const r = correr("levantar", pila);
    expect(r.status, r.stderr).toBe(0);
    expect((statSync(join(pila, "pila.env")).mode & 0o777).toString(8)).toBe("600");
    expect(readFileSync(join(pila, "pila.env"), "utf8").split("\n")).toEqual([
      "RESTAURAR_URL=http://127.0.0.1:54341",
      "RESTAURAR_KEY=clave-falsa-de-prueba",
      "PGHOST=127.0.0.1",
      "PGPORT=54342",
      "PGUSER=postgres",
      "PGPASSWORD=postgres",
      "PGDATABASE=postgres",
      "PGSSLMODE=disable",
      "",
    ]);
  });
});
