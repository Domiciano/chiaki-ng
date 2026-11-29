# devprogress · stream-web v0.6.0 (app para SteamOS)

Alcance: [ROADMAP](../ROADMAP.md#v060--app-para-steamos). Specs: FS-16, TS-18; modos de conexión de FS-17 y TS-19 (v0.2.0). Depende de v0.1.0 (puente, señalización, audio por DataChannel de T-38). El código vive en `chiaki-ng`, rama `steamos-node` (TS-18 D2).

## Tareas

| ID tarea | Spec | Descripción | Estado | Fecha | Notas |
|---|---|---|---|---|---|
| T-601 | TS-18 | **Spike:** recibir el video del puente con libdatachannel, decodificarlo y medir la latencia en el Steam Deck. **Puerta: si no llega a CA-16.5, se revisa TS-18 D1** | EN CURSO | 2026-11-29 | Recepción probada en el PC contra el `WebRtcPeer` real del puente (programa de prueba): video, audio, hápticos, eventos, entrada y NACK. Falta medir en el Steam Deck |
| T-602 | TS-18 | ~~Separar `StreamTransport` y `ChiakiTransport`~~: se descartó (TS-18 §1 como se implementó). El nodo alimenta los sinks de una `ChiakiSession` que se prepara y no se arranca; LAN e Internet no cambian | HECHO | 2026-11-29 | Menos riesgo que partir `StreamSession` |
| T-603 | TS-18 | `NodeTransport` (`gui/src/nodetransport.cpp`): señalización con el WebSocket de libdatachannel (sin QtWebSockets), H.264 con NACK y keyframe, audio Opus y hápticos por el canal `audio`, entrada v2, eventos del DualSense | EN CURSO | 2026-11-29 | `chiaki-node-tests`: 49 comprobaciones. Prueba de extremo a extremo contra el puente en el PC. Falta compilar la app Qt en Linux y probar con el PS5 |
| T-604 | TS-18, FS-16 | Interfaz: nodo de casa en Ajustes → Remote (con Probar), consolas del nodo en la lista, modo por consola con la cruceta izquierda / derecha, resumen del nodo en la sesión | EN CURSO | 2026-11-29 | Escrito sin compilar (no hay Qt en el PC). Las consolas se unen por nombre, no por MAC: PSN no da la MAC |
| T-605 | TS-18 | Empaquetado: `CHIAKI_ENABLE_NODE` (tri-estado) en CMake, Flatpak propio `io.github.domiciano.ChiakiNode` con libdatachannel v0.24.6, guía `STEAMOS_NODE_INSTALL.md` | EN CURSO | 2026-11-29 | Sin CI todavía. Falta la primera compilación en el Steam Deck |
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
| 2026-11-29 | Primera implementación en `chiaki-ng`, rama `steamos-node` (commit 7076b37e), y en el puente (2b5c67f). El puente reconoce clientes nativos: byte `2` en el canal `audio` (audio y hápticos crudos por ahí, eventos del DualSense por `control`) y entrada v2 con la orientación. El transporte de nodo se compiló y probó en el PC contra el `WebRtcPeer` real del puente; la parte Qt se compila por primera vez en el Steam Deck. |
