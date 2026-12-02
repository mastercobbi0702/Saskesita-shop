# 0036 · Fragmento de 3j (panel: dinero, configuración, productos y legales)

3j **no tiene SQL**: no hay nada que aplicar en la BD. Este fragmento lo pega 3k en
`docs/runbooks/0036-pedido-confiable.md` (Pasos 0, 4, 5 y «Si algo sale mal»).

## Paso 0 · Antes (respaldo, solo lectura)

En el SQL Editor de producción, guarda el resultado (Export → CSV) de:

    select clave, valor from public.configuracion order by clave;

Es el respaldo de la configuración que el panel nuevo puede cambiar.

## Paso 4 · Después del despliegue (solo lectura)

    select tabla, accion, creado_en, actor_auth_uid, datos_despues->>'clave' as clave
      from public.auditoria_pedidos
     where tabla = 'configuracion' or accion = 'REEMBOLSO_FUERA_DEL_SITIO'
     order by id desc limit 20;

Esperado: vacío hasta que alguien guarde en Configuración; después, una fila por guardado con la actora.

    select count(*) from public.terminos_versiones;

Esperado: 0 hasta que la administradora publique la versión revisada por el abogado.

## Paso 4.1 · Tareas de la dueña en el panel (antes del encendido)

1. Configuración → Datos del proveedor: completo (el aviso dice «Completo para el encendido ✓»).
2. Configuración → Correos de la tienda: al menos uno, del dominio (D5).
3. Configuración → Envío desde 4 piezas: las tres paqueterías.
4. Configuración → Tiempos de entrega: las tres paqueterías y Acapulco.
5. Configuración → Datos bancarios: la CLABE real.
6. Productos: fecha estimada futura en cada preventa activa (el listado avisa cuáles faltan) y país de origen.
7. Legales → Versiones publicadas de los Términos: publicar el texto revisado por el abogado (sin corchetes;
   la casilla de la pena según la cláusula 6.9 elegida).
8. Configuración → Reglas legales: solo lo que el abogado aprobó.

## Paso 5.1 · Prueba de correo

Configuración → Correos de la tienda → «Enviar prueba» y «Enviar prueba programada» (las dos deben quedar
«enviada el …» en la lista). La verificación con SELECT es la del fragmento de 3f.

## Encendido de Mercado Pago (aparte, después del de la fase 3)

Configuración → Mercado Pago: el botón «Encender Mercado Pago» solo se habilita con las cuatro compuertas
(token y secreto en Vercel, tienda nueva encendida y Términos vigentes con la cláusula de Mercado Pago).
Reversa: el mismo lugar, «Apagar Mercado Pago» (siempre se puede); las compras ya pagadas con Mercado Pago no
cambian. Verificación (solo lectura): `select valor from public.configuracion where clave = 'mercadopago';`.

## Si algo sale mal (reversa)

- El código de 3j se revierte con `git revert` del merge de su PR en `feat/fase3-pedido-confiable` (o del
  PR final en `main`); no hay SQL que deshacer.
- Si un cambio de Configuración hay que deshacerlo, lo más seguro es volver a guardarlo desde el panel (eso
  también refresca la tienda web). Si el panel no está disponible, el usuario (no un agente) restaura **una**
  clave a la vez con el valor del respaldo del Paso 0 o con `datos_antes` de la bitácora:

      -- 1) Antes (solo lectura): copia lo que hay ahora, por si hay que volver a esto.
      select clave, valor from public.configuracion where clave = '<clave>';
      -- 2) SOLO el usuario, con el respaldo del Paso 0 a la mano; debe decir «UPDATE 1»:
      begin;
      update public.configuracion set valor = '<valor del respaldo>'::jsonb where clave = '<clave>';
      select clave, valor from public.configuracion where clave = '<clave>';  -- ¿es el del respaldo?
      commit;   -- si no es, escribe rollback; en lugar de commit;

  Después refresca la caché de la tienda web (3f) y revisa que responda `{"ok":true}`:

      curl -s -H "Authorization: Bearer $CRON_SECRET" https://saskesitashop.com.mx/api/cron/revalidar-config

- **Nunca** se restaura `pedido_confiable` con este paso: su reversa es `supabase/reversa/0036_desactivar.sql` (3k).

- Una versión de los Términos publicada por error **no se borra** (es inmutable): se publica la siguiente.
