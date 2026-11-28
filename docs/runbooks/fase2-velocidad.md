# Fase 2 · Velocidad: guía de operación

Pasos que **no** son código y que hace la usuaria o la dueña. Ninguno escribe en la base de datos. Contra producción solo se hacen GET.

## 1. Cuándo fusionar el PR

- En los **primeros días de un mes**: el cambio de anchos de imagen produce un pico único de transformaciones contra las 5 000 al mes de Vercel Hobby.
- En un mes **distinto** al de las fotos nuevas de la fase 4.
- Si en Vercel → Usage las transformaciones pasan del 70 % (3 500), avisa: la salida de emergencia es `images.unoptimized: true` en `next.config.ts`.

## 2. Antes de configurar el aviso automático: ¿qué función comparten las páginas?

Después de **10 minutos sin abrir la tienda**, desde la carpeta `saskesita/`:

```bash
scripts/perf/sonda-fria.sh /ayuda / /producto/<slug-de-una-ficha> /api/health
```

- Si `/ayuda` tarda más de 1.5 s (columna 4) y las páginas siguientes responden en menos de 0.5 s, comparten la función: `/ayuda` sirve para mantenerlas despiertas.
- `/api/health` tiene su propio arranque en frío; por eso lleva su propio trabajo.

## 3. Aviso automático en cron-job.org (decisión S6-2)

La cuenta va **a nombre de la dueña** y entra en el traspaso de cuentas.

1. Crea la cuenta en https://cron-job.org con el correo de la dueña.
2. **Trabajo 1 · Mantener despierta la tienda:**
   - URL: `https://saskesitashop.com.mx/ayuda`
   - Cada **3 minutos**.
   - Método GET, tiempo límite 30 s.
   - Cabecera: `X-Keepwarm: 1`.
   - Avisos por correo: **desactivados**.
3. **Trabajo 2 · Salud:**
   - URL: `https://saskesitashop.com.mx/api/health`
   - Cada **10 minutos**.
   - Método GET, tiempo límite 30 s.
   - Aviso por correo **después de 2 fallos seguidos**.
4. Guarda y revisa en el historial que las dos primeras corridas den 200.

Costo esperado: ≈28 800 invocaciones al mes (2.9 % del cupo de Hobby).

## 4. Aceptación: sonda desde México durante 7 días

Desde una computadora **en México** (no desde un servidor en otro país), con el aviso automático ya activo:

```bash
crontab -e
```

y agrega (cambia la ruta y el slug):

```cron
SHELL=/bin/bash
0 1,5,9,13,17,21 * * * sleep $((RANDOM \% 3600)); cd /RUTA/saskesita && scripts/perf/sonda-fria.sh /robots.txt / /catalogo /producto/<slug> >> $HOME/sonda-fria.tsv
```

Son 6 horas al azar por día. A los 7 días:

```bash
awk -F'\t' '$3 == "000" || $4 > 1.5 { split($1, d, "T"); n[d[1]]++ } END { for (k in n) print k, n[k] }' $HOME/sonda-fria.tsv | sort
```

- **Criterio:** como máximo **una** respuesta de más de 1.5 s por día. Ningún día debe aparecer con 2 o más.
- **Cualquier `000` cuenta como fallo** (tiempo agotado o sin respuesta: la sonda anota `http=000` y `ttfb=0`). Un día caído no pasa por «0 lentas».
- La columna 6 debe decir `no` en `/robots.txt` (ya no pasa por el proxy) y `si` en las páginas.
- Si falla: guarda el archivo y avisa. Las salidas posibles son un segundo origen más cercano o el proxy liviano (E8, fase 8).

Al terminar, quita la línea del crontab.

## 5. Medición de laboratorio después del despliegue

Desde `saskesita/`:

```bash
node scripts/perf/vitals.mjs 3 / /catalogo /producto/<slug-de-una-ficha-con-foto>
```

| Qué | Debe quedar |
|---|---|
| LCP portada (mediana) | ≤ 1 356 ms |
| LCP catálogo (mediana) | ≤ 1 388 ms |
| LCP ficha (peor caso) | ≤ 1 100 ms |
| CLS | ≤ 0.02 |
| TBT | ≤ 150 ms |
| 1.ª imagen del catálogo con DPR 3 | `w` = 480 |

## 6. Sentry (opcional)

Sin `SENTRY_DSN` la tienda web funciona igual y los errores quedan en los registros de Vercel (que en Hobby duran 1 h). Para activarlo:

1. Crea el proyecto en Sentry (plataforma Next.js) y copia el DSN.
2. Vercel → Settings → Environment Variables → `SENTRY_DSN` en **Production** (y en Preview si quieres probar ahí).
3. Vuelve a desplegar (Deployments → Redeploy).
4. Repite la sonda del paso 2: el arranque en frío no debe subir más de ~0.2 s.

## 7. Cada semana: revisar el uso de Vercel

Vercel → Usage. Alerta si algún cupo pasa del **70 %**:

| Cupo de Hobby | 70 % |
|---|---|
| Invocaciones (1M) | 700 000 |
| Active CPU (4 h) | 2 h 48 min |
| Transformaciones de imagen (5 000) | 3 500 |
| CDN (1M) | 700 000 |

## 8. Después de un cambio hecho por SQL en `configuracion`

La configuración, las categorías y los textos legales se guardan 1 h en caché y se refrescan solos cuando se editan **desde el panel**. Si alguien cambia `configuracion` con un script en el SQL Editor, entra al panel → Configuración y guarda de nuevo (sin cambiar nada) para refrescar la tienda web.

Guardar en Configuración solo refresca la configuración. Si el cambio por SQL fue en un texto legal (`legal_*`), abre y guarda ese documento en panel → Legales; si fue en las categorías, edita y guarda una categoría en panel → Categorías.
