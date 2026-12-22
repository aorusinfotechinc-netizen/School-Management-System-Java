#Requires -Version 5.1
<#
.SYNOPSIS
    Automatically installs missing build tools (JDK 21, Maven, WiX 3.14) and
    builds the SchoolDesk Windows EXE installer inside .\dist-windows\.

.USAGE
    powershell -ExecutionPolicy Bypass -File .\build-windows-exe.ps1
#>

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

# Always run from the folder containing this script (project root)
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ProjectRoot

$ToolsDir = Join-Path $ProjectRoot ".tools"
New-Item -ItemType Directory -Force -Path $ToolsDir | Out-Null

function Refresh-Path {
    $machinePath = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [System.Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = ($machinePath, $userPath -join ";")
}

function Find-Java21Home {
    if ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME "bin\jpackage.exe"))) {
        $ver = & (Join-Path $env:JAVA_HOME "bin\java.exe") -version 2>&1 | Out-String
        if ($ver -match '"21\.') { return $env:JAVA_HOME }
    }
    $cmd = Get-Command jpackage.exe -ErrorAction SilentlyContinue
    if ($cmd) {
        $binDir = Split-Path -Parent $cmd.Source
        $javaExe = Join-Path $binDir "java.exe"
        if (Test-Path $javaExe) {
            $ver = & $javaExe -version 2>&1 | Out-String
            if ($ver -match '"21\.') { return (Split-Path -Parent $binDir) }
        }
    }
    foreach ($base in @("C:\Program Files\Eclipse Adoptium", "C:\Program Files\Java", "C:\Program Files\Microsoft")) {
        if (Test-Path $base) {
            $match = Get-ChildItem $base -Directory -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -match "jdk-?21" -and (Test-Path (Join-Path $_.FullName "bin\jpackage.exe")) } |
                Select-Object -First 1
            if ($match) { return $match.FullName }
        }
    }
    return $null
}

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host " SchoolDesk Desktop - Automatic Windows EXE Build" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Ensure JDK 21 (with jpackage)
$JavaHome = Find-Java21Home
if (-not $JavaHome) {
    Write-Host "[1/4] JDK 21 not found. Installing Eclipse Temurin JDK 21 via winget..." -ForegroundColor Yellow
    if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) {
        throw "winget is not available. Please install JDK 21 from https://adoptium.net/ and re-run."
    }
    winget install --id EclipseAdoptium.Temurin.21.JDK -e --accept-source-agreements --accept-package-agreements
    Refresh-Path
    $JavaHome = Find-Java21Home
    if (-not $JavaHome) {
        throw "JDK 21 was installed but jpackage.exe was not found. Open a new PowerShell window and re-run."
    }
}
$env:JAVA_HOME = $JavaHome
$env:Path = (Join-Path $JavaHome "bin") + ";" + $env:Path
Write-Host "[1/4] Using JDK 21: $JavaHome" -ForegroundColor Green

# 2. Ensure Apache Maven
if (-not (Get-Command mvn.cmd -ErrorAction SilentlyContinue) -and -not (Get-Command mvn -ErrorAction SilentlyContinue)) {
    $LocalMvnBin = Join-Path $ToolsDir "apache-maven-3.9.9\bin"
    if (-not (Test-Path (Join-Path $LocalMvnBin "mvn.cmd"))) {
        Write-Host "[2/4] Maven not found. Downloading portable Apache Maven 3.9.9..." -ForegroundColor Yellow
        $mvnZip = Join-Path $ToolsDir "maven.zip"
        Invoke-WebRequest -Uri "https://archive.apache.org/dist/maven/maven-3/3.9.9/binaries/apache-maven-3.9.9-bin.zip" -OutFile $mvnZip -UseBasicParsing
        Expand-Archive -Path $mvnZip -DestinationPath $ToolsDir -Force
        Remove-Item $mvnZip -Force
    }
    $env:Path = $LocalMvnBin + ";" + $env:Path
}
Write-Host "[2/4] Maven ready: $((Get-Command mvn.cmd, mvn -ErrorAction SilentlyContinue | Select-Object -First 1).Source)" -ForegroundColor Green

# 3. Ensure WiX Toolset 3.14 (jpackage requires WiX 3.x, NOT WiX 4/5)
$WixBin = $null
foreach ($candidate in @(
    "C:\Program Files (x86)\WiX Toolset v3.14\bin",
    "C:\Program Files\WiX Toolset v3.14\bin",
    (Join-Path $ToolsDir "wix314")
)) {
    if (Test-Path (Join-Path $candidate "candle.exe")) {
        $WixBin = $candidate
        break
    }
}
if (-not $WixBin) {
    Write-Host "[3/4] WiX Toolset 3.14 not found. Downloading portable WiX 3.14.1 binaries..." -ForegroundColor Yellow
    $wixDir = Join-Path $ToolsDir "wix314"
    $wixZip = Join-Path $ToolsDir "wix314-binaries.zip"
    New-Item -ItemType Directory -Force -Path $wixDir | Out-Null
    Invoke-WebRequest -Uri "https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip" -OutFile $wixZip -UseBasicParsing
    Expand-Archive -Path $wixZip -DestinationPath $wixDir -Force
    Remove-Item $wixZip -Force
    $WixBin = $wixDir
}
$env:Path = $WixBin + ";" + $env:Path
Write-Host "[3/4] Using WiX 3.14: $WixBin" -ForegroundColor Green

# 4. Build shaded desktop JAR and package EXE
Write-Host "[4/4] Building SchoolDesk Desktop JAR and Windows EXE installer..." -ForegroundColor Cyan
& mvn -B -pl common,desktop -am package -DskipTests
if ($LASTEXITCODE -ne 0) {
    throw "Maven build failed with exit code $LASTEXITCODE."
}

$InputDir = Join-Path $ProjectRoot "desktop\target\package"
$MainJar = Join-Path $InputDir "desktop.jar"
if (-not (Test-Path $MainJar)) {
    throw "Expected JAR not found at $MainJar."
}

$DistDir = Join-Path $ProjectRoot "dist-windows"
if (Test-Path $DistDir) {
    Remove-Item -Recurse -Force $DistDir
}
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

$JPackage = Join-Path $JavaHome "bin\jpackage.exe"
& $JPackage `
    --type exe `
    --name "SchoolDesk" `
    --app-version "2.0.0" `
    --vendor "SchoolDesk" `
    --input $InputDir `
    --main-jar "desktop.jar" `
    --main-class "com.schooldesk.desktop.Launcher" `
    --dest $DistDir `
    --win-dir-chooser `
    --win-menu `
    --win-shortcut

if ($LASTEXITCODE -ne 0) {
    throw "jpackage failed with exit code $LASTEXITCODE."
}

$ExeFiles = Get-ChildItem -Path $DistDir -Filter "*.exe"
Write-Host ""
Write-Host "Build complete!" -ForegroundColor Green
foreach ($exe in $ExeFiles) {
    Write-Host "  Installer: $($exe.FullName)" -ForegroundColor Green
}

# Open output folder in Windows Explorer
Start-Process explorer.exe -ArgumentList $DistDir
