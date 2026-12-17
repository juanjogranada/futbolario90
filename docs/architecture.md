# Arquitectura de Futbolario 90

```text
VISITANTE
   │  HTML/CSS/JS estáticos (CDN de Netlify, sin Functions)
   ▼
CDN DE NETLIFY ── respuesta guardada (s-maxage) ──► se devuelve sin ejecutar nada
   │ (si no la tiene)
   ▼
NETLIFY FUNCTIONS  /api/football · /api/live · /api/usage · /api/health
   │
   ▼
data-service.getData()
   1. Leer caché (Blobs: football-cache) ── válida ──► devolver (sin cuota)
   2. ¿Error reciente guardado para esta consulta? ──► devolver datos antiguos o el error
   3. Adquirir bloqueo de la clave (Blobs: football-control, escritura condicional)
        └─ ocupado ──► esperar hasta 4 s a que otro proceso guarde el resultado
   4. Volver a leer la caché ── válida ──► devolver
   5. Reservar cuota de forma atómica (diaria + minuto + directo)
        └─ sin cuota ──► devolver caché antigua indicando que no está actualizada,
                         o un mensaje de límite alcanzado si no hay caché
   6. UNA llamada a API-Football (timeout de 8 s, sin reintentos)
   7. Guardar en caché (o guardar el error durante poco tiempo)
   8. Liberar el bloqueo (solo si sigue siendo nuestro)
```

## Por qué Netlify Blobs y no Netlify Database para la cuota

El documento original pedía Netlify Database para el contador. En el plan Free:

- hay 300 créditos al mes con límite estricto, y al agotarse **se pausan todas las webs de la cuenta**;
- el cómputo de la base de datos cuesta 10 créditos por hora y la base de datos se mantiene activa al menos 5 minutos cada vez que despierta;
- con unas 80 llamadas al día repartidas a lo largo del día, se gastarían unos 60 créditos diarios.

Netlify Blobs admite **escrituras condicionales**: `setJSON(key, value, { onlyIfMatch: etag })` y `{ onlyIfNew: true }`, con lectura de consistencia fuerte. Con eso, la reserva de cuota funciona como una transacción optimista:

1. Se lee el documento del día (`quota/AAAA-MM-DD`) junto con su etag.
2. Se comprueban los límites diario, por minuto y de directo.
3. Se escribe el documento incrementado **solo si el etag no ha cambiado**.
4. Si otro proceso escribió antes, la escritura no se aplica y se repite desde el paso 1, hasta 8 intentos. Si se agotan los intentos, la reserva se rechaza.

Así dos peticiones simultáneas nunca gastan más cuota de la permitida, que es lo que exigía el documento. La prueba `reservas concurrentes nunca superan el límite diario` lanza 20 reservas a la vez con límite 5 y comprueba que solo se aceptan 5.

**Regla de seguridad:** si Blobs falla al leer o escribir el control, se lanza `ControlStoreError` y **no se llama al proveedor**. Si falla la caché, tampoco se llama, porque el resultado no se podría compartir.

## Bloqueos por clave

`lock/<clave>` guarda `{ lockToken, lockedUntil }`:

- Se adquiere con `onlyIfNew`, o con `onlyIfMatch` si el bloqueo anterior ya ha caducado.
- Caduca a los 20 s, así que una Function interrumpida no deja la consulta bloqueada.
- Para liberarlo se comprueba el `lockToken` y se escribe con `onlyIfMatch`, de modo que nunca se libera el bloqueo de otro proceso.

## Caché

Cada entrada guarda `{ hasData, data, createdAt, expiresAt, endpoint, status, error, errorUntil }`. Las entradas caducadas no se borran: sirven como datos antiguos cuando no hay cuota o el proveedor falla.

Los TTL están en `netlify/lib/config.js`:

| Datos | TTL |
|---|---:|
| Países | 30 días |
| Competiciones (catálogo) | 7 días |
| Equipos | 7 días |
| Clasificaciones | 6 h |
| Calendario de temporada | 12 h |
| Partidos de días pasados o terminados | 24 h |
| Partidos de días futuros | 12 h |
| Partidos de hoy | 2 h (los marcadores en juego llegan por el directo) |
| Detalle de partido no terminado | 6 h (5 min si está en juego) |
| Jugadores y plantillas | 24 h |
| Goleadores | 12 h |
| Directo con partidos | 5 min |
| Directo sin partidos | 30 min |

Errores guardados: 2 min por defecto, 1 min si es un límite de ritmo, 1 h si la clave no es válida o se agotó la cuota del proveedor, y **24 h si la temporada no está incluida en el plan gratuito**.

## Temporadas incluidas en el plan

El plan gratuito de API-Football no da acceso a todas las temporadas: la actual queda fuera. `netlify/lib/plan.js` aprende el rango a partir de las respuestas reales y lo guarda en `plan/seasons`:

- Si el mensaje de error del proveedor indica años («from 2022 to 2024»), se guarda ese rango. Solo se extraen los números, nunca el texto.
- Si no, se recuerda la temporada más alta que funcionó y la más baja rechazada.
- `PLAN_SEASONS=2022-2024` fija el rango a mano.

Con ese dato, `/api/football` responde 422 a las temporadas no incluidas **sin llamar al proveedor**. El catálogo solo ofrece temporadas permitidas, y la temporada por defecto pasa a ser la más reciente disponible.

## Ahorro de llamadas

- **Directo:** una sola consulta `/fixtures?live=all` para todos los partidos, filtrada a las competiciones de la web. Si no hay partidos, la siguiente consulta espera 30 minutos. Tiene un tope diario propio (`MAX_LIVE_DAILY_REQUESTS`).
- **Partidos del día:** una consulta `/fixtures?date=` para todas las competiciones a la vez.
- **Detalle de partido:** `/fixtures?id=` ya incluye eventos, alineaciones y estadísticas: una llamada por partido, no una por sección.
- **Catálogo:** una consulta `/leagues` cada 7 días verifica los ids de las competiciones y sus temporadas.
- **Navegador:** guarda las respuestas 60 s en memoria (30 s el directo), evita peticiones duplicadas y solo refresca el directo cada 60 s mientras la pestaña está visible.
- **CDN:** las Functions envían `Netlify-CDN-Cache-Control: s-maxage=…` y `Netlify-Vary: query`. Las respuestas degradadas se guardan solo 30 s.

## Presupuesto orientativo de llamadas al día

| Uso | Llamadas |
|---|---:|
| Directo (tope) | ≤ 30 |
| Hoy, ayer y mañana | ~14 |
| Catálogo | ≤ 1 |
| Clasificaciones, calendarios, goleadores, equipos, jugadores y partidos | el resto, hasta 80 |

Con pocos visitantes el consumo real es muy inferior: solo se gasta una llamada cuando alguien pide un dato que no está en caché.

## Seguridad

- La API Key y el token de administración solo se leen en `netlify/lib/config.js`, dentro de las Functions.
- Lista blanca de operaciones y de parámetros. Las competiciones están limitadas a las configuradas y los ids y fechas se validan. No se aceptan URLs.
- Solo se admiten `GET` y `HEAD` (y `GET` en `/api/usage`). No hay cabeceras CORS, así que solo el propio sitio puede usar la API desde el navegador.
- Las respuestas de error son genéricas: no incluyen trazas, mensajes del proveedor ni claves.
- `/api/usage` compara el token en tiempo constante y es de solo lectura.
- `netlify.toml` define CSP estricta (`script-src 'self'`, sin estilos en línea), `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` y HSTS.
- El frontend inserta siempre los datos como texto, nunca como HTML. Las imágenes solo se aceptan desde `media.api-sports.io`.
- No se guardan datos personales de los visitantes.
