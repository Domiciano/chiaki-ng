# TS-19 · Modos de conexión LAN, Tailscale e Internet en las tres apps

| ID | Versión | Estado | FS que cubre |
|---|---|---|---|
| TS-19 | v0.2.0 | Borrador | [FS-17](../functional/FS-17-modos-de-conexion.md) |

## Contexto

Hoy la web siempre va dispositivo ⇄ nodo por Tailscale y nodo ⇄ PS5 por la LAN. FS-17 define tres modos para las tres apps. Este documento describe cómo hace chiaki el modo Internet (revisado en el código de chiaki-ng el 2026-11-29) y cómo lo implementa cada app.

## Cómo lo hace chiaki (modo Internet)

### 1. Inicio de sesión en PlayStation (OAuth 2.0)

- **URL de inicio de sesión:** `LOGIN_URL` de `gui/include/psnaccountid.h`.
  - Base: `https://auth.api.sonyentertainmentnetwork.com/2.0/oauth/authorize`.
  - Parámetros: `response_type=code`, el `client_id` de Remote Play y `redirect_uri=https://remoteplay.dl.playstation.net/remoteplay/redirect`.
  - `scope`: `psn:clientapp`, `referenceDataService:countryConfig.read`, `pushNotification:webSocket.desktop.connect` y `sessionManager:remotePlaySession.system.update`.
- **Captura del código:** el jugador entra en la página de Sony y Sony redirige a `remoteplay/redirect?code=…`. chiaki-ng captura esa redirección de dos maneras (`gui/src/qml/PSNLoginDialog.qml`):
  - con un navegador embebido que la intercepta (`checkPsnRedirectURL`);
  - o pidiendo que el jugador pegue la URL (`PSNTokenDialog.qml`).
- **Canje del código** (`gui/src/psntoken.cpp`): `grant_type=authorization_code` en `…/2.0/oauth/token`, con autenticación básica de cliente. Devuelve:
  - el token de acceso;
  - el token de refresco, que se renueva con `grant_type=refresh_token`.
- **ID de cuenta:** de ahí sale el ID de cuenta para registrar la consola (`gui/src/psnaccountid.cpp`).

### 2. Conexión por internet

`lib/src/remote/holepunch.c`, en el orden de `holepunch.h` y de `StreamSession::InitiatePsnConnection` / `ConnectPsnConnection` (`gui/src/streamsession.cpp`):

1. **Lista de consolas de la cuenta:** `chiaki_holepunch_list_devices` (`web.np.playstation.com/api/cloudAssistedNavigation/v2/users/me/clients`). Da el DUID y el estado de cada PS5.
2. **Inicio:** `chiaki_holepunch_session_init(token)`. Opcionalmente, adivinación de puertos (`force_port_guessing`, `set_port_guessing_ports`, `set_port_guessing_socks`) para NAT simétricos.
3. **UPnP:** `chiaki_holepunch_upnp_discover`, para abrir un puerto en el router del cliente si lo permite.
4. **Sesión en PSN:** `chiaki_holepunch_session_create`.
   - Crea la sesión en `sessionManager/v1/remotePlaySessions`.
   - Abre el WebSocket de notificaciones de PSN (`wss://<servidor de mobile-pushcl.np.communication.playstation.net>/np/pushNotification`).
5. **Oferta:** `holepunch_session_create_offer`, con la dirección propia vista por STUN y la de la red local.
6. **Arranque:** `chiaki_holepunch_session_start(duid, PS5)`. PSN le pide a la consola que se una (`cloudAssistedNavigation/v2/users/me/commands`), y la consola responde con su oferta por los mensajes de la sesión.
7. **Paso de control:** `chiaki_holepunch_session_punch_hole(CTRL)`. Los dos lados se mandan paquetes hasta abrir el NAT, y el control va por RUDP (`lib/src/remote/rudp.c`).
8. **Sesión de streaming:** `ConnectInfo.holepunch_session` y `chiaki_session`. Dentro, `session.c` abre el paso de datos (`punch_hole(DATA)`) y el streaming es el mismo que en LAN.
9. **Registro y encendido por internet:**
   - registro: `chiaki_get_regist_info` y `holepunch_info` en el registro;
   - encendido: con el mismo comando de PSN.

Para cancelar se usa `chiaki_holepunch_main_thread_cancel`, y al terminar, `chiaki_holepunch_session_fini`.

## Diseño

### 1. Contrato común

- **Ajuste por consola:** `connectionMode: "auto" | "lan" | "tailscale" | "internet"`, por defecto `"auto"`.
  - La web lo guarda en los ajustes por consola del nodo ([TS-03](../../v0.1.0/technical/TS-03-webrtc-y-senalizacion.md)).
  - iOS lo guarda en `UserDefaults`.
  - SteamOS lo guarda en `QSettings` (`connection/<mac>`).
- **`stats`** gana `connection: "lan" | "tailscale" | "internet"`, y el overlay lo muestra.
- **Automático** prueba en orden y se queda con el primero que responde:
  1. LAN: descubrimiento unicast del PS5, 1 s de espera.
  2. Tailscale: el nodo responde a `hosts.list` en 2 s.
  3. Internet: hay sesión de PlayStation y la consola sale en `list_devices`.

  El resultado se muestra en la tarjeta antes de conectar.

### 2. Web

El navegador no tiene sockets UDP, así que no puede hablar Remote Play. Cada modo es un nodo distinto o un camino distinto al nodo:

| Modo | Nodo | Navegador ⇄ nodo | Nodo ⇄ PS5 |
|---|---|---|---|
| LAN | El de casa | Red local: candidato ICE con la IP LAN del PC (`BRIDGE_LAN_IP`, nuevo), sin pasar por WireGuard | LAN |
| Tailscale | El de casa | Tailscale, como hoy (`BRIDGE_ANNOUNCE_IP`) | LAN |
| Internet | Uno fuera de la red del PS5: el portátil con el que se juega (el mismo `start-windows.ps1`) o un servidor | `localhost` o la red donde está | PSN, *hole punching* (TS-09 E2) |

- **LAN:**
  - El puente ofrece solo el candidato de la IP LAN, y el de Tailscale solo en modo Tailscale. Así el modo elegido es el camino real.
  - **La página tiene que llegar por HTTPS:** la Gamepad API, WebCodecs y `AudioWorklet` exigen contexto seguro.
    - Con Tailscale encendido, la página sigue en `https://<pc>.ts.net` y solo el video va por la LAN.
    - Con Tailscale apagado, `serve/server.mjs` atiende también en `https://<ip-lan>:8443`, con un certificado de una CA local (`serve/make-lan-cert.ps1`, en `%LOCALAPPDATA%\chiaki-web\tls`). La CA se crea una vez, su clave no sale del PC, y el jugador instala `ca.crt` en cada dispositivo. La descarga está en `/ca.crt`; en iOS se instala como perfil y se activa en Ajustes → General → Información → Ajustes de certificados. El certificado del servidor dura 825 días, el máximo que acepta iOS.
  - **Firewall de Windows:** reglas de entrada para la red local, que necesitan administrador:
    - UDP 50000–50100 al puente;
    - TCP 8443 a `node.exe`.

    Las dos limitadas a `LocalSubnet`.
  - **IP LAN del PC:** se detecta como la dirección del PC en la misma /24 que el PS5 (`BRIDGE_MANUAL_HOSTS`). ZeroTier y otros adaptadores con puerta de enlace no cuentan.
- **Automático en la web:** el puente ofrece los dos candidatos (LAN y Tailscale), escuchando en todas las interfaces pero anunciando solo esos dos. El ICE del navegador usa el que responda. Si los dos responden, el overlay dice cuál quedó (`connection` en `stats`, según la dirección local del par elegido).
- **Internet:**
  - El puente gana el modo PSN de TS-08 y TS-09: `session.start {hostId, connection: "internet"}` sigue el orden de §2 con el token del nodo.
  - **Qué nodo:** cualquiera. El modo Internet solo tiene sentido en un nodo que no esté en la red del PS5, por ejemplo el portátil con el que se juega fuera de casa, con el mismo `start-windows.ps1`. No hace falta un ajuste aparte: el nodo usa la sesión de PlayStation y la consola registrada. El candidato ICE hacia el navegador no se filtra en este modo.
  - Las credenciales de registro se pueden copiar desde el nodo de casa (`hosts.export`, TS-17 §4), o se registra por internet.

### 3. iOS ([TS-17](../../v0.5.0/technical/TS-17-cliente-ios-directo.md))

| Modo | Implementación |
|---|---|
| LAN | `chiaki-lib` directo al PS5 (TS-17 §3) |
| Tailscale | El nodo, en la `WKWebView` de la app web (TS-16). Ya no se usa la ruta de subred de Tailscale de la versión anterior de TS-17 |
| Internet | `chiaki-lib` con `holepunch` (§2 de arriba), compilando también curl, json-c y miniupnpc para iOS |

- **Inicio de sesión:** una `WKWebView` abre `LOGIN_URL`, y `decidePolicyFor navigationAction` intercepta la redirección a `remoteplay/redirect`, como `PSNLoginDialog.qml`. El canje y el refresco son la traducción a Swift (`URLSession`) de `psntoken.cpp`.
- **Tokens:** en el Llavero, servicio `stream-ios.psn`.
- **DUID estable:** `chiaki_holepunch_generate_client_device_uid` una vez, guardado en el Llavero.

### 4. SteamOS ([TS-18](../../v0.6.0/technical/TS-18-cliente-steamos.md))

| Modo | Implementación |
|---|---|
| LAN | `ChiakiTransport`, chiaki-ng de siempre |
| Tailscale | `NodeTransport` (WebRTC desde el nodo) |
| Internet | `ChiakiTransport` con la conexión por PSN que chiaki-ng ya tiene (`InitiatePsnConnection`). Inicio de sesión con su `PSNLoginDialog` (QtWebEngine) |

- Lo nuevo es el selector común de modo y Automático. Hoy chiaki-ng decide LAN o PSN según si la consola fue descubierta en la red; el selector lo hace explícito.

## Contratos

- **`settings` por consola:** `connectionMode`.
- **`session.start`:** `connection` opcional. Si no viene, se usa el ajuste.
- **`stats`:** `connection`.
- **Señalización PSN** del nodo: `psn.status`, `psn.login_url`, `psn.link {redirectUrl}` → `psn.linked`, `psn.unlink` y `psn.devices` → `{devices: [{duid, name, remotePlay, hostId?}]}`. `session.started` lleva `connection: "internet"` y el navegador espera hasta 60 s el video.
- **`settings` por consola:** `portGuessing` (adivinación de puertos de chiaki-ng, apagada por defecto, como en chiaki-ng).
- **Variables del puente:**
  - `BRIDGE_LAN_IP`: candidato ICE de la red local.
  - `BRIDGE_TLS_LAN`: certificado de la CA local para `https://<ip-lan>:8443`.

## Código de chiaki-ng que se reutiliza

- `lib/src/remote/holepunch.c`, `rudp.c` y `stun.h`: todo el modo Internet.
- `gui/src/psntoken.cpp`, `psnaccountid.cpp` y `gui/include/psnaccountid.h`: inicio de sesión y refresco.
- `gui/src/streamsession.cpp` (`InitiatePsnConnection`, `ConnectPsnConnection`): el orden de llamadas.
- `gui/src/qmlbackend.cpp` (`chiaki_holepunch_list_devices`): la lista de consolas de la cuenta.
- `gui/src/qml/PSNLoginDialog.qml`: cómo se intercepta la redirección.

## Riesgos

- **NAT de casa:** el router de Movistar no tiene UPnP ni redirección de puertos (ver la red de casa). El PS5 abre su lado como con PS Remote Play, pero con dos NAT estrictos el paso puede fallar. Mitigación: la adivinación de puertos de chiaki, y Tailscale como alternativa. Se mide en T-213 con datos móviles.
- **Datos móviles con CGNAT:** el NAT del operador suele ser simétrico. Por eso la adivinación de puertos va activa por defecto en el modo Internet.
- **Sony:** se usan el `client_id` y las API de Remote Play igual que chiaki-ng. Si Sony los cambia, el modo Internet deja de funcionar en las tres apps hasta actualizar `chiaki-lib`. Los modos LAN y Tailscale no dependen de Sony.
- **Web en LAN sin Tailscale:** necesita instalar el certificado de la CA local en cada dispositivo. Sin él, LAN en la web solo funciona con Tailscale encendido (página por Tailscale y video por LAN).
- **Seguridad:** los tokens de PSN dan acceso a la cuenta. Van con permisos 0600 en el nodo, en el Llavero en iOS y en la configuración de chiaki-ng en SteamOS, y nunca se escriben en el log.

## Pruebas

- Puente:
  - `connectionMode` en los ajustes;
  - el candidato ICE correcto para cada modo (solo LAN o solo Tailscale);
  - `psn`: la consola se elige en `list_devices` por el nombre con que se registró (como chiaki-ng) y, si la cuenta tiene un solo PS5 con Uso a distancia, ese.
- `vitest`: el selector y el texto de la tarjeta para cada resultado de Automático.
- Manual, por app:
  - LAN con Tailscale apagado;
  - Tailscale con datos móviles;
  - Internet con datos móviles y sin Tailscale, 30 minutos (CA-17.4);
  - registro por internet (CA-17.6).
