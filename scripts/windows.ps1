# Build from a clean checkout. No browser profile or job data is included.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$name = "Open-Publish-Desk-$version-windows-x64"
$dest = Join-Path (Get-Location) 'dist'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
$scratch = Join-Path $dest ([guid]::NewGuid().ToString())
$stage = Join-Path $scratch $name
New-Item -ItemType Directory -Path $stage | Out-Null
$archive = Join-Path $scratch 'node.zip'
$node = 'node-v24.24.0-win-x64'
if($env:OPD_NODE_ZIP){
  Copy-Item -LiteralPath $env:OPD_NODE_ZIP -Destination $archive
} else {
  Invoke-WebRequest "https://nodejs.org/dist/v24.24.0/$node.zip" -OutFile $archive
}
if((Get-FileHash $archive).Hash -ne '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'){throw 'Node archive hash mismatch'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$runtime = Join-Path $stage 'runtime'
New-Item -ItemType Directory -Path $runtime | Out-Null
$zip = [System.IO.Compression.ZipFile]::OpenRead($archive)
try{
 foreach($file in 'node.exe','LICENSE'){
  [System.IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry("$node/$file"),(Join-Path $runtime $file))
 }
} finally { $zip.Dispose() }
if((Get-AuthenticodeSignature (Join-Path $runtime 'node.exe')).Status -ne 'Valid'){throw 'Node signature validation failed'}
foreach($item in 'src','public','docs','README.md','LICENSE','Open-Publish-Desk.cmd','package.json','package-lock.json'){
 Copy-Item -LiteralPath $item -Destination $stage -Recurse
}
Push-Location $stage
try{
 npm.cmd ci --ignore-scripts --omit=dev --no-fund --no-audit
 if($LASTEXITCODE){throw 'Dependency installation failed'}
} finally { Pop-Location }
$out = Join-Path $dest "$name.zip"
[System.IO.Compression.ZipFile]::CreateFromDirectory($stage,$out,[System.IO.Compression.CompressionLevel]::Optimal,$true)
$checksum = (Get-FileHash $out).Hash.ToLowerInvariant()
"$checksum  $name.zip" | Set-Content -LiteralPath "$out.sha256" -Encoding ascii
Write-Output $out
Write-Output $checksum
