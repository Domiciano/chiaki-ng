# Instalar chiaki-ng (node) en SteamOS

Guía para un agente (o una persona) en un equipo con SteamOS, como el Steam Deck. Al terminar, la app **"chiaki-ng (node)"** sale en la biblioteca del modo Juego. Juega al PS5 de tres formas:

| Modo | Camino |
|---|---|
| **LAN** | El equipo habla directo con el PS5 en la red de casa, como chiaki-ng normal. |
| **Tailscale** | A través del nodo de casa (el PC junto al PS5, que corre `chiaki-web-bridge`). |
| **Internet** | Por PlayStation Network, como PS Remote Play. |

La rama es `steamos-node` del fork `Domiciano/chiaki-ng`. El diseño está en las specs de `stream-web`: FS-16, TS-18 y FS-17.

## Reglas para el agente

- **Credenciales:**
  - No escribas contraseñas, ni la de `sudo`, ni la de PlayStation, ni la de Tailscale.
  - Si un paso necesita `sudo` o iniciar sesión, dile al usuario qué comando correr y espera.
- **Sistema de archivos:** no desactives el sistema de solo lectura de SteamOS (`steamos-readonly disable`). Todo se instala como Flatpak de usuario.
- **Sin entorno de desarrollo:** no compiles en el equipo. La app se compila en GitHub Actions y se instala desde el release. Compilar a mano es solo una alternativa (sección 8).

## 1. Descargar

En modo Escritorio, abre Konsole. Este enlace siempre baja la última versión:

```bash
curl -fL -o ~/Downloads/ChiakiNode.flatpak https://github.com/Domiciano/chiaki-ng/releases/latest/download/ChiakiNode.flatpak
```

También se puede bajar con el navegador desde https://github.com/Domiciano/chiaki-ng/releases.

## 2. Instalar o actualizar

Todo es de usuario y no necesita `sudo`. Si falta el runtime `org.kde.Platform`, se descarga de Flathub:

```bash
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user --reinstall -y ~/Downloads/ChiakiNode.flatpak
```

- Para actualizar, repite los pasos 1 y 2.
- Los ajustes y las consolas registradas están en `~/.var/app/io.github.domiciano.ChiakiNode`, aparte de la app.
- **Si dice que ya está instalada desde otro origen** (por ejemplo, compilada antes en el equipo), desinstálala **sin `--delete-data`** y repite la instalación:

```bash
flatpak uninstall --user io.github.domiciano.ChiakiNode
```

## 3. Comprobar

```bash
flatpak list --user | grep ChiakiNode
flatpak run io.github.domiciano.ChiakiNode   # se abre la ventana; ciérrala
```

El id es `io.github.domiciano.ChiakiNode`, distinto del chiaki-ng de Flathub, así que pueden convivir.

## 4. Que salga en el modo Juego

1. En modo Escritorio, abre Steam.
2. Ve a **Juegos → Añadir un juego que no es de Steam a mi biblioteca…**
3. Marca **"chiaki-ng (node)"** y pulsa **Añadir los programas seleccionados**.
4. Vuelve al modo Juego con el icono **Volver al modo Juego** del escritorio. La app aparece en la biblioteca, en "Que no son de Steam".

**Alternativa con carátulas:**
- chiaki-ng tiene su propio "Create Steam Shortcut" en la pantalla principal (botón L3 o F1).
- Crea el acceso con imágenes.
- Hay que cerrar Steam antes y volver a abrirlo después.

Recomendado para el modo Juego:
- En Propiedades de la app → Controlador, deja la configuración de Steam Input "Gamepad". Así los botones del Deck manejan los menús.
- La vibración, el giroscopio y los trackpads del Deck los lee chiaki-ng directamente.

## 5. Tailscale en SteamOS (para el modo Tailscale)

El modo Tailscale necesita que el equipo esté en la misma tailnet que el PC de casa, y con interfaz de red real: el video llega por UDP a la IP 100.x del PC.

1. Instala Tailscale con el método para Steam Deck: https://github.com/tailscale-dev/deck-tailscale.
   - Pide `sudo`: el usuario corre los comandos.
   - Si el Deck no tiene contraseña, el usuario la pone con `passwd`.
2. El usuario inicia sesión con `sudo tailscale up`. Usa la misma cuenta que el PC de casa.
3. Comprueba la conexión:

```bash
tailscale status                                          # aparece el PC de casa (domi)
curl -s https://domi.tailbd1455.ts.net/health             # {"web":"ok","bridge":"ok"}
```

El PC de casa tiene que tener `chiaki-web-bridge` en la versión `2b5c67f` o posterior (clientes nativos). Ya está así; si el usuario lo actualiza, que sea desde ese repositorio.

## 6. Configurar la app

1. **Nodo de casa:**
   1. Abre Ajustes y ve a la pestaña "Remote".
   2. En **Home Node (Tailscale)** escribe `https://domi.tailbd1455.ts.net`. Con el teclado en pantalla de Steam: botón Steam + X.
   3. Pulsa **Test**. Debe decir "Connected. Consoles: PS5-315 (ready)".
2. **Modo por consola:**
   - En la lista de consolas, la flecha **izquierda / derecha** de la cruceta cambia "Connection: ◀ Automatic ▶" entre Automatic, LAN, Tailscale e Internet.
   - **Automatic:** usa LAN si el PS5 está en la red; si no, el nodo; si no, PSN.
3. **LAN:** registra el PS5 como en chiaki-ng normal: elige la consola y escribe el PIN de Ajustes → Sistema → Uso a distancia del PS5.
4. **Internet:** en Ajustes, en la pestaña "Remote", **Login to PSN**. El usuario inicia sesión en la página de Sony; el agente no escribe la contraseña.
5. **Tailscale:** la consola ya está registrada en el nodo, desde la app web. No hace falta otro PIN.

## 7. Si algo falla

- **Ver el registro:** abre la app desde Konsole con `flatpak run io.github.domiciano.ChiakiNode`. El registro sale en la terminal; las líneas del modo Tailscale empiezan por `Node:`.
- **"No se pudo conectar con el nodo de casa":**
  - Tailscale no está activo en el equipo, o la dirección del nodo está mal.
  - Prueba con el `curl` del paso 5.
- **"No se pudo abrir el video con el nodo (WebRTC)":**
  - La señalización funciona, pero no llega el UDP.
  - Comprueba que `tailscale status` muestre el PC y que Tailscale no esté en modo userspace-networking.
  - En el PC, el firewall debe dejar entrar UDP 50000–50100 por la interfaz de Tailscale.
- **"Ya hay una sesión activa":** otra app (la web, un iPhone) está usando el PS5 a través del nodo. Ciérrala.
- **Micrófono:** no está disponible por el nodo todavía. Sí funciona en LAN e Internet.
- **Actualizar después:** repite los pasos 1 y 2.

## 8. Publicar una versión o compilar a mano

**Publicar** (desde cualquier equipo con git, no desde el Deck): sube una etiqueta `node-v*` nueva. El workflow `.github/workflows/release-node-flatpak.yml` compila ese commit y, si todo va bien, crea el release. Si falla, corrige y usa un número nuevo; no muevas etiquetas ya subidas.

```bash
git tag node-vX.Y.Z && git push origin node-vX.Y.Z
```

**Compilar a mano** (alternativa, en un Linux x86_64): entre 30 y 90 minutos en un Steam Deck y unos 8 GB libres. Los submódulos son obligatorios, porque el manifiesto compila desde esa carpeta (`type: dir`).

```bash
git clone --recursive -b steamos-node https://github.com/Domiciano/chiaki-ng.git ~/chiaki-ng-node
cd ~/chiaki-ng-node
git submodule update --init --recursive   # si ya estaba clonado sin --recursive
```

```bash
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user -y flathub org.flatpak.Builder
```

```bash
cd ~/chiaki-ng-node
flatpak run org.flatpak.Builder --user --install --install-deps-from=flathub --force-clean \
  --ccache --state-dir="$HOME/.cache/chiaki-node-state" \
  "$HOME/.cache/chiaki-node-build" scripts/flatpak/io.github.domiciano.ChiakiNode.yaml
```
