# devprogress · stream-web v0.5.0 (app para iPhone y iPad)

Alcance: [ROADMAP](../ROADMAP.md#v050--app-para-iphone-y-ipad). Specs: FS-14, FS-15, TS-16, TS-17; modos de conexión de FS-17 y TS-19 (v0.2.0). Depende de v0.1.0; los gatillos adaptativos y la luz usan los mensajes de v0.3.0 (TS-10).

## Tareas

| ID tarea | Spec | Descripción | Estado | Fecha | Notas |
|---|---|---|---|---|---|
| T-501 | TS-16 | **Spike:** cáscara mínima (`WKWebView` + `CHHapticEngine`) que carga la app web y hace vibrar el DualSense con "Probar vibración"; `.ipa` sin firmar instalado con AltStore. **Puerta: si iOS no deja controlar el DualSense desde la cáscara, se revisa FS-14** | PENDIENTE | | Se compila en el Mac del jugador con Xcode (decidido 2026-11-21); sin fecha, después de v0.4.0 |
| T-502 | TS-16 | AltServer en el PC: iTunes e iCloud de Apple, inicio con Windows, sincronización por Wi-Fi del iPhone | PENDIENTE | | CA-14.6. Requiere al jugador: Apple ID en AltServer y Modo de desarrollador en el iPhone |
| T-503 | TS-16 | Puente JS ↔ nativo (`window.streamShell`, `postMessage`), `GamepadPoller` usa la cáscara si existe | PENDIENTE | | CA-14.1, CA-14.2, CA-14.5 |
| T-504 | TS-16 | Gatillos adaptativos (`GCDualSenseAdaptiveTrigger`), luz y número de jugador desde los mensajes de TS-10 | PENDIENTE | | CA-14.3, CA-14.4. Depende de que el puente mande `trigger_effects` y `led_color` (T-30x de v0.3.0) |
| T-505 | TS-16 | Aviso de caducidad de la firma en Consolas (`expiresAt`) y error de conexión con reintento | PENDIENTE | | A1, A3 |
| T-507 | TS-16, FS-14 | "App para iPhone" en Ajustes: guía de AltStore, botones `altstore://source` / `altstore://install`, `source.json` e `.ipa` servidos por `server.mjs` | PENDIENTE | | CA-14.8, CA-14.9, A5 |
| T-506 | TS-16, FS-14 | Latencia de la cáscara frente a Safari, con cámara | PENDIENTE | | CA-14.7 |
| T-509 | TS-17 | **Spike del modo LAN:** compilar `chiaki-lib` (OpenSSL, Opus) como XCFramework para iOS, conectar al PS5 en la Wi-Fi de casa y mostrar video con `AVSampleBufferDisplayLayer`; comprobar el descubrimiento unicast sin el *entitlement* de multicast. **Puerta: si `chiaki-lib` no compila o no conecta, se revisa FS-15** | PENDIENTE | | En el Mac del jugador |
| T-510 | TS-17, FS-15 | Pantalla de Consolas nativa: consolas del nodo, del iPhone y de PSN unidas por MAC o DUID, selector Automático / LAN / Tailscale / Internet | PENDIENTE | | CA-15.3 |
| T-511 | TS-17 | Sesión directa: video, audio con la cola de chiaki, entrada (`GCController`, teclado, táctil), hápticos, gatillos, diálogos | PENDIENTE | | CA-15.1, CA-15.4, CA-15.7 |
| T-508 | TS-17 | Puente: `hosts.export` (solo red de casa o Tailscale, con log sin claves) y `usage.add` para sesiones directas | PENDIENTE | | CA-15.2, CA-15.7 |
| T-512 | TS-17, TS-19 | Modo Internet: compilar curl, json-c y miniupnpc para iOS, inicio de sesión en PlayStation (`WKWebView` que intercepta la redirección), tokens en el Llavero, *hole punching* y registro por internet | PENDIENTE | | CA-15.6. Reemplaza la ruta de subred de Tailscale, descartada el 2026-11-29 |
| T-513 | TS-17, FS-15 | Latencia con cámara: LAN frente a Tailscale y frente a chiaki-ng de escritorio | PENDIENTE | | CA-15.5 |

## Trazabilidad de criterios de aceptación

| CA | Tarea(s) |
|---|---|
| CA-14.1, CA-14.2 | T-501, T-503 |
| CA-14.3, CA-14.4 | T-504 |
| CA-14.5 | T-503 |
| CA-14.6 | T-502 |
| CA-14.7 | T-506 |
| CA-14.8, CA-14.9 | T-507 |
| CA-15.1, CA-15.4 | T-509, T-511 |
| CA-15.2 | T-508 |
| CA-15.3 | T-510 |
| CA-15.5 | T-513 |
| CA-15.6 | T-512 |
| CA-15.7 | T-508, T-511 |

## Criterios de salida de la versión

- [ ] Todos los CA de FS-14 y FS-15 se cumplen en el iPhone del jugador con su DualSense.
- [ ] La app web en Safari sigue funcionando igual sin la cáscara.

## Bitácora

| Fecha | Nota |
|---|---|
| 2026-11-21 | Specs creadas. Motivo: ningún navegador de iOS puede hacer vibrar el mando (WebKit sin `vibrationActuator` en iOS). El jugador eligió AltStore con Apple ID gratuito: firma de 7 días renovada sola por AltServer en el PC. |
| 2026-11-21 | Decisión: la cáscara se compila en el Mac del jugador con Xcode, no en GitHub Actions. v0.5.0 queda en espera hasta que el jugador lo indique. |
| 2026-11-29 | El jugador pide que la app de iPhone elija entre el nodo (PC de casa) y una conexión directa al PS5, como chiaki o PS Remote Play. Se añaden FS-15 y TS-17: modo Directo con `chiaki-lib` compilada para iOS, VideoToolbox y la cola de audio de chiaki. El repositorio pasa a llamarse `stream-ios`. Sigue en espera hasta que el jugador lo indique. |
| 2026-11-29 | Tres modos de conexión (FS-17): LAN (`chiaki-lib` directo), Tailscale (la cáscara con el nodo) e Internet (`chiaki-lib` con PSN, como PS Remote Play). Se descarta la ruta de subred de Tailscale para llegar directo al PS5: fuera de casa con Tailscale se usa el nodo, y sin Tailscale se usa Internet. |
