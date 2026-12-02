/**
 * 3j · `faltantesProveedor` (TS) acepta exactamente lo mismo que
 * `_proveedor_completo` (0036 §A), la compuerta del encendido.
 * Solo lectura. Se SALTA sin Supabase local.
 */
import { describe, expect, it } from "vitest";
import { faltantesProveedor, leerProveedor } from "@/lib/config/fase3";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();

const BASE = {
  nombre_comercial: "Saskesita",
  tipo_persona: "fisica",
  titular_o_razon_social: "Ana María Pérez López",
  rfc: "PELA800101AB1",
  domicilio: {
    calle: "Av. Costera",
    numero: "100",
    colonia: "Centro",
    cp: "39300",
    municipio: "Acapulco de Juárez",
    estado: "Guerrero",
  },
  telefono: "744 123 4567",
  correo: "hola@saskesita.com.mx",
};

const CASOS: Record<string, unknown> = {
  completo: BASE,
  moral12: { ...BASE, tipo_persona: "moral", rfc: "ABC800101AB1" },
  rfcMinusculas: { ...BASE, rfc: " pela800101ab1 " },
  rfcConEnie: { ...BASE, rfc: "ÑAÑA800101AB1" },
  rfcCorto: { ...BASE, rfc: "PEL800101" },
  cp4: { ...BASE, domicilio: { ...BASE.domicilio, cp: "3930" } },
  cpConEspacio: { ...BASE, domicilio: { ...BASE.domicilio, cp: " 39300" } },
  telefonoConSignos: { ...BASE, telefono: "(744) 123-4567" },
  telefonoCorto: { ...BASE, telefono: "123" },
  correoMalo: { ...BASE, correo: "sin-arroba" },
  tipoMalo: { ...BASE, tipo_persona: "otra" },
  sinEstado: { ...BASE, domicilio: { ...BASE.domicilio, estado: "" } },
  nombreCorto: { ...BASE, nombre_comercial: "A" },
  titularCorto: { ...BASE, titular_o_razon_social: "Al" },
  vacio: {},
};

describe.skipIf(!HAY_DB)("proveedor: TS = _proveedor_completo (3j)", () => {
  it("coinciden en todos los casos", async () => {
    for (const [nombre, valor] of Object.entries(CASOS)) {
      const [{ ok }] = await consultaPg<{ ok: boolean }>("select public._proveedor_completo($1::jsonb) as ok", [
        JSON.stringify(valor),
      ]);
      expect(faltantesProveedor(leerProveedor(valor)).length === 0, nombre).toBe(ok);
    }
  });
});
