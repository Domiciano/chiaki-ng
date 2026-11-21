#!/usr/bin/bash
# SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#
# Builds chiaki-web-bridge natively on Windows with MSYS2 UCRT64 (T-26, option B).
# One-time setup (MSYS2 shell):
#   pacman -S --needed git mingw-w64-ucrt-x86_64-{toolchain,cmake,ninja,pkgconf,openssl,protobuf,python-protobuf,python-setuptools,libevent,json-c,miniupnpc,speexdsp,libsrtp}
#   (in ../chiaki-ng) git submodule update --init test/munit third-party/nanopb third-party/jerasure third-party/gf-complete third-party/curl third-party/cpp-steam-tools
# Usage: ./build-msys2.sh [Release|Debug]   (expects ../chiaki-ng and ../stream-web next to this repo)
set -euo pipefail
export PATH=/ucrt64/bin:/usr/bin:$PATH
here="$(cd "$(dirname "$0")" && pwd)"
type="${1:-Release}"
cmake -S "$here" -B "$here/build" -G Ninja -DCMAKE_BUILD_TYPE="$type"
cmake --build "$here/build"
"$here/build/chiaki-web-bridge-tests"
