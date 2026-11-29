# SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
# Runs chiaki-web-bridge natively on Windows (T-26 option B) with the Tailscale profile (TS-06).
# Usage: powershell -ExecutionPolicy Bypass -File run-windows.ps1 (normally started by ..\stream-web\start-windows.ps1)
param(
	[string]$DataDir = "$env:LOCALAPPDATA\chiaki-web\data",
	[string]$ManualHosts = "192.168.1.2",
	[string]$LogLevel = "info",
	[string]$LanIp = ""   # this PC on the home LAN, for the "lan" connection mode (TS-19); empty = detect
)
$ErrorActionPreference = 'Stop'
$ts = "C:\Program Files\Tailscale\tailscale.exe"
$tsIp = (& $ts ip -4 | Select-Object -First 1).Trim()
if (-not $tsIp) { throw "Tailscale no tiene IP; ¿está conectado?" }

$env:BRIDGE_DATA_DIR = $DataDir
$env:BRIDGE_SIGNAL_BIND = '127.0.0.1'       # only tailscale serve / the local proxy reach it
$env:BRIDGE_SIGNAL_PORT = '8090'
$env:BRIDGE_BIND_IP = $tsIp                 # single ICE candidate on the tunnel
$env:BRIDGE_ANNOUNCE_IP = $tsIp
if (-not $LanIp) {
	# The address of this PC on the console's network: same /24 as the first manual host (the PS5).
	# Other adapters with a gateway (ZeroTier, VPNs) don't count.
	$ps5 = ($ManualHosts -split '[,; ]+' | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' } | Select-Object -First 1)
	if ($ps5) {
		$prefix = $ps5.Substring(0, $ps5.LastIndexOf('.') + 1)
		$LanIp = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress.StartsWith($prefix) } | Select-Object -First 1).IPAddress
	}
}
$env:BRIDGE_LAN_IP = $LanIp
$env:BRIDGE_RTC_PORT_MIN = '50000'
$env:BRIDGE_RTC_PORT_MAX = '50100'
$env:BRIDGE_MANUAL_HOSTS = $ManualHosts
$env:BRIDGE_LOG_LEVEL = $LogLevel
$env:PATH = "C:\msys64\ucrt64\bin;$env:PATH"  # MSYS2 runtime DLLs (OpenSSL, json-c, ...)

# The bridge logs to stderr; under 'Stop', Windows PowerShell 5.1 turns redirected native stderr
# (start-windows.ps1 uses *> bridge.log) into a terminating NativeCommandError and kills the bridge.
$ErrorActionPreference = 'Continue'
& "$PSScriptRoot\build\chiaki-web-bridge.exe"
