# chiaki-web-bridge

Puente nativo en C++ entre `chiaki-lib` (Remote Play del PS5) y el navegador: WebRTC para el video, el audio y el mando, y WebSocket para la señalización. Es el backend de PlayStation de [stream-web](../stream-web/README.md).

## Repositorios hermanos

```
Documents/chiaki/
  chiaki-web-bridge/   este repo
  chiaki-ng/           chiaki-lib (CHIAKI_NG_DIR, por defecto ../chiaki-ng)
  stream-web/          la app web, las specs y shared/fixtures (STREAM_WEB_DIR, por defecto ../stream-web)
```

## Compilar y probar (Windows, MSYS2 UCRT64)

```bash
./build-msys2.sh          # configura, compila y corre chiaki-web-bridge-tests
```

Los paquetes de MSYS2 y los submódulos de `chiaki-ng` que hacen falta están en la cabecera de `build-msys2.sh`. Normalmente lo arranca `../stream-web/start-windows.ps1`, que llama a `run-windows.ps1`.

Specs: `../stream-web/specs/` (TS-02 puente, TS-03 WebRTC y señalización). Licencia: AGPL-3.0-only con la excepción de OpenSSL, como chiaki-ng (`LICENSE`).
