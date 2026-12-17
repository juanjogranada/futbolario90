# Futbolario 90

Portal de fútbol en español (directo, resultados, calendario, clasificaciones, goleadores, partidos, equipos y jugadores) pensado para funcionar dentro de **Netlify Free** y **API-Football Free**.

- Web estática (HTML, CSS y JavaScript sin frameworks) en `public/`.
- Netlify Functions en `netlify/functions/`, con el código común en `netlify/lib/`.
- **Caché compartida** y **control de cuota** en **Netlify Blobs**, con escrituras condicionales (etag) para que sean seguros frente a concurrencia.
- Nunca se llama a API-Football desde el navegador. La API Key solo existe como variable de entorno de Netlify.

> **Cambio respecto al documento original:** la cuota y los bloqueos no usan Netlify Database. En el plan Free, cada vez que la base de datos se despierta cuesta créditos (10 créditos por hora de cómputo, mínimo 5 minutos activa). Con unas 80 llamadas al día se agotarían los 300 créditos mensuales en pocos días, y Netlify pausaría **toda la web**. Las escrituras condicionales de Blobs dan la misma garantía (ninguna reserva se pierde ni se duplica) sin ese coste. Detalles en [docs/architecture.md](docs/architecture.md).

---

## 1. Obtener la API Key de API-Football

1. Regístrate en <https://dashboard.api-football.com/register>. El plan gratuito no pide tarjeta.
2. En el panel, entra en **Account → My Access** y copia tu clave.
3. **No la pegues en ningún archivo del proyecto.** Solo va en las variables de entorno de Netlify (paso 5).

> ⚠️ El documento de instrucciones original (`prompt-futbol-rest-netlify-gratis.md`) contiene una clave real escrita en texto. Ese archivo está en `.gitignore` y no se sube al repositorio, pero conviene **regenerar la clave** en el panel de API-Football y usar solo la nueva.

## 2. Crear el proyecto en Netlify

1. Sube este repositorio a GitHub (rama `main`).
2. En <https://app.netlify.com>, elige **Add new project → Import an existing project → GitHub** y selecciona el repositorio.
3. Netlify lee `netlify.toml`, así que no hay que cambiar nada:
   - Directorio publicado: `public`
   - Functions: `netlify/functions`
   - No hay paso de compilación.
4. Pulsa **Deploy**.

## 3. Netlify Blobs

No hay que activar nada: Blobs viene incluido en el plan Free y las Functions lo usan automáticamente. Se crean dos almacenes:

| Almacén | Contenido |
|---|---|
| `football-cache` | Respuestas de API-Football (caché compartida) |
| `football-control` | Contador diario y por minuto, bloqueos y estadísticas |

Puedes verlos en **Project → Blobs**.

## 4. Base de datos

**No hace falta.** No actives Netlify Database para este proyecto: consume créditos de cómputo (ver el aviso del principio).

## 5. Variables de entorno

En **Project configuration → Environment variables**, añade:

| Variable | Valor | Notas |
|---|---|---|
| `API_FOOTBALL_KEY` | tu clave | También se acepta `RAPIDAPI_KEY`. Marca la opción de ocultar el valor (*secret*). |
| `API_FOOTBALL_BASE_URL` | `v3.football.api-sports.io` | Con o sin `https://`. Si usas RapidAPI, pon su URL y se envían las cabeceras de RapidAPI. |
| `MAX_DAILY_REQUESTS` | `80` | Nunca puede superar `PROVIDER_DAILY_LIMIT`. |
| `MAX_REQUESTS_PER_MINUTE` | `8` | Límite compartido por minuto. |
| `MAX_LIVE_DAILY_REQUESTS` | `30` | Parte de las 80 diarias reservada como máximo para el directo. |
| `CACHE_ENABLED` | `true` | Con `false` se ignora la caché al leer (solo para depurar: gasta cuota). |
| `LIVE_CACHE_TTL` | `300` | Segundos de caché del directo cuando hay partidos. |
| `LIVE_EMPTY_CACHE_TTL` | `1800` | Segundos de caché del directo cuando no hay partidos. |
| `ADMIN_TOKEN` | cadena aleatoria de 32 caracteres o más | Protege el panel de consumo. |
| `PROVIDER_DAILY_LIMIT` | `100` | Opcional: límite real de tu plan. Tope absoluto de 100. |
| `PLAN_SEASONS` | p. ej. `2022-2024` | Opcional: temporadas que incluye tu plan. Si no se indica, la web las aprende sola de las respuestas de API-Football. |

> **Temporadas del plan gratuito.** Comprobado en diciembre de 2026: el plan gratuito **no incluye la temporada actual**. La 2024 funciona; la 2025 y la 2026 no. Por eso Clasificaciones, Calendario y Goleadores solo ofrecen temporadas incluidas en el plan y avisan de ello. El directo, los partidos por fecha y el detalle de partido **sí** muestran datos actuales.

Para generar un `ADMIN_TOKEN` en PowerShell:

```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 40 | ForEach-Object {[char]$_})
```

Después de cambiar variables, vuelve a desplegar una vez (**Deploys → Trigger deploy**).

## 6. Despliegue de las Functions

Las Functions se despliegan solas con cada despliegue. Rutas:

| Ruta | Uso |
|---|---|
| `GET /api/football?op=...` | Datos con lista blanca: `competitions`, `countries`, `standings`, `fixtures`, `fixtures-date`, `fixture`, `team`, `squad`, `player`, `topscorers` |
| `GET /api/live` | Todos los partidos en directo con **una sola** consulta agrupada |
| `GET /api/usage` | Consumo. Requiere `Authorization: Bearer <ADMIN_TOKEN>` |
| `GET /api/health` | Estado de la aplicación y de la configuración. No llama a API-Football. |

## 7. Probar la web

1. Abre la URL del proyecto.
2. Abre `/api/health`: debe devolver `"ok": true`.
3. La primera visita a cada sección hace una llamada real. Las siguientes salen de la caché: lo indica el texto «Datos en caché».

## 8. Comprobar el consumo

Abre `/admin.html`, pega el `ADMIN_TOKEN` y pulsa **Consultar**. Verás:

- llamadas de hoy, restantes y porcentaje;
- llamadas del último minuto y del directo;
- respuestas servidas desde caché (aproximado);
- última llamada y estado de API-Football;
- estado de Netlify Blobs;
- avisos al llegar a 50, 65 y 75 llamadas, y al límite de 80.

El panel es de solo lectura: no permite cambiar ni ampliar la cuota.

## 9. Cambiar los límites

- Límites de llamadas: variables `MAX_DAILY_REQUESTS`, `MAX_REQUESTS_PER_MINUTE` y `MAX_LIVE_DAILY_REQUESTS`. Después hay que volver a desplegar.
- Temporadas del plan: se aprenden solas. Si cambias de plan o quieres fijarlas, define `PLAN_SEASONS` (por ejemplo `2022-2024`) y vuelve a desplegar. Lo aprendido se guarda en Blobs, en `football-control` → `plan/seasons`. Si cambias a un plan de pago, borra esa entrada para que se vuelva a aprender.
- Tiempos de caché: todos están en `netlify/lib/config.js`, en el objeto `TTL`.
- Competiciones: en `netlify/lib/competitions.js`. Cada competición se verifica contra `/leagues` de API-Football; si su id no existe allí, no se muestra.

## 10. Consultar errores

- **Netlify → Logs → Functions**: los registros no incluyen claves ni tokens.
- `/admin.html`: las últimas 25 llamadas al proveedor con su resultado.
- En la web, cada bloque indica si los datos están actualizados, salen de la caché, son antiguos o no están disponibles.

## 11. No superar los créditos gratuitos

Lee [docs/costes-netlify.md](docs/costes-netlify.md). Lo más importante:

- **Cada despliegue de producción cuesta 15 créditos**, de 300 al mes. Agrupa los cambios y no hagas `git push` a `main` por cada retoque. Si hace falta, desactiva los despliegues automáticos en **Project configuration → Build & deploy → Stop builds**.
- Las respuestas de las Functions se guardan en el CDN de Netlify (`Netlify-CDN-Cache-Control`), así que muchas visitas no llegan a ejecutar ninguna Function.
- Revisa el uso en **Team → Usage & billing**.

---

## Desarrollo local y pruebas

Requisitos: Node.js 22.12 o superior y Netlify CLI.

```bash
npm install
npm test                 # pruebas con datos simulados: no llaman a API-Football
npm install -g netlify-cli
netlify link             # enlaza con tu proyecto de Netlify
netlify dev              # web + Functions + Blobs en local
```

Para usar `netlify dev` con datos reales, crea un archivo `.env` (está en `.gitignore`) con `API_FOOTBALL_KEY=...`. Ten en cuenta que gasta cuota real.

Las pruebas automáticas (`tests/`) cubren: uso de la caché, dos visitantes simultáneos, contador compartido, límite diario y por minuto, reinicio UTC, reservas concurrentes, directo agrupado, datos antiguos cuando falla el proveedor, ninguna llamada si falla el control, lista blanca, protección del panel, zona horaria Europe/Madrid, ausencia de claves en `public/` y temporadas del plan (aprendizaje, bloqueo sin llamadas y `PLAN_SEASONS`).

## Estructura

```text
public/                 Web estática (lo único que se publica)
  index.html            Portal
  admin.html            Panel de consumo
  assets/css/styles.css
  assets/js/            app.js, api.js, navigation.js, components.js, format.js, admin.js
  assets/images/logo.jpg
netlify/functions/      football.js, live.js, usage.js, health.js
netlify/lib/            config, competitions, operations, plan, data-service, cache, quota, locks, stores, api-football, responses, runtime
tests/                  Pruebas con node:test y almacenes simulados
docs/                   Arquitectura y costes
```

El código común está en `netlify/lib/` y no en `netlify/functions/lib/` para que Netlify no lo trate como otra Function.
