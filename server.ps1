# ============================================================================
#  SERVER PS1 - server statico minimale per l'Hub Open Day (Windows, no deps)
#  Avviato da avvia_hub.bat. Serva la cartella dello script su
#  http://localhost:8765 e http://127.0.0.1:8765 con MIME completi
#  (.glb, .wasm, .avif, .woff2, .mjs) come GitHub Pages.
# ============================================================================
$ErrorActionPreference = 'Stop'
$Root    = $PSScriptRoot
# porta da env (default 8765): i test/audit la usano per verificare il bind
$Port    = if ($env:HUB_PORT) { $env:HUB_PORT } else { '8765' }
# ADMIN-FREE: solo prefissi localhost/127.0.0.1 → NESSUN prompt UAC/firewall.
# I prefissi 'http://+:8765/' o 'http://*:8765/' richiedono l'amministratore:
# VIETATI qui (l'account della scuola non ha la password admin).
$Prefixes = @("http://localhost:$Port/", "http://127.0.0.1:$Port/")

$Mime = @{
  '.html'='text/html; charset=utf-8'; '.htm'='text/html; charset=utf-8'
  '.js'='text/javascript; charset=utf-8'; '.mjs'='text/javascript; charset=utf-8'
  '.css'='text/css; charset=utf-8'; '.json'='application/json; charset=utf-8'
  '.svg'='image/svg+xml'; '.png'='image/png'; '.jpg'='image/jpeg'; '.jpeg'='image/jpeg'
  '.webp'='image/webp'; '.avif'='image/avif'; '.gif'='image/gif'; '.ico'='image/x-icon'
  '.glb'='model/gltf-binary'; '.gltf'='model/gltf+json'
  '.wasm'='application/wasm'; '.woff'='font/woff'; '.woff2'='font/woff2'; '.ttf'='font/ttf'
  '.mp3'='audio/mpeg'; '.ogg'='audio/ogg'; '.wav'='audio/wav'
  '.txt'='text/plain; charset=utf-8'; '.md'='text/markdown; charset=utf-8'
  '.cmd'='text/plain; charset=utf-8'; '.zip'='application/zip'
}

$listener = New-Object System.Net.HttpListener
foreach ($p in $Prefixes) { $listener.Prefixes.Add($p) }
try { $listener.Start() }
catch {
  Write-Host "ERRORE: non riesco ad aprire la porta $Port (gia' usata? policy?)." -ForegroundColor Red
  Write-Host "Chiudi l'altro Hub aperto e riprova, oppure cambia porta in server.ps1."
  Write-Host ""
  Write-Host "SE E' BLOCCATO (policy della scuola): il server locale e' solo una" -ForegroundColor Yellow
  Write-Host "COMODITA'. Il percorso PRIMARIO non richiede nulla: apri GitHub Pages" -ForegroundColor Yellow
  Write-Host "nel browser gia' presente (Chrome/Edge/Firefox):" -ForegroundColor Yellow
  Write-Host "  https://dreamer2664.github.io/arcade-showcase-hub/" -ForegroundColor Cyan
  Write-Host "(link evento con la chiave: chiedi al team, oppure 'Incolla la chiave" -ForegroundColor Yellow
  Write-Host " evento' nella scheda LIM dell'hub)." -ForegroundColor Yellow
  Read-Host 'Premi Invio per uscire'
  exit 1
}

Write-Host "Hub servito su http://localhost:$Port  (Ctrl+C per fermare)" -ForegroundColor Green

$script:running = $true
$null = Register-EngineEvent -SourceIdentifier PowerShell.Exiting -Action { $script:running = $false }

while ($listener.IsListening) {
  $ctx = $null
  try { $ctx = $listener.GetContext() } catch { break }
  $req = $ctx.Request; $res = $ctx.Response
  try {
    $urlPath = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath.TrimStart('/'))
    if ([string]::IsNullOrEmpty($urlPath)) { $urlPath = 'index.html' }
    $filePath = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($Root, $urlPath -replace '/', [System.IO.Path]::DirectorySeparatorChar))
    if (-not $filePath.StartsWith([System.IO.Path]::GetFullPath($Root))) {
      $res.StatusCode = 403; $res.Close(); continue
    }
    if (Test-Path $filePath -PathType Container) { $filePath = [System.IO.Path]::Combine($filePath, 'index.html') }
    if (Test-Path $filePath -PathType Leaf) {
      $ext = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
      $ctype = if ($Mime.ContainsKey($ext)) { $Mime[$ext] } else { 'application/octet-stream' }
      $bytes = [System.IO.File]::ReadAllBytes($filePath)
      $res.ContentType = $ctype
      $res.ContentLength64 = $bytes.Length
      $res.Headers.Add('Cache-Control', 'no-store')
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } elseif ($urlPath -like '*favicon.ico') {
      $res.StatusCode = 204   # niente 404 in console per la favicon
    } else {
      $res.StatusCode = 404
      $body = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $urlPath")
      $res.ContentType = 'text/plain; charset=utf-8'; $res.ContentLength64 = $body.Length
      $res.OutputStream.Write($body, 0, $body.Length)
    }
  } catch {
    try { $res.StatusCode = 500 } catch {}
  } finally {
    try { $res.Close() } catch {}
  }
}
$listener.Stop()
Write-Host 'Server fermato.'