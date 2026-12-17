# Costes en Netlify Free y cómo vigilarlos

Datos de la documentación de Netlify consultada en diciembre de 2026. Los precios pueden cambiar: compruébalos en <https://www.netlify.com/pricing/>.

## Cómo funciona el plan Free

- **300 créditos al mes** con límite estricto. No hay recargas automáticas ni cobros.
- **Si se agotan, Netlify pausa todas las webs de la cuenta** hasta el siguiente ciclo, y los visitantes ven «Site not available». No existe garantía de que la web siga disponible si se agotan los créditos.

## Qué consume créditos en este proyecto

| Concepto | Coste | Cómo se reduce aquí |
|---|---|---|
| Despliegue de producción | **15 créditos cada uno** | Despliega solo cuando haya cambios de código. Los datos de fútbol **nunca** provocan despliegues. Los despliegues fallidos y las *deploy previews* no cuestan. |
| Peticiones web (incluidas las Functions) | 2 créditos por 10.000 | El CDN guarda las respuestas de las Functions y el navegador no repite peticiones. |
| Cómputo de Functions | 10 créditos por GB-hora | Las Functions son cortas: leen la caché y responden. No hay procesos de fondo. |
| Ancho de banda | 20 créditos por GB | Sin frameworks. Escudos y fotos se sirven desde el CDN de API-Football, no desde Netlify. El logo pesa unos 180 KB y se puede optimizar si hace falta. |
| Netlify Database | 10 créditos por hora de cómputo | **No se usa.** |
| Netlify Blobs | incluido en Free | Lecturas y escrituras pequeñas, solo cuando hacen falta. |

## Ejemplo orientativo

10.000 visitas al mes que abren 5 secciones generan 50.000 peticiones a Functions como máximo. Muchas las sirve el CDN sin ejecutar nada:

- peticiones: unos 10 créditos;
- cómputo: unas 50.000 ejecuciones de ~150 ms con 1 GB ≈ 2 GB-hora, unos 20 créditos;
- ancho de banda: unos 30 KB por vista, 1,5 GB, unos 30 créditos;
- 4 despliegues: 60 créditos.

En total, unos 120 de los 300 créditos. Son estimaciones: **mide el consumo real** en el panel.

## Dónde vigilar el consumo

- **Netlify → Team → Usage & billing:** créditos gastados y desglose por concepto.
- **Netlify → Project → Logs → Functions:** invocaciones y errores.
- **`/admin.html`:** llamadas a API-Football (cuota de 80 al día).

## Recomendaciones

1. Agrupa los cambios y despliega pocas veces. Si es necesario, activa **Stop builds** y despliega a mano.
2. No bajes los TTL de `netlify/lib/config.js` sin calcular su efecto.
3. No pongas `CACHE_ENABLED=false` en producción.
4. Si el consumo se acerca al límite, la web sigue sirviendo los archivos estáticos y los datos en caché. Aun así, si se agotan los créditos Netlify puede pausar la web completa.
5. No actives complementos ni funciones de pago, ni cambies de plan, sin revisar antes su coste.
