# devprogress · chiaki-ng Web v0.1.0 (MVP LAN)

Alcance: [ROADMAP](../ROADMAP.md#v010--mvp-lan). Specs: FS-01..FS-06, TS-00..TS-07, TS-13.

Estados: `PENDIENTE`, `EN CURSO`, `HECHO`, `BLOQUEADO`.

## Tareas

| ID tarea | Spec | Descripción | Estado | Fecha | Notas |
|---|---|---|---|---|---|
| T-01 | TS-00, TS-03 | **Spike de viabilidad** (en el host Windows de casa, ver T-26): un binario mínimo con `chiaki-lib` + libdatachannel inicia una sesión con un PS5 (con la `regist_key` del cliente de escritorio) y una página HTML mínima reproduce el video H.264 por WebRTC. Medir el salto de latencia y validar el `profile-level-id`, SPS/PPS y el signo de los ejes. **Puerta: si falla, se detiene la versión.** | HECHO | 2026-11-19 | Local (navegador en el host, por la IP de Tailscale). Falta repetir desde la tablet por Tailscale (T-25/T-27) y el signo de los ejes con un mando real (T-23) |
| T-02 | TS-02 | Esqueleto de `chiaki-web-bridge/`: CMake con `add_subdirectory` de la raíz, opciones sin GUI/CLI/FFmpeg, `FetchContent` de libdatachannel y nlohmann/json, binario `chiaki-web-bridge` | HECHO | 2026-11-19 | MSYS2 UCRT64, libdatachannel v0.24.6 por FetchContent |
| T-03 | TS-02, TS-03 | `SignalServer`: WebSocket en `:8090`, despacho JSON, errores y `GET /health` | HECHO | 2026-11-19 | WebSocket y despacho hechos; falta `GET /health` (el WebSocketServer de libdatachannel no sirve HTTP); `/health` lo sirve `serve/server.mjs` (comprueba que el puente acepta conexiones) |
| T-04 | TS-02 | `HostStore` y `SettingsStore`: `/data/hosts.json` (0600) y `/data/settings.json` | HECHO | 2026-11-19 | `--import-desktop`; 0600 solo fuera de Windows |
| T-05 | TS-02, FS-02 | `DiscoveryService` (broadcast + sondeo unicast de `BRIDGE_MANUAL_HOSTS` y de los hosts agregados por IP) y `WakeService`, con empuje de `hosts.updated` | HECHO | 2026-11-19 | CA-02.1..CA-02.4, CA-02.6; Despertar desde reposo verificado: 8,8–9,2 s |
| T-06 | TS-02, FS-03 | `RegistService` (`regist.start` → `regist.result`), sin registrar el PIN en los logs | EN CURSO | 2026-11-19 | CA-03.1, CA-03.2, CA-03.4, CA-03.5; Implementado; sin probar con un PIN real |
| T-07 | TS-02, TS-03, FS-04 | `StreamSession` + `WebRtcPeer`: oferta, ICE, track H.264 (NACK, SR, PLI → IDR) y track Opus | HECHO | 2026-11-19 | CA-04.1..CA-04.5; Video y audio verificados con el PS5 |
| T-08 | TS-03, FS-04 | DataChannel `control`: home, teclado, rumble, stats, PIN de login, `goto_bed` y fin de sesión | EN CURSO | 2026-11-19 | CA-04.6, CA-04.8; Implementado; falta probar teclado, rumble y PIN de login |
| T-09 | TS-03, FS-05 | DataChannel `input`: decodificador binario v1 → `chiaki_session_set_controller_state`, descartando las secuencias viejas | HECHO | 2026-11-19 | Cruceta verificada en el menú del PS5 |
| T-10 | FS-04 | Cierre de sesión al caerse el WebSocket o el peer; una sola sesión a la vez | EN CURSO | 2026-11-19 | CA-04.7; Implementado; falta la prueba de CA-04.7 |
| T-11 | TS-04 | Esqueleto de `frontend/` (Vite + React + TS), router, `types/protocol.ts` y `SignalClient` | HECHO | 2026-11-19 | Vite 8, React 18, TS 5.9 estricto |
| T-12 | TS-04, FS-02, FS-03 | Vistas Consolas y Registro | HECHO | 2026-11-19 | CA-02.5, CA-03.3; "Despertar y conectar" + "Agregar por IP" verificados con el PS5; registro con PIN sin probar |
| T-13 | TS-04, FS-04 | `StreamView`: `StreamPeer`, pantalla completa, `jitterBufferTarget`, `StatsOverlay`, `PinDialog`, `OnScreenKeyboardDialog`, diálogo de salida | HECHO | 2026-11-19 | CA-04.9; Verificado con el PS5: 720p60, jitter buffer ~8 ms, ruta en el overlay; PIN y teclado sin probar con el PS5 |
| T-14 | TS-05, FS-05 | `GamepadPoller`, mapeo, zona muerta, `inputCodec`, atajos y respaldo de teclado | EN CURSO | 2026-11-19 | CA-05.1, CA-05.2, CA-05.3, CA-05.5, CA-05.7; Implementado y probado con vitest; falta un DualSense real (T-23) |
| T-15 | TS-05, FS-05 | Rumble con `vibrationActuator` | EN CURSO | 2026-11-19 | CA-05.4; Implementado; falta un mando real |
| T-16 | TS-04, FS-06 | Vista Ajustes (`settings.get/set` + `localStorage`) | HECHO | 2026-11-19 | CA-06.1..CA-06.4;  |
| T-17 | TS-04, FS-01 | Vista "Acerca de" (versión y enlace AGPL); verificar que no hay secretos en el navegador | HECHO | 2026-11-19 | CA-01.4, CA-01.5; Sin secretos en el navegador: la lista de consolas no lleva claves (prueba del puente) |
| T-18 | TS-06, FS-01 | `docker-compose.yml`, Dockerfiles, `nginx.conf`, `.env.example`, `.dockerignore`, `.gitignore` (certs, htpasswd) | PENDIENTE | | CA-01.1, CA-01.2, CA-01.3 |
| T-19 | TS-06 | Documentar la alternativa `macvlan` (`docker-compose.macvlan.yml`) | PENDIENTE | | |
| T-20 | TS-07 | Pruebas del puente (input, señalización, stores) y vectores compartidos en `shared/fixtures/input-v1.json` | EN CURSO | 2026-11-20 | `chiaki-web-bridge-tests` (179 comprobaciones, incluidos los ajustes por consola y el historial de consumo) y `input-v1.json` |
| T-21 | TS-07 | Pruebas `vitest` del frontend (mapeo, zona muerta, codec, `SignalClient`) | HECHO | 2026-11-19 | 32 pruebas, incluidos los vectores compartidos `input-v1.json` |
| T-22 | TS-07 | Job de CI opcional `web` (frontend + puente) | PENDIENTE | | |
| T-23 | TS-07 | Ejecutar la lista de prueba manual con un PS5 real (12 puntos) y registrar los resultados aquí | PENDIENTE | | CA-04.10, CA-05.6, CA-05.8 |
| T-24 | — | Guía de instalación en `README.md` (submódulos, `.env`, certificados, htpasswd, firewall) | EN CURSO | 2026-11-19 | Guía de Windows nativo + Tailscale en `README.md`; falta la de Linux/docker (T-18) |
| T-25 | TS-06, FS-01 | Perfil Tailscale: `tailscale serve` o `tailscale cert`, `BRIDGE_ANNOUNCE_IP` con la IP de Tailscale, `auth_basic` opcional, ACL de la tailnet y prueba desde un celular en datos móviles | EN CURSO | 2026-11-19 | CA de TS-06 (perfil Tailscale), FS-01 R4; `serve/server.mjs` + `start-windows.ps1`; Serve/HTTPS activado y reglas del firewall reemplazadas (2026-11-20); jugado desde un iPhone fuera de casa (Wi-Fi del trabajo), por DERP. Falta la prueba en datos móviles |
| T-27 | TS-06, TS-03, FS-04 | **Ruta directa de Tailscale:** quitar el doble NAT o reenviar 41641/UDP (Movistar → TP-Link → TUF) con puerto fijo en `tailscaled`; ICE con un único candidato en `100.75.89.61` (`BRIDGE_BIND_IP`); `tsPath` en `stats` y aviso de DERP en la UI. Verificar `tailscale ping domi` directo desde un celular en datos móviles | PENDIENTE | | CA-04.11, CA de ruta directa de TS-06 |
| T-28 | TS-03, TS-04, FS-04 | **Safari / iOS:** oferta H.264 con tres perfiles (perfil del PS5, `640c`, `42e0`) y envío con el payload type aceptado; permiso de micrófono en WebKit para que ICE use la interfaz de Tailscale | HECHO | 2026-11-20 | CA-04.10 (Safari de iOS); verificado en un iPhone: `640c28`, 720p60 |
| T-29 | TS-02, TS-03, TS-04, FS-06, FS-02 | Ajustes de stream por consola (`settings.get/set` con `hostId`, `settings.reset`, `hosts` en `settings.json`, página `/hosts/:hostId/settings`) y pestaña Agregar con el formulario por IP | EN CURSO | 2026-11-20 | CA-06.5, CA-06.6; implementado y con pruebas del puente; falta verificar 1080p con el PS5 |
| T-30 | TS-04, FS-04 | Stream en móvil: barra de herramientas con iconos (fila en vertical, columna a la izquierda en horizontal), Desconectar y Suspender PS5 directos, aviso de DERP en las estadísticas, app web para iOS (manifest, iconos, safe areas) y ayuda de pantalla completa en iPhone | HECHO | 2026-11-20 | Verificado en el iPhone: barras de la app web y barra lateral en horizontal |
| T-32 | TS-02, TS-03, TS-04, TS-05, FS-06, FS-05 | Consumo de datos por consola con historial de sesiones (`usage.json`, `usage.get/tag/reset`, `usage` en `session.ended`, pregunta "Wi-Fi o datos" al terminar, datos de la sesión en las estadísticas); "Olvidar consola" con confirmación en la página de la consola; teclado como mando (mapeo de TS-05, Esc = PS) con interruptor Mando/Teclado en la barra del stream | EN CURSO | 2026-11-20 | CA-06.7, CA-06.8; 179 comprobaciones del puente y 34 pruebas de vitest; falta probarlo con el PS5 (pregunta al terminar, historial real, teclado) |
| T-31 | TS-03, TS-04, FS-06 | **Relé de video opcional por consola (TURN):** por defecto la app no usa ningún relé propio (Tailscale directo o DERP). En los ajustes de cada consola, una opción "Relé de video: Ninguno / Bogotá (TURN)" hace que esa sesión use un `coturn` en una VM Always Free de Oracle (`sa-bogota-1`) dentro de la tailnet: `iceServers` con el TURN en el puente y el navegador, y `iceTransportPolicy: relay` en esa sesión. No se usa el Peer Relay de Tailscale, porque es de toda la tailnet y no se puede elegir por consola. Si el TURN no responde, la app lo indica | PENDIENTE | | Motivo: Icesi y los datos móviles tienen NAT difícil y el router de Movistar no permite abrir puertos (sin UPnP para el usuario), así que van por DERP Miami (~125–155 ms). VM pendiente: A1.Flex sin capacidad en Bogotá (2026-11-20) |
| T-33 | FS-06, TS-03, TS-04 | **Bitrate claro:** "Automático (N kbps a <resolución>)", el manual empieza en el valor automático, aviso si es menor, `targetKbps` en `stats` y "máx." en el overlay | HECHO | 2026-11-21 | CA-06.9, CA-06.10 con pruebas de vitest; en el menú del PS5 a 1080p el overlay marcó ~325 kbps con máx. 15.000. Motivo: la cifra del overlay es la medida (varía con la escena) y el manual empezaba en 10.000, menos que el automático de 1080p (15.000) |
| T-34 | TS-05, TS-03, FS-05, FS-06 | **Vibración de los juegos de PS5:** `haptics_sink` en el puente convertido a `rumble` (como `PushHapticsFrame` del escritorio), `source` en `rumble`, efecto que dura hasta el siguiente nivel en el navegador e intensidad local en Ajustes | EN CURSO | 2026-11-21 | CA-05.9, CA-05.10. Implementado (`HapticsRumble`, pruebas del puente y de vitest); falta probarlo con un DualSense y un juego de PS5. Adelanta T-305 de v0.3.0. Hoy los juegos de PS5 no vibran porque `enable_dualsense` desvía la vibración al audio háptico |
| T-35 | TS-13, FS-04, FS-06 | **Latencia mínima:** `playout-delay 0/0` en el video, prioridad por consola (Latencia mínima / Fluidez), muestreo del mando cada 4 ms y teclado en el mismo evento, desglose de la latencia en el overlay y medición con cámara | EN CURSO | 2026-11-21 | CA-04.12 verificado con Playwright (`e2e/latency.spec.ts`). Falta CA-04.13 (cámara frente al cliente de escritorio) |
| T-26 | TS-00 | Decidir cómo correr el puente en el host Windows (A: WSL2 `mirrored`, B: nativo, C: arranque dual). Validar broadcast de descubrimiento, UDP entrante y firewall; si el broadcast no cruza, agregar host por IP manual a FS-02. Se hace junto con T-01. | HECHO | 2026-11-19 | Opción B: puente nativo con MSYS2. WSL no está instalado y Docker agregaría NAT entre la tailnet y el puente |
| T-36 | TS-13, FS-04, FS-05, FS-06 | **Prioridad "Equilibrado" y barra plegable:** tres prioridades (Latencia mínima / Equilibrado por defecto / Fluidez), colchón del audio y aviso de sonido atrasado en el overlay; la barra del stream se recoge en una tuerca azul tras 10 s sin tocar la pantalla; "Probar vibración" en Ajustes y aviso de que iOS no permite vibrar el mando | EN CURSO | 2026-11-21 | CA-04.14, CA-04.15. Motivo: con "Latencia mínima" el sonido se atrasaba con pérdidas en el iPhone, y la vibración no llegaba al DualSense en Safari de iPhone (WebKit no tiene `vibrationActuator` en iOS) |

## Trazabilidad de criterios de aceptación

| CA | Tarea(s) |
|---|---|
| CA-01.1, CA-01.2, CA-01.3 | T-18, T-23 |
| CA-01.4, CA-01.5 | T-17 |
| CA-02.1..CA-02.4 | T-05, T-23 |
| CA-02.5 | T-12 |
| CA-03.1, CA-03.2, CA-03.4, CA-03.5 | T-06, T-23 |
| CA-03.3 | T-12 |
| CA-04.1..CA-04.5 | T-07, T-23 |
| CA-04.6, CA-04.8 | T-08 |
| CA-04.7 | T-10 |
| CA-04.9 | T-13 |
| CA-04.10 | T-23 |
| CA-04.11 | T-27 |
| CA-02.6, CA-02.7 | T-05, T-12, T-23 |
| CA-05.1, CA-05.2, CA-05.3, CA-05.5, CA-05.7 | T-09, T-14, T-23 |
| CA-05.4 | T-15 |
| CA-05.6, CA-05.8 | T-01, T-23 |
| CA-06.1..CA-06.4 | T-16 |
| CA-06.5, CA-06.6 | T-29, T-23 |
| CA-06.7, CA-06.8 | T-32, T-23 |
| CA-06.9, CA-06.10 | T-33 |
| CA-05.9, CA-05.10 | T-34, T-23 |
| CA-04.12, CA-04.13 | T-35, T-23 |
| CA-04.14, CA-04.15 | T-36 |

## Criterios de salida de la versión

- [ ] T-01 (spike) en HECHO, con las mediciones registradas en la bitácora.
- [ ] Todos los CA de FS-01 a FS-06 verificados con un PS5 real (T-23).
- [ ] `docker compose up -d --build` funciona en el host de la LAN (TS-06), con la opción elegida en T-26.
- [ ] Perfil Tailscale: un celular en datos móviles abre `https://domi.tailbd1455.ts.net` con un certificado válido y juega (T-25).
- [ ] La ruta de Tailscale entre ese celular y el host es directa, no DERP (T-27).
- [ ] Latencia comparable a la del cliente de escritorio en la misma red, ±15 ms.
- [ ] `chiaki-unit`, las pruebas del puente y `vitest` en verde.
- [ ] Tag `web-v0.1.0` creado y `VERSION` en `0.2.0`.

## Bitácora

| Fecha | Entrada |
|---|---|
| 2026-11-19 | Se crean las specs de v0.1.0 (FS-01..FS-06, TS-00..TS-07). Decisión de arquitectura: React/TS + puente C++ con `chiaki-lib` + WebRTC, desplegado con docker-compose. |
| 2026-11-19 | Se adopta el **perfil Tailscale** como acceso principal: la web se despliega en un PC Windows de casa (ASUS TUF F15) y los clientes entran por la tailnet. Se agregan T-25 y T-26. La v0.2.0 (PSN) pasa a ser opcional. Se descarta usar un servidor fuera de la LAN del PS5. |
| 2026-11-19 | Verificación de red en el host (`domi`, TUF F15): Tailscale `100.75.89.61` / `domi.tailbd1455.ts.net`. El PS5 `PS5-315` está en `192.168.1.2` (Movistar) y el host en `192.168.0.150` (TP-Link): doble NAT, el broadcast no llega y el unicast sí (1 ms). `tailscale netcheck`: NAT fácil, UPnP en el TP-Link, DERP más cercano Miami a 87,7 ms. Se corrige la topología en las specs, el host por IP manual entra en v0.1.0 (FS-02 R4) y se agrega T-27 (ruta directa, sin DERP). Los certificados HTTPS de Tailscale aún no están activados. |
| 2026-11-19 | **Spike T-01 superado** (puente nativo en el host, Chrome en el mismo host por la IP de Tailscale): despertar → lista en 8,8–9,2 s; primer frame 4,1–4,7 s después de "Conectar"; 1280×720 a 60 fps, H.264 `4d4028` (Main 4.0) aceptado sin transcodificar; 0 frames perdidos; decodificación 0,4 ms; jitter buffer ~8 ms (objetivo 11 ms); cruceta enviada por el DataChannel `input` y aplicada en el PS5. Dos correcciones salieron del spike: crear el peer fuera del hilo de Takion (antes se perdían ~59 frames) y separar el `msid` del audio (antes el jitter buffer crecía hasta 78 ms por lip-sync). Pendiente: medir desde la tablet por Tailscale, el signo de los ejes con un mando real y la latencia de extremo a extremo con cámara. Windows creó reglas de **bloqueo** del firewall para `chiaki-web-bridge.exe`; hay que reemplazarlas con permisos de administrador. |
| 2026-11-19 | Frontend React (T-11..T-17) completo. Prueba de punta a punta en Chrome headless contra el PS5 en reposo: "Despertar y conectar" → stream en 10,9 s y video en 16,1 s desde el clic; 720p60, 0 pérdidas, jitter buffer 8,2 ms, latencia estimada 9 ms; "Salir y poner la PS5 en reposo" la deja en reposo. Servidor web nativo `serve/server.mjs` (estáticos, `/signal`, `/health`, redirección de la IP al nombre `*.ts.net`). `tailscale serve` pide activar Serve en la tailnet (acción del dueño). |
| 2026-11-20 | Primer uso desde un iPhone (Safari y app web) fuera de casa por la tailnet. Tres fallos y sus arreglos: (1) `run-windows.ps1` moría al arrancar porque Windows PowerShell 5.1 convierte el stderr redirigido de un ejecutable en error terminante con `$ErrorActionPreference = 'Stop'`; (2) Safari rechazaba la línea de video por el perfil Main `4d4028` (ahora se ofrecen `640c`/`42e0`, acepta `640c28`); (3) WebKit no reunía candidatos en la interfaz de Tailscale (solo un `.local` de la Wi-Fi), arreglado con el permiso de micrófono. La ruta fue DERP (Miami, ~115 ms) desde la Wi-Fi del trabajo; en casa el lado del host es NAT fácil con UPnP. Se agregan T-28..T-30: ajustes por consola (FS-06 R3), pestaña Agregar, barra de herramientas con iconos y app web para iOS. |
| 2026-11-20 | Ruta de Tailscale: el host pasa a red simple (TP-Link en modo punto de acceso; el PC queda en `192.168.1.3`, misma red que el PS5). El router de Movistar (Askey RTF8115VW) no ofrece reenvío de puertos ni UPnP al usuario `admin`, así que la casa queda con NAT fácil pero cerrado. Icesi (`MappingVariesByDestIP: true`) y los datos móviles van por DERP Miami (~125 ms y ~155 ms). Decisión: la app funciona por defecto sin relé propio, y un TURN en una VM de Bogotá queda como opción por consola (T-31). |
| 2026-11-21 | En casa la latencia estimada es ~30 ms. Se especifica TS-13 (latencia mínima: `playout-delay`, prioridad por consola, muestreo del mando a 4 ms, desglose y medición con cámara) y se agregan T-33 (bitrate claro: la cifra del overlay es la medida y el manual empezaba por debajo del automático de 1080p), T-34 (los juegos de PS5 no vibraban: `enable_dualsense` manda la vibración como audio háptico y el puente no registraba el `haptics_sink`) y T-35. Los gatillos adaptativos siguen en v0.3.0 (WebHID, solo Chrome/Edge de escritorio). |
| 2026-11-21 | La app y los puentes pasan a repositorios hermanos: `stream-web` (este), `chiaki-web-bridge` y `moonlight-web-bridge`, junto a `chiaki-ng`; el historial de `web/` se conserva con `git subtree split`. Implementados T-33, T-34 y T-35 (puente: 195 comprobaciones; vitest: 41 pruebas). **Prueba de latencia con Playwright** (`e2e/latency.spec.ts`) en el host, Chrome 1280×720 contra el PS5 a 1080p60 por la IP de Tailscale local; 16 pulsaciones de la cruceta en el menú del PS5, midiendo hasta el frame que cambia: *Latencia mínima* (playout-delay 0/0 aceptado por Chrome): jitter buffer 2,1 ms, decodificación 4 ms, **tecla → frame 118 ms** de mediana (p90 123), de los que 108 ms son hasta que llega el último paquete del frame. *Fluidez*: jitter buffer 78 ms, tecla → frame 133 ms (p90 142). La app agrega ~10 ms (decodificación y pintado); el resto es el camino del mando hasta el PS5, su respuesta y la codificación, que hay que comparar con el cliente de escritorio (CA-04.13). Dos sesiones seguidas necesitan ~15 s: el PS5 responde "Remote Play already in use" si se reconecta enseguida. |
| 2026-11-21 | T-36. En el iPhone, "Latencia mínima" dejaba el sonido atrasado con pérdidas y la vibración no llegaba al DualSense en Safari. Causa del sonido: el audio va en su propio stream (sin lip-sync) y con `playout-delay 0/0` el video no espera nada mientras el colchón del audio crece. Medido con Playwright en el host (overlay, 15 s por prioridad): *Latencia mínima* video 2–3 ms frente a audio 61–65 ms (sonido ~60 ms atrasado incluso en LAN); *Equilibrado* video 77 ms, audio 63 ms; *Fluidez* video 79 ms, audio 61 ms. "Equilibrado" (la configuración anterior a TS-13) pasa a ser el valor por defecto. Se probó lip-sync en "Fluidez": el video quedó ~570 ms atrasado (las marcas de tiempo de audio y video no comparten referencia) y se descartó. La medición tecla → frame no se repitió: la PS5 tenía un juego abierto y la prueba (que pulsa la cruceta) solo debe correr en la pantalla de inicio; ahora falla con ese mensaje y siempre cierra la sesión. Barra plegable verificada con `e2e/toolbar.spec.ts` (vertical y horizontal). Vibración: WebKit no implementa `vibrationActuator` en iOS, así que ningún navegador del iPhone puede hacer vibrar el mando; Ajustes tiene "Probar vibración". |
| 2026-11-21 | En el iPad en horizontal la columna de la barra encogía el video (la pantalla es más alta que 16:9 y la imagen ya tenía franjas negras arriba y abajo). La barra solo va en columna lateral si la pantalla es más ancha que 16:9 (teléfonos en horizontal); si no, va en fila debajo del video, en la franja negra. Medido con los estilos reales: el video ocupa el 100 % del tamaño posible en iPad Air, iPad Pro 12,9", iPad 4:3 (horizontal y vertical) e iPhone (horizontal y vertical). |
| 2026-11-21 | En el iPhone, como app de la pantalla de inicio, la barra (y la tuerca al plegarse) quedaba cortada por una franja gris abajo: con la barra de estado translúcida, iOS deja el área visible más corta que la pantalla y no pinta lo que queda por debajo, así que la vista a `100lvh` metía la barra en esa franja. La vista vuelve a ocupar solo el área visible y la franja se pinta de negro con el fondo de la página durante la sesión. |
