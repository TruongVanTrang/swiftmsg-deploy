$ErrorActionPreference = 'Stop'
$serverDirectory = Split-Path -Parent $PSScriptRoot
$databaseDirectory = Join-Path $serverDirectory '.data-rs'
New-Item -ItemType Directory -Force -Path $databaseDirectory | Out-Null
$mongoExecutable = Get-ChildItem -Path 'C:\Program Files\MongoDB\Server\*\bin\mongod.exe' | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
if (-not $mongoExecutable) { throw 'MongoDB Server is not installed. Use Docker Compose instead.' }
Start-Process -FilePath $mongoExecutable -ArgumentList @('--dbpath', ('"' + $databaseDirectory + '"'), '--replSet', 'rs0', '--bind_ip', '127.0.0.1', '--port', '27018', '--logpath', ('"' + (Join-Path $databaseDirectory 'mongod.log') + '"')) -WindowStyle Hidden
Write-Output 'Started MongoDB on port 27018. Next: npm run db:init'
