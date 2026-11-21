# devprogress · stream-web v0.4.0 (PC con Sunshine)

Alcance: [ROADMAP](../ROADMAP.md#v040--pc-con-sunshine). Specs: FS-12, FS-13, TS-14, TS-15. Depende de v0.1.0. Se puede hacer antes que v0.2.0 y v0.3.0.

## Tareas

| ID tarea | Spec | Descripción | Estado | Fecha | Notas |
|---|---|---|---|---|---|
| T-401 | TS-14 | **Spike:** `moonlight-web-bridge` mínimo con `moonlight-common-c` (submódulo) y libdatachannel; emparejar con el Sunshine local, lanzar "Escritorio" y ver el video H.264 en Chrome y Safari por WebRTC. Medir FPS, latencia y pérdidas. **Puerta: si falla, se revisa TS-14** | PENDIENTE | | Sunshine 2026.516.143833 en el host |
| T-402 | TS-14 | Cliente HTTP de GameStream: certificado de cliente, emparejamiento con PIN, `serverinfo`, `applist`, `launch`/`resume`/`cancel` | PENDIENTE | | CA-12.1, CA-12.4, CA-12.5 |
| T-403 | TS-14 | Señalización del puente de PC (`hosts`, `pair.*`, `apps.*`, `session.*`, `settings.*`, `usage.*`) en `127.0.0.1:8091` | PENDIENTE | | |
| T-404 | TS-14 | `serve/server.mjs`: `/signal` hacia los dos puentes, `hosts` combinado y destinos "No disponible" | PENDIENTE | | CA-12.6 |
| T-405 | TS-14, FS-12 | Video y audio: empaquetado RTP sin recodificar, códec negociado con el navegador, PLI → `LiRequestIdrFrame`, resolución "Igual que la pantalla" | PENDIENTE | | CA-12.2, CA-12.3 |
| T-406 | FS-12, TS-04 | UI: "PC con Sunshine" en Agregar, tarjeta del PC, selector de aplicación, ajustes propios del PC y "Cerrar aplicación" | PENDIENTE | | CA-12.1, CA-12.5, CA-12.7 |
| T-407 | TS-15 | `pc-input`: codificación, vectores `shared/fixtures/pc-input-v1.json` y `LiSend*` en el puente | PENDIENTE | | |
| T-408 | TS-15, FS-13 | Ratón capturado y libre, teclado con Keyboard Lock y tabla `code` → VK | PENDIENTE | | CA-13.1, CA-13.2, CA-13.3, CA-13.7 |
| T-409 | TS-15, FS-13 | Touch: trackpad con gestos, touch directo y teclado en pantalla | PENDIENTE | | CA-13.4, CA-13.5, CA-13.6 |
| T-410 | TS-15 | Mando en el PC: `LiSendMultiControllerEvent`, tipo de mando y vibración | PENDIENTE | | |
| T-411 | TS-14 | `start-windows.ps1` arranca el puente de PC; regla del firewall UDP 50200–50300 en la tailnet | PENDIENTE | | |
| T-412 | — | Decidir la licencia del código común entre los dos puentes (AGPL / GPL-3.0) antes de compartir fuentes | PENDIENTE | | Ver riesgos de TS-14 |

## Trazabilidad de criterios de aceptación

| CA | Tarea(s) |
|---|---|
| CA-12.1 | T-402, T-406 |
| CA-12.2, CA-12.3 | T-405 |
| CA-12.4, CA-12.5 | T-402, T-406 |
| CA-12.6 | T-404 |
| CA-12.7 | T-406 |
| CA-13.1..CA-13.3, CA-13.7 | T-408 |
| CA-13.4..CA-13.6 | T-409 |

## Criterios de salida de la versión

- [ ] Todos los CA de FS-12 y FS-13 verificados con el Sunshine del host.
- [ ] El PS5 sigue funcionando igual con los dos puentes corriendo.
- [ ] Tag `web-v0.4.0` creado y `VERSION` actualizado.

## Bitácora

| Fecha | Entrada |
|---|---|
| 2026-11-21 | Se crean las specs de v0.4.0 (FS-12, FS-13, TS-14, TS-15). La app web y los puentes pasan a ser repositorios hermanos (`stream-web`, `chiaki-web-bridge`, `moonlight-web-bridge`) junto a `chiaki-ng`. |
