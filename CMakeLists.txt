# SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#
# chiaki-web-bridge: headless bridge between chiaki-lib (PS5 Remote Play) and a
# browser (WebRTC media + WebSocket signaling). See web/specs/v0.1.0/technical/TS-02.

cmake_minimum_required(VERSION 3.16)
project(chiaki-web-bridge LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

file(READ "${CMAKE_CURRENT_SOURCE_DIR}/../VERSION" CHIAKI_WEB_VERSION)
string(STRIP "${CHIAKI_WEB_VERSION}" CHIAKI_WEB_VERSION)

# ---- chiaki-lib from the repository root, without any frontend ----
set(CHIAKI_ENABLE_GUI OFF CACHE BOOL "" FORCE)
set(CHIAKI_ENABLE_CLI OFF CACHE BOOL "" FORCE)
set(CHIAKI_ENABLE_TESTS OFF CACHE BOOL "" FORCE)
set(CHIAKI_ENABLE_FFMPEG_DECODER OFF CACHE STRING "" FORCE)
set(CHIAKI_ENABLE_PI_DECODER OFF CACHE STRING "" FORCE)
set(CHIAKI_LIB_ENABLE_OPUS OFF CACHE BOOL "" FORCE)
set(CHIAKI_ENABLE_STEAMDECK_NATIVE OFF CACHE STRING "" FORCE)
set(CHIAKI_ENABLE_SETSU OFF CACHE STRING "" FORCE)
set(CHIAKI_ENABLE_STEAM_SHORTCUT OFF CACHE BOOL "" FORCE)
set(CHIAKI_ENABLE_RUDP ON CACHE STRING "" FORCE)
add_subdirectory(../.. chiaki EXCLUDE_FROM_ALL)

# ---- third-party, pinned ----
include(FetchContent)

set(NO_EXAMPLES ON CACHE BOOL "" FORCE)
set(NO_TESTS ON CACHE BOOL "" FORCE)
set(USE_SYSTEM_SRTP ON CACHE BOOL "" FORCE)
FetchContent_Declare(libdatachannel
	GIT_REPOSITORY https://github.com/paullouisageneau/libdatachannel.git
	GIT_TAG v0.24.6
	GIT_SHALLOW ON
	GIT_SUBMODULES deps/libjuice deps/plog deps/usrsctp deps/json
	EXCLUDE_FROM_ALL)

FetchContent_Declare(nlohmann_json
	URL https://github.com/nlohmann/json/releases/download/v3.12.0/json.tar.xz
	EXCLUDE_FROM_ALL)

FetchContent_MakeAvailable(libdatachannel nlohmann_json)

# ---- bridge ----
add_library(chiaki-web-bridge-core STATIC
	src/config.cpp
	src/hex.cpp
	src/hoststore.cpp
	src/settingsstore.cpp
	src/usagestore.cpp
	src/inputcodec.cpp
	src/discoveryservice.cpp
	src/registservice.cpp
	src/streamsession.cpp
	src/webrtcpeer.cpp
	src/h264.cpp
	src/tailscale.cpp
	src/signalserver.cpp
	src/desktopimport.cpp)
target_include_directories(chiaki-web-bridge-core PUBLIC src)
target_compile_definitions(chiaki-web-bridge-core PUBLIC CHIAKI_WEB_VERSION="${CHIAKI_WEB_VERSION}")
target_link_libraries(chiaki-web-bridge-core PUBLIC chiaki-lib LibDataChannel::LibDataChannelStatic nlohmann_json::nlohmann_json)
if(WIN32)
	target_link_libraries(chiaki-web-bridge-core PUBLIC ws2_32 advapi32)
endif()

add_executable(chiaki-web-bridge src/main.cpp)
target_link_libraries(chiaki-web-bridge PRIVATE chiaki-web-bridge-core)
if(MINGW)
	target_link_options(chiaki-web-bridge PRIVATE -static-libgcc -static-libstdc++)
endif()

option(CHIAKI_WEB_BRIDGE_TESTS "Build the bridge unit tests" ON)
if(CHIAKI_WEB_BRIDGE_TESTS)
	enable_testing()
	add_executable(chiaki-web-bridge-tests tests/main.cpp)
	target_link_libraries(chiaki-web-bridge-tests PRIVATE chiaki-web-bridge-core)
	target_compile_definitions(chiaki-web-bridge-tests PRIVATE
		FIXTURES_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../shared/fixtures")
	add_test(NAME bridge COMMAND chiaki-web-bridge-tests)
endif()
