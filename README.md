# chiaki-ng Web

Versión web de chiaki-ng: Remote Play de PS5 desde el navegador, en LAN y en remoto vía PSN, con un control Bluetooth (DualSense/DS4).

Un navegador no puede abrir los sockets TCP/UDP crudos que usa el protocolo de Remote Play. Por eso la versión web tiene dos piezas, que se despliegan juntas con `docker-compose`:

- **`web`**: frontend React + TypeScript servido por nginx (HTTPS). nginx también proxea la señalización (`/signal`, WebSocket).
- **`bridge`**: un puente nativo en C++ que reutiliza `chiaki-lib` (`lib/`). Habla el protocolo con el PS5 por TCP/UDP y retransmite al navegador por WebRTC:
  - El video H.264 y el audio Opus pasan sin transcodificar.
  - Los controles viajan por DataChannel.

```
Navegador ⇄ web (nginx: estáticos + /signal) ⇄ bridge (C++, chiaki-lib) ⇄ PS5
     ⇅_____________ WebRTC (UDP: video, audio, controles) _____________⇅
```

- Versión actual: ver [`VERSION`](VERSION). La versión web usa su propio semver, independiente de la versión de escritorio.
- Especificaciones, hoja de ruta y avance: [`specs/`](specs/README.md).
- Cómo queda desplegada en casa (Chiaki web ⇄ Tailscale ⇄ TUF F15 ⇄ PS5): [`arch_spine.md`](arch_spine.md).

## Instalación en el host Windows (perfil Tailscale)

Es el despliegue de referencia: el puente corre **nativo** en el PC de casa (T-26, opción B) y los clientes entran por la tailnet. En Linux se usará `docker compose` (T-18).

```
Tablet ── Tailscale (túnel directo) ──▶ https://<host>.<tailnet>.ts.net
                                           │ tailscale serve (TLS)
                                           ▼
                         web/serve/server.mjs :8080 ── /signal ──▶ chiaki-web-bridge :8090 ──▶ PS5
                         WebRTC (UDP 50000-50100) ◀──────────────── en la IP de Tailscale
```

**Una sola vez:**

1. Compilar el puente con MSYS2 UCRT64 (ver la cabecera de [`bridge/build-msys2.sh`](bridge/build-msys2.sh) para los paquetes y submódulos):
   `bash -l web/bridge/build-msys2.sh` (desde una shell UCRT64; corre también las pruebas).
2. Compilar la UI: `npm --prefix web/frontend ci && npm --prefix web/frontend run build`.
3. Si la consola ya está registrada en chiaki-ng de escritorio, importarla sin copiar claves:
   `web\bridge\build\chiaki-web-bridge.exe --import-desktop` (con `C:\msys64\ucrt64\bin` en el `PATH`). Si no, se registra desde la web con el PIN.
4. **Firewall** (PowerShell como administrador). Windows puede haber creado reglas de *bloqueo* al primer arranque; se reemplazan por una que solo admite la tailnet:

   ```powershell
   Get-NetFirewallApplicationFilter | ? Program -like '*chiaki-web-bridge*' | Get-NetFirewallRule | Remove-NetFirewallRule
   New-NetFirewallRule -DisplayName 'chiaki web - WebRTC (Tailscale)' -Direction Inbound -Action Allow `
     -Program "$PWD\web\bridge\build\chiaki-web-bridge.exe" -Protocol UDP -LocalPort 50000-50100 `
     -InterfaceAlias Tailscale -RemoteAddress 100.64.0.0/10
   ```
5. **Tailscale:** activar *HTTPS Certificates* / Serve en la consola de administración (la CLI da el enlace), desactivar la expiración de la clave de este equipo, y publicar la web solo en la tailnet:
   `tailscale serve --bg --https=443 http://127.0.0.1:8080`
6. **Ruta directa** (latencia): ver [`arch_spine.md` §5b](arch_spine.md#5b-ruta-directa-de-tailscale-latencia).

**Cada vez:** `powershell -ExecutionPolicy Bypass -File web\start-windows.ps1` (y `-Stop` para detenerlo). Imprime la URL para la tablet y el estado de `/health`. Los logs quedan en `%LOCALAPPDATA%\chiaki-web\logs`; los datos (con la clave de registro) en `%LOCALAPPDATA%\chiaki-web\data`, fuera del repositorio.

**Desarrollo:** con el puente corriendo, `npm --prefix web/frontend run dev` sirve la UI en `http://localhost:5173` con `/signal` proxeado al puente. `npm --prefix web/frontend test` corre `vitest`.
