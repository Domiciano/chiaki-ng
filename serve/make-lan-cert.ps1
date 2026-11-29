# SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
# Certificate for https://<LAN IP>:8443 (TS-19, "lan" connection mode with Tailscale off).
# Creates a local CA once (ca.key never leaves this PC) and a server certificate for the LAN IP,
# signed by it. Each device that should open the LAN address installs ca.crt once
# (https://<LAN IP>:8443/ca.crt, or https://<pc>.ts.net/ca.crt).
# Usage: powershell -ExecutionPolicy Bypass -File make-lan-cert.ps1 -LanIp 192.168.1.12
param(
	[Parameter(Mandatory = $true)][string]$LanIp,
	[string]$Dir = "$env:LOCALAPPDATA\chiaki-web\tls"
)
# openssl writes progress to stderr; Windows PowerShell 5.1 would turn it into an error. Exit codes are checked instead.
$ErrorActionPreference = 'Continue'
$openssl = @('C:\msys64\ucrt64\bin\openssl.exe', 'C:\msys64\usr\bin\openssl.exe') | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $openssl) { throw 'Falta openssl (MSYS2).' }
New-Item -ItemType Directory -Force $Dir | Out-Null
Push-Location $Dir
try {
	if (-not (Test-Path ca.key)) {
		& $openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 3650 -keyout ca.key -out ca.crt `
			-subj '/CN=chiaki web (CA local)' -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign'
		if ($LASTEXITCODE) { throw 'No se pudo crear la CA.' }
	}
	# iOS accepts server certificates of at most 825 days, with SAN and serverAuth.
	@"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:$LanIp
"@ | Set-Content -Encoding ascii lan.ext
	& $openssl req -newkey rsa:2048 -sha256 -nodes -keyout lan.key -out lan.csr -subj "/CN=$LanIp"
	if ($LASTEXITCODE) { throw 'No se pudo crear la clave del servidor.' }
	& $openssl x509 -req -in lan.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 825 -sha256 -extfile lan.ext -out lan.crt
	if ($LASTEXITCODE) { throw 'No se pudo firmar el certificado.' }
	Remove-Item lan.csr, lan.ext
	Write-Host "Listo: $Dir\lan.crt para https://${LanIp}:8443. Instala ca.crt en cada dispositivo."
} finally {
	Pop-Location
}
