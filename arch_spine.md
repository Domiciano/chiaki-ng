# Espina de arquitectura · chiaki web en casa

```
Chiaki web (navegador) <> Tailscale (túnel directo) <> TUF F15 "domi" 100.75.89.61 <> PS5 192.168.1.2
```

Este es el resumen de cómo queda desplegada chiaki web para uso personal. El detalle está en las specs ([`specs/`](specs/README.md)), en especial TS-01, TS-03, TS-06 y TS-00 de v0.1.0. Si este documento y una spec no coinciden, manda la spec, y este archivo se corrige.

## 1. Vista general

```
FUERA DE CASA (trabajo / datos móviles)
  DualSense ──Bluetooth──▶ Celular / tablet / portátil
                             ├─ Navegador: UI chiaki web + Gamepad API + RTCPeerConnection
                             └─ App Tailscale
                                   ║
                                   ║  Tailscale: túnel WireGuard, objetivo SIEMPRE directo
                                   ║  (DERP = respaldo degradado, ver §5b)
                                   ║
CASA                               ▼
  TUF F15 "domi" (Windows, Ethernet al TP-Link 192.168.0.150,
                  100.75.89.61 = domi.tailbd1455.ts.net)
    ├─ :443 HTTPS ───────▶ web (nginx): estáticos de la UI + proxy /signal
    │                                        │ WebSocket (localhost:8090)
    │                                        ▼
    └─ :50000-50100 UDP ─▶ bridge (C++ + chiaki-lib), red del host
                                             │ TCP 9295 · UDP 9296/9297 · 9302 unicast
                                             ▼
              TP-Link 192.168.0.1 (NAT) ──▶ Movistar 192.168.1.1 ─── PS5 "PS5-315" 192.168.1.2
```

## 2. Invariantes (lo que no cambia)

1. **El puente vive en la red de casa, a un salto de router del PS5.** El TUF F15 está por cable en el TP-Link (`192.168.0.0/24`), que cuelga del Movistar, donde está la consola (`192.168.1.0/24`). El TUF alcanza al PS5 por unicast (1 ms, verificado el 2026-11-19), pero **el broadcast de descubrimiento no cruza** el TP-Link: el PS5 se agrega por IP (FS-02). El puente nunca habla con el PS5 a través de internet, así que no usa PSN ni el hole punching de Sony.
2. **El navegador nunca habla con el PS5.** Solo habla con el TUF: la UI y la señalización por HTTPS/WSS, y el media por WebRTC.
3. **Todo el acceso de los clientes pasa por Tailscale, también en casa.** El cliente entra a `https://domi.tailbd1455.ts.net` (100.75.89.61), y la UI, la señalización y el media WebRTC viajan por el túnel. No hay TURN ni nada de chiaki expuesto a internet. La única excepción permitida es reenviar el puerto WireGuard de Tailscale (UDP 41641) para favorecer la ruta directa (§5b).
3b. **La ruta del túnel debe ser directa, no DERP.** El DERP más cercano (Miami) está a ~88 ms de casa: pasar por él suma del orden de 90–180 ms de ida y vuelta y rompe el criterio de latencia de ±15 ms. DERP se tolera solo como respaldo, y la UI lo avisa.
4. **Video y audio pasan sin transcodificar.** H.264 y Opus del PS5 se reempaquetan en RTP; el puente no decodifica.
5. **Los secretos viven solo en el host.** La `regist_key`, `morning` y, si alguna vez se usan, los tokens PSN, están en el volumen del puente. El navegador no guarda ningún secreto.
6. **Una sola sesión de stream a la vez.** Uso personal, sin escalado.
7. **HTTPS siempre**, con el certificado `*.ts.net` que emite Tailscale. Es obligatorio para la Gamepad API, WebHID y el micrófono.

## 3. Capas y responsabilidades

| Capa | Dónde corre | Responsabilidad | Spec |
|---|---|---|---|
| UI chiaki web | Navegador del cliente | Vistas (Consolas, Registro, Stream, Ajustes), lectura del control, reproducción WebRTC | TS-04, TS-05 |
| Control Bluetooth | Emparejado al **dispositivo cliente** | DualSense/DS4 leído con la Gamepad API (WebHID en v0.3.0, solo en escritorio) | FS-05, TS-05 |
| Tailscale | Cliente y TUF | Túnel WireGuard cifrado, NAT traversal y relé DERP de respaldo, nombre `*.ts.net` y certificado | TS-06 (perfil Tailscale) |
| `web` (nginx) | TUF, contenedor | Estáticos de la UI y proxy de `/signal` hacia el puente. TLS propio o detrás de `tailscale serve` | TS-06 |
| `bridge` (C++) | TUF, red del host | Descubrimiento, despertar, registro, sesión con el PS5 (`chiaki-lib`), peer WebRTC, persistencia | TS-02, TS-03 |
| PS5 | LAN de casa | Servidor de Remote Play | — |

## 4. Flujos

**Escenario objetivo:** el PS5 está en **modo de reposo**, el TUF encendido (con Tailscale y el puente activos), y el jugador, fuera de casa o en casa, tiene una tablet con Tailscale y un mando DualSense/DS4 emparejado **por Bluetooth a la tablet**. La web muestra el video y el mando controla el PS5.

**Requisitos en el PS5** (una sola vez): *Ajustes → Sistema → Ahorro de energía → Funciones disponibles en modo de reposo*: "Mantener conexión a internet" y "Permitir encender la PS5 desde la red" activados; *Uso a distancia* activado; consola registrada en el puente (FS-03); IP fija `192.168.1.2` reservada en el Movistar.

**Despertar el PS5:**

1. La lista de Consolas muestra el PS5 "En reposo": el puente lo sondea por unicast en `192.168.1.2:9302` y en reposo responde `620 Server Standby`.
2. El jugador pulsa "Despertar". El puente envía el paquete `WAKEUP` (unicast a 9302/UDP, con la clave de registro), que cruza el TP-Link igual que el sondeo.
3. En menos de 60 s el estado pasa a "Lista" (FS-02 CA-02.3) y se habilita "Conectar". Opción de la UI: "Conectar" sobre una consola en reposo despierta y conecta en un solo paso.

**Arranque de una sesión:**

1. El cliente abre `https://domi.tailbd1455.ts.net` (si escribe `100.75.89.61`, se le redirige a ese nombre: con la IP no hay certificado válido ni contexto seguro, y la Gamepad API no funciona). La petición viaja por Tailscale y llega a nginx, que entrega la UI.
2. La UI abre `wss://…/signal`, que nginx pasa al puente. Con `hosts.list`, el puente devuelve el PS5, que sondea por unicast en `192.168.1.2:9302` (host manual).
3. Al pulsar "Conectar", `session.start`:
   - El puente abre la sesión con el PS5 por LAN (TCP 9295 para el control, UDP 9296 para Takion).
   - El puente crea el peer WebRTC y envía `sdp.offer`, con **un único candidato ICE** `host` en `100.75.89.61` (`BRIDGE_ANNOUNCE_IP`). No se ofrecen candidatos de Ethernet, Wi-Fi ni ZeroTier, ni mDNS, ni STUN.
4. El navegador responde con `sdp.answer`. ICE se conecta por el túnel y empieza el media.

**Durante el juego:**

| Dirección | Contenido | Transporte entre el cliente y el TUF | Transporte entre el TUF y el PS5 |
|---|---|---|---|
| PS5 → cliente | Video H.264, audio Opus | WebRTC RTP, paquetes de unos 1200 bytes (la MTU de Tailscale es 1280) | Takion UDP 9296 |
| Cliente → PS5 | Estado del control (56 bytes, estado completo) | DataChannel `input`, no fiable | Takion (`chiaki_session_set_controller_state`) |
| PS5 → cliente | Vibración, teclado, fin de sesión | DataChannel `control`, fiable | Eventos de `chiaki-lib` |
| Cliente → PS5 | Home, texto, apagar | DataChannel `control` | `chiaki_session_*` |

## 5. Puertos

| Equipo | Puerto | Para qué | Expuesto a |
|---|---|---|---|
| TUF | 443/TCP | UI y `/signal` (HTTPS) | Solo la tailnet |
| TUF | 8090/TCP | Señalización del puente | Solo localhost (nginx) |
| TUF | 50000–50100/UDP | Media WebRTC | Solo la interfaz de Tailscale (regla de firewall de Windows) |
| PS5 | 9295/TCP+UDP, 9296/UDP, 9297/UDP, 9302/UDP | Remote Play | Solo la LAN |
| Router Movistar | 41641/UDP → TP-Link (opcional, §5b) | Ruta directa de Tailscale | Internet (solo WireGuard de Tailscale) |
| TP-Link | 41641/UDP → TUF (UPnP de Tailscale o regla fija) | Ruta directa de Tailscale | Lo que entre del Movistar |

## 5b. Ruta directa de Tailscale (latencia)

Medido en el TUF el 2026-11-19 con `tailscale netcheck`: UDP sí, IPv4 pública `191.111.224.95`, `MappingVariesByDestIP: false` (NAT "fácil"), port mapping por UPnP del TP-Link, DERP más cercano Miami a 87,7 ms, sin IPv6.

El lado de casa es un **doble NAT** (TP-Link detrás del Movistar). UPnP abre el puerto en el TP-Link, pero no en el Movistar, así que el TUF no es alcanzable desde fuera sin hole punching. Si el cliente está detrás de un NAT difícil (CGNAT de datos móviles, Wi-Fi corporativa), el hole punching puede fallar y Tailscale cae a DERP. Medidas, de más a menos impacto:

1. **Quitar un nivel de NAT en casa:** poner el TP-Link en modo punto de acceso (o el Movistar en modo bridge). Así el TUF y el PS5 quedan en la misma subred, el broadcast vuelve a funcionar, y UPnP abre el puerto en el único NAT.
2. **Si se mantiene el doble NAT:** fijar el puerto de Tailscale en el TUF (`tailscaled` con `--port=41641`, o `TS_PORT` en el servicio) y reenviar UDP 41641 en el Movistar hacia la IP WAN del TP-Link, y en el TP-Link hacia `192.168.0.150` (UPnP o regla fija con IP reservada). Con un puerto público estable, la ruta es directa aunque el cliente esté detrás de un NAT difícil.
3. **En el TUF:** solo Ethernet activo durante el juego (el Wi-Fi `192.168.0.177` en la misma subred duplica endpoints), y ZeroTier sin rutas que se solapen con Tailscale. Desactivar el ahorro de energía de la tarjeta de red.
4. **En los clientes:** sin exit node ni otra VPN activa durante el juego; en iOS/Android, Tailscale con "permitir en segundo plano".
5. **Verificación:** `tailscale ping domi` desde el cliente (o `tailscale ping <cliente>` desde el TUF) debe responder `via <ip>:<puerto>`, no `via DERP(mia)`. El overlay de estadísticas muestra la ruta (`directa`/`DERP`) que el puente lee de `tailscale status --json` para la IP del peer WebRTC (FS-04).

## 6. Operación

- **Horario:** el TUF hiberna de noche y despierta en la mañana con una tarea programada de Windows (`WakeToRun`). Fuera de ese horario no hay servicio.
- **Energía:** reposo de unos 15–30 W. En estrato 4 de Cali, unos 4.000–8.000 COP al mes con horario.
- **Arranque automático:** Tailscale en modo desatendido. Los contenedores con `restart: unless-stopped`.
- **Diagnóstico rápido:**
  - `tailscale ping <tuf>` debe decir *direct*. Si dice *DERP*, funciona pero con más latencia.
  - `/health` del puente.
  - El overlay de estadísticas de la UI.

## 7. Puntos abiertos

| Punto | Opciones | Dónde se decide |
|---|---|---|
| Cómo correr el puente en Windows | A · WSL2 con red `mirrored` y Docker · B · puente nativo (MSYS2) · C · arranque dual con Linux | T-01 + T-26, [TS-00](specs/v0.1.0/technical/TS-00-viabilidad.md#decisión-de-host) |
| Descubrimiento | Ya decidido: host manual por IP (`192.168.1.2`, reservada en el Movistar), porque el broadcast no cruza el TP-Link. Si se aplana la red (§5b.1), vuelve el broadcast | FS-02 |
| Topología para la ruta directa | Aplanar la red (TP-Link en modo AP) o reenviar UDP 41641 en los dos routers | T-27, §5b |
| TLS | `tailscale serve` o `tailscale cert` + nginx | T-25 |

## 8. Fuera de esta espina

- **v0.2.0, remoto vía PSN:** es opcional, porque Tailscale ya resuelve el acceso remoto.
- **App oficial PS Remote Play:** no funciona de forma fiable por este túnel, porque no deja escribir una IP y busca la consola por broadcast.
- **chiaki-ng nativo desde fuera:** solo se usa si se activa el subnet router de Tailscale en el TUF (`--advertise-routes=192.168.1.0/24`) y se agrega el PS5 como host manual.
