# Swoopera's little web server. It hands the files in web\ to your browser and nothing else.
# It listens on this computer only (localhost), so nobody else on the network can reach it.
# Windows PowerShell 5.1, nothing to install.
param([int]$Port = 8780, [switch]$NoBrowser)

$web = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'web'))
$mime = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
           '.json' = 'application/json; charset=utf-8'; '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'
           '.ico' = 'image/x-icon'; '.txt' = 'text/plain; charset=utf-8'; '.wasm' = 'application/wasm' }

$listener = $null
foreach ($p in $Port..($Port + 9)) {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://localhost:$p/")
    try { $l.Start(); $listener = $l; $Port = $p; break } catch { $l.Close() }
}
if (-not $listener) { Write-Host "Could not find a free port between $Port and $($Port + 9)."; exit 1 }

$url = "http://localhost:$Port/"
Write-Host ""
Write-Host "  Swoopera is running at $url"
Write-Host "  Keep this window open while you use it. Close it to stop Swoopera."
Write-Host ""
if (-not $NoBrowser) { Start-Process $url }

try {
    while ($listener.IsListening) {
        $task = $listener.GetContextAsync()
        while (-not $task.Wait(200)) { }
        $ctx = $task.Result
        $res = $ctx.Response
        try {
            $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
            if ($rel -eq '') { $rel = 'index.html' }
            $file = [IO.Path]::GetFullPath((Join-Path $web $rel))
            if ($ctx.Request.HttpMethod -ne 'GET' -and $ctx.Request.HttpMethod -ne 'HEAD') {
                $res.StatusCode = 405
            } elseif (-not $file.StartsWith($web + [IO.Path]::DirectorySeparatorChar) -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
                $res.StatusCode = 404
            } else {
                $bytes = [IO.File]::ReadAllBytes($file)
                $type = $mime[[IO.Path]::GetExtension($file).ToLower()]
                if (-not $type) { $type = 'application/octet-stream' }
                $res.ContentType = $type
                $res.Headers['Cache-Control'] = 'no-cache'
                # These two let the browser use all of the processor's cores when it maps a place from a video.
                $res.Headers['Cross-Origin-Opener-Policy'] = 'same-origin'
                $res.Headers['Cross-Origin-Embedder-Policy'] = 'require-corp'
                $res.ContentLength64 = $bytes.Length
                if ($ctx.Request.HttpMethod -eq 'GET') { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
            }
        } catch {
            try { $res.StatusCode = 500 } catch { }
        } finally {
            try { $res.Close() } catch { }
        }
    }
} finally {
    $listener.Stop()
}
