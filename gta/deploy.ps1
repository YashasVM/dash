$ErrorActionPreference = 'Stop'
$gtaDir = $PSScriptRoot
$dashDir = Split-Path $gtaDir -Parent
$distGta = Join-Path $gtaDir '.dist\gta'

# Refresh telemetry JSON
node (Join-Path $gtaDir 'sync-data.mjs')

# Ensure self-contained font + favicon exist
New-Item -ItemType Directory -Force -Path (Join-Path $gtaDir 'fonts') | Out-Null
Copy-Item -LiteralPath (Join-Path $dashDir 'fonts\geist-pixel.woff2') -Destination (Join-Path $gtaDir 'fonts\geist-pixel.woff2') -Force
Copy-Item -LiteralPath (Join-Path $dashDir 'favicon.svg') -Destination (Join-Path $gtaDir 'favicon.svg') -Force

# Stage static assets under .dist/gta so Worker serves /gta and /gta/*
if (Test-Path (Join-Path $gtaDir '.dist')) {
    Remove-Item -LiteralPath (Join-Path $gtaDir '.dist') -Recurse -Force
}
New-Item -ItemType Directory -Force -Path (Join-Path $distGta 'fonts') | Out-Null
Copy-Item -LiteralPath (Join-Path $gtaDir 'index.html') -Destination $distGta -Force
Copy-Item -LiteralPath (Join-Path $gtaDir 'styles.css') -Destination $distGta -Force
Copy-Item -LiteralPath (Join-Path $gtaDir 'app.js') -Destination $distGta -Force
Copy-Item -LiteralPath (Join-Path $gtaDir 'data.json') -Destination $distGta -Force
Copy-Item -LiteralPath (Join-Path $gtaDir 'favicon.svg') -Destination $distGta -Force
Copy-Item -LiteralPath (Join-Path $gtaDir 'fonts\geist-pixel.woff2') -Destination (Join-Path $distGta 'fonts\geist-pixel.woff2') -Force

# Deploy via cf CLI
$env:CLOUDFLARE_ACCOUNT_ID = 'bb13c5aed893f0140aacff72cab0747b'
Push-Location $gtaDir
try {
    cf deploy .dist
} finally {
    Pop-Location
}
