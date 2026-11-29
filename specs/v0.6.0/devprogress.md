# devprogress · stream-web v0.6.0 (app para SteamOS)

Alcance: [ROADMAP](../ROADMAP.md#v060--app-para-steamos). Specs: FS-16, TS-18; modos de conexión de FS-17 y TS-19 (v0.2.0). Depende de v0.1.0 (puente, señalización, audio por DataChannel de T-38). El código vive en `chiaki-ng`, rama `steamos-node` (TS-18 D2).

## Tareas

| ID tarea | Spec | Descripción | Estado | Fecha | Notas |
|---|---|---|---|---|---|
| T-601 | TS-18 | **Spike:** recibir el video del puente con libdatachannel en un programa mínimo, decodificarlo con FFmpeg y medir la latencia en el Steam Deck. **Puerta: si no llega a CA-16.5, se revisa TS-18 D1** | PENDIENTE | | Requiere el Steam Deck del jugador en la misma red |
| T-602 | TS-18 | Separar `StreamTransport` y `ChiakiTransport` en `gui/`, sin cambio de comportamiento; probar LAN e Internet como antes | PENDIENTE | | CA-16.1 |
| T-603 | TS-18 | `NodeTransport`: señalización (`QWebSocket`), video H.264, audio por DataChannel a `PushAudioFrame`, entrada `input v1`, control | PENDIENTE | | CA-16.2, CA-16.4 |
| T-604 | TS-18, FS-16 | Interfaz: ajustes del nodo, consolas unidas por MAC, selector Automático / LAN / Tailscale / Internet (consolas de la LAN, del nodo y de PSN), overlay con ruta y datos, todo con el mando | PENDIENTE | | CA-16.3, CA-16.6 |
| T-605 | TS-18 | Empaquetado: `CHIAKI_GUI_ENABLE_NODE`, libdatachannel en CMake, en los manifiestos de Flatpak y en CI; id propio | PENDIENTE | | Regla de dependencias de `CLAUDE.md` |
| T-606 | FS-16 | Consumo de datos: `usage.tag` en Tailscale y `usage.add {connection}` en LAN e Internet | PENDIENTE | | Comparte el mensaje con T-511 (iOS) |
| T-607 | TS-18 | (Mejora) HEVC sin transcodificar del puente a clientes nativos | PENDIENTE | | Opcional |
| T-608 | FS-16 | Latencia con cámara: LAN frente a Tailscale en casa | PENDIENTE | | CA-16.5 |
| T-609 | FS-16, TS-19 | Modo Internet en el Steam Deck con datos móviles, sin Tailscale, 30 minutos (la conexión por PSN de chiaki-ng) | PENDIENTE | | CA-16.7 |

## Trazabilidad de criterios de aceptación

| CA | Tarea(s) |
|---|---|
| CA-16.1 | T-602 |
| CA-16.2 | T-603 |
| CA-16.3 | T-604 |
| CA-16.4 | T-603 |
| CA-16.5 | T-601, T-608 |
| CA-16.6 | T-604 |
| CA-16.7 | T-609 |

## Criterios de salida de la versión

- [ ] Todos los CA de FS-16 se cumplen en el Steam Deck del jugador.
- [ ] chiaki-ng compilado sin `CHIAKI_GUI_ENABLE_NODE` se comporta igual que antes.

## Bitácora

| Fecha | Nota |
|---|---|
| 2026-11-29 | Specs creadas a pedido del jugador: app de SteamOS que elige entre conectar directo al PS5 (como Remote Play) o por el nodo (el PC de la red de casa). Decisión: extender chiaki-ng con un transporte de Nodo en lugar de una app aparte con Chromium. |
| 2026-11-29 | El jugador define tres modos de conexión para las tres apps: LAN (directo, sin nodo), Tailscale (por el nodo, porque el PS5 no puede estar en Tailscale) e Internet (PSN, como chiaki y PS Remote Play). Con eso, LAN e Internet son chiaki-ng sin cambios y Tailscale es el transporte nuevo. Comunes: FS-17 y TS-19. |
