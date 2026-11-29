# devprogress · chiaki-ng Web v0.2.0 (remoto vía PSN)

Alcance: [ROADMAP](../ROADMAP.md#v020--remoto-vía-psn-opcional). Specs: FS-07, FS-08, FS-17, TS-08, TS-09, TS-19. Depende de que v0.1.0 esté cerrada. **Opcional desde el 2026-11-19:** el acceso remoto queda cubierto por el perfil Tailscale de v0.1.0 (ver [ROADMAP](../ROADMAP.md)).

## Tareas

| ID tarea | Spec | Descripción | Estado | Fecha | Notas |
|---|---|---|---|---|---|
| T-201 | TS-08 | `PsnAuth` en libcurl: URL de login, canje del código, ID de cuenta y refresco | EN CURSO | 2026-11-29 | `psnauth.cpp` (libcurl): URL con DUID, canje del código, ID de cuenta por `TOKEN_URL/<token>`, refresco 5 min antes. Pruebas: redirección, ID de cuenta, JSON. CA-07.1, CA-07.4 |
| T-202 | TS-08 | Persistencia en `/data/psn.json` (0600), cierre de sesión y logs sin secretos | EN CURSO | 2026-11-29 | `psn.json` en el directorio de datos, escrito de forma atómica. CA-07.5, CA-07.6 |
| T-203 | TS-08, FS-07 | Mensajes `psn.*` en la señalización | EN CURSO | 2026-11-29 | |
| T-204 | FS-07 | UI Ajustes → Cuenta PSN: abrir el login, pegar la URL, validar y ver el estado | EN CURSO | 2026-11-29 | Ajustes → Cuenta de PlayStation: abre la página de Sony en otra pestaña y se pega la dirección de la página en blanco. Revisado en Chrome (sin iniciar sesión). CA-07.1, CA-07.2 |
| T-205 | FS-07, FS-03 | El registro rellena el ID de cuenta desde PSN | PENDIENTE | | CA-07.3 |
| T-206 | TS-09, FS-08 | `psn.devices` con `chiaki_holepunch_list_devices`; sección "Consolas de tu cuenta PSN" | EN CURSO | 2026-11-29 | "Ver mis consolas" en Ajustes. CA-08.1 |
| T-207 | TS-09, FS-08 | Sesión remota con hole-punch (orden de `InitiatePsnConnection`) y DUID estable | EN CURSO | 2026-11-29 | `StreamSession::PsnConnectAndStart` en un hilo, mismo orden que chiaki-ng; cancelable. Falta probarlo con la cuenta del jugador. CA-08.2, CA-08.5 |
| T-208 | TS-09, FS-08 | Registro remoto con `holepunch_info` | PENDIENTE | | CA-08.6 |
| T-209 | TS-09 | Servicio `turn` (coturn) con el perfil `remote`, credenciales temporales e `ice.config` | PENDIENTE | | CA-08.3 |
| T-210 | FS-08 | Bitrate remoto aparte en Ajustes; indicador "Relé TURN" en el overlay | PENDIENTE | | |
| T-211 | TS-09 | Pruebas manuales E1 y E2, 30 minutos cada una | PENDIENTE | | CA-08.4 |
| T-212 | — | Actualizar `README.md` (puertos del router, perfil `remote`) | PENDIENTE | | |
| T-213 | TS-19, FS-17 | `connectionMode` por consola en el nodo y en la web (Automático / LAN / Tailscale / Internet), tarjeta con el modo y `connection` en `stats` y el overlay | EN CURSO | 2026-11-29 | CA-17.1, CA-17.5. Puente: 219 comprobaciones (`connection_modes`); vitest: 50 pruebas. Internet queda deshabilitado en el selector hasta T-207. Falta probarlo con la PS5 |
| T-214 | TS-19 | Web en LAN: candidato ICE con la IP LAN (`BRIDGE_LAN_IP`), uno solo por modo; HTTPS en la LAN con certificado de una CA local y guía para instalarlo | EN CURSO | 2026-11-29 | CA-17.2. `https://192.168.1.12:8443` responde con la CA local. Faltan las reglas de firewall de la LAN (administrador) y la prueba con la PS5 |
| T-215 | TS-19 | Nodo fuera de casa para el modo Internet de la web: mismo paquete, sin ajuste aparte (se descartó `BRIDGE_ROLE`) | EN CURSO | 2026-11-29 | CA-17.4. Falta instalarlo en el portátil del jugador |
| T-216 | TS-19, FS-17 | Modo Internet con datos móviles y sin Tailscale en las tres apps; medir si el router de casa (sin UPnP) deja abrir paso | PENDIENTE | | CA-17.4, CA-17.6, CA-17.7 |

## Trazabilidad de criterios de aceptación

| CA | Tarea(s) |
|---|---|
| CA-07.1 | T-201, T-204 |
| CA-07.2 | T-204 |
| CA-07.3 | T-205 |
| CA-07.4 | T-201 |
| CA-07.5, CA-07.6 | T-202 |
| CA-08.1 | T-206 |
| CA-08.2, CA-08.5 | T-207 |
| CA-08.3 | T-209 |
| CA-08.4 | T-211 |
| CA-08.6 | T-208 |
| CA-17.1, CA-17.5 | T-213 |
| CA-17.2 | T-214 |
| CA-17.3 | Funciona hoy |
| CA-17.4 | T-207, T-215, T-216 |
| CA-17.6 | T-208, T-216 |
| CA-17.7 | T-201, T-216 |

## Criterios de salida de la versión

- [ ] Todos los CA de FS-07, FS-08 y FS-17 verificados en la web.
- [ ] Sesión remota estable de 30 minutos (E1 y E2).
- [ ] Sin tokens en el navegador ni en los logs.
- [ ] Tag `web-v0.2.0` creado y `VERSION` en `0.3.0`.

## Bitácora

| Fecha | Entrada |
|---|---|
| 2026-11-19 | Se crean las specs de v0.2.0 (FS-07, FS-08, TS-08, TS-09). |
| 2026-11-19 | Versión marcada como opcional y de baja prioridad: el perfil Tailscale de v0.1.0 resuelve el acceso remoto. |
| 2026-11-29 | El jugador pide tres modos de conexión en la web, iOS y SteamOS: LAN, Tailscale e Internet (PSN). Revisado el código de chiaki-ng: inicio de sesión OAuth con la página de Sony (`psnaccountid.h`, `psntoken.cpp`, `PSNLoginDialog.qml`) y *hole punching* por los servidores de PSN (`lib/src/remote/holepunch.c`, `InitiatePsnConnection`). FS-17 y TS-19 los definen para las tres apps. En la web todo pasa por un nodo, porque el navegador no puede hablar Remote Play. El modo Internet deja de ser opcional. |
| 2026-11-29 | T-213 y T-214. Puente: `connectionMode` por consola (`settings`, `hosts.list`) y `connection` en `session.start` y en `stats`. El modo elige qué candidatos ICE se anuncian: LAN, Tailscale o los dos en Automático. Web: selector "Conexión" en los ajustes, modo en la tarjeta y línea "Conexión" en el overlay. HTTPS en la LAN (`https://192.168.1.12:8443`) con una CA local creada por `serve/make-lan-cert.ps1`. La IP LAN del PC es ahora 192.168.1.12 (Ethernet); la detección por la /24 del PS5 descarta ZeroTier (172.27.66.1), que también tiene puerta de enlace. La red Ethernet está como Pública en Windows, así que las reglas de firewall van con perfil Any. |
| 2026-11-29 | Modo Internet en el puente y la web (T-201 a T-207). Inicio de sesión en PlayStation como chiaki-ng: la página de Sony se abre en otra pestaña y el jugador pega la dirección de la página en blanco; el puente canjea el código (libcurl) y guarda solo los tokens en `psn.json`. La sesión por internet resuelve el DUID del PS5 con `chiaki_holepunch_list_devices` (por nombre, como chiaki-ng) y abre paso en un hilo (UPnP → sesión en PSN → oferta → inicio → paso de control) antes de `chiaki_session_start`. Puente: 235 comprobaciones; vitest: 51. No se probó con una cuenta real: iniciar sesión es del jugador. |
