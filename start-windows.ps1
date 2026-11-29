# SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
# Starts chiaki web on the Windows host (T-26 option B, Tailscale profile of TS-06):
#   - chiaki-web-bridge (native, MSYS2 build) on 127.0.0.1:8090, ICE on the Tailscale IP
#   - serve/server.mjs on 127.0.0.1:8080 (static UI + /signal proxy + /health)
#   - tailscale serve terminates HTTPS at https://<host>.<tailnet>.ts.net
#   - optional: https://<LAN IP>:8443 for the "lan" mode with Tailscale off (TS-19; serve/make-lan-cert.ps1)
# Usage: powershell -ExecutionPolicy Bypass -File start-windows.ps1 [-Stop]
param([switch]$Stop, [string]$ManualHosts = "192.168.1.2",
	[string]$ChiakiBridgeDir = (Join-Path (Split-Path $PSScriptRoot -Parent) 'chiaki-web-bridge'))
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$logs = Join-Path $env:LOCALAPPDATA 'chiaki-web\logs'
New-Item -ItemType Directory -Force $logs | Out-Null

function Stop-ChiakiWeb {
	Get-Process chiaki-web-bridge -ErrorAction SilentlyContinue | Stop-Process -Force
	Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*serve\server.mjs*' } |
		ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
}

Stop-ChiakiWeb
if ($Stop) { Write-Host 'chiaki web detenido.'; return }

$ts = 'C:\Program Files\Tailscale\tailscale.exe'
$status = & $ts status --json | ConvertFrom-Json
$publicHost = $status.Self.DNSName.TrimEnd('.')
$tsIp = ($status.Self.TailscaleIPs | Where-Object { $_ -like '*.*' } | Select-Object -First 1)

# The bridges are sibling repositories (../chiaki-web-bridge, ../moonlight-web-bridge).
if (-not (Test-Path "$ChiakiBridgeDir\build\chiaki-web-bridge.exe")) { throw "Falta compilar el puente: $ChiakiBridgeDir\build-msys2.sh" }
if (-not (Test-Path "$root\frontend\dist\index.html")) { throw 'Falta compilar la UI: npm --prefix frontend run build' }

Start-Process powershell -WindowStyle Hidden -ArgumentList '-ExecutionPolicy', 'Bypass', '-Command',
	"& '$ChiakiBridgeDir\run-windows.ps1' -ManualHosts '$ManualHosts' *> '$logs\bridge.log'"

$env:PUBLIC_HOST = $publicHost
# This PC on the console's network: same /24 as the PS5 (TS-19). ZeroTier and VPNs don't count.
$ps5 = ($ManualHosts -split '[,; ]+' | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' } | Select-Object -First 1)
$lanIp = $null
if ($ps5) {
	$prefix = $ps5.Substring(0, $ps5.LastIndexOf('.') + 1)
	$lanIp = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress.StartsWith($prefix) } | Select-Object -First 1).IPAddress
}
$tlsDir = Join-Path $env:LOCALAPPDATA "chiaki-web\tls"
if ($lanIp) { $env:LAN_IP = $lanIp; $env:LAN_TLS_DIR = $tlsDir }
Start-Process node -WindowStyle Hidden -ArgumentList "`"$root\serve\server.mjs`"" `
	-RedirectStandardOutput "$logs\web.log" -RedirectStandardError "$logs\web.err.log"

Start-Sleep 2
try { $h = Invoke-RestMethod http://127.0.0.1:8080/health -TimeoutSec 5 } catch { $h = $null }
Write-Host "Salud: $($h | ConvertTo-Json -Compress)"
Write-Host "Tailscale: $tsIp ($publicHost)"
Write-Host "Abre en la tablet: https://$publicHost   (logs en $logs)"
if ($lanIp -and (Test-Path "$tlsDir\lan.crt")) { Write-Host "En casa sin Tailscale: https://${lanIp}:8443 (con el certificado de la CA local instalado)" }
elseif ($lanIp) { Write-Host "Modo LAN sin Tailscale: falta el certificado: powershell -File '$root\serve\make-lan-cert.ps1' -LanIp $lanIp" }
if (-not ((& $ts serve status) -match '8080')) {
	Write-Host "Falta 'tailscale serve': & '$ts' serve --bg --https=443 http://127.0.0.1:8080"
}
