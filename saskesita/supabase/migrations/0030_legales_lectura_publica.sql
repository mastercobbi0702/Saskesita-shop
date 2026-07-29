-- C-033: lectura de textos legales con MÍNIMO PRIVILEGIO.
--
-- Los documentos legales editables (claves `legal_terminos`,
-- `legal_aviso_privacidad`, `legal_devoluciones`) se muestran en páginas
-- PÚBLICAS de la tienda (/legal/terminos, /legal/aviso-privacidad,
-- /legal/devoluciones). Hasta ahora se leían con la SERVICE ROLE KEY (omite
-- RLS) por falta de una vía anónima, lo que violaba el mínimo privilegio: una
-- lectura pública no debería usar la llave que puede leerlo/escribirlo TODO.
--
-- Esta policy habilita lectura ANÓNIMA (y autenticada) acotada EXCLUSIVAMENTE a
-- esas tres claves. El resto de `configuracion` (tarifas de envío, umbral de
-- envío gratis, datos bancarios/CLABE, contacto) permanece cerrado a
-- anon/authenticated: solo se lee con service_role o vía la RPC
-- `obtener_config_publica`, que no expone estas claves legales. Con esto, la
-- lectura pública de los legales puede migrar al cliente anon.
--
-- Es aditiva y segura: RLS es permisivo por unión de policies, así que esto solo
-- CONCEDE lectura de las tres claves legales sin afectar al acceso admin
-- (service_role) ni a la RPC pública.

create policy "configuracion_select_legales_publicos"
  on configuracion for select
  to anon, authenticated
  using (
    clave in (
      'legal_terminos',
      'legal_aviso_privacidad',
      'legal_devoluciones'
    )
  );
