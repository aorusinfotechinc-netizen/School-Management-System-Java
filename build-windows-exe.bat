@echo off
setlocal enabledelayedexpansion

echo ==================================================
echo  SchoolDesk Desktop — Windows EXE Installer Builder
echo ==================================================
echo.

where java >nul 2>&1 || (echo [ERROR] JDK 21 not found in PATH. & exit /b 1)
where mvn >nul 2>&1 || (echo [ERROR] Maven not found in PATH. & exit /b 1)
where jpackage >nul 2>&1 || (echo [ERROR] jpackage not found. Install JDK 21 full distribution. & exit /b 1)

echo [1/3] Building shaded desktop JAR with Maven...
call mvn -q -pl common,desktop -am package -DskipTests
if errorlevel 1 (
    echo [ERROR] Maven build failed.
    exit /b 1
)

if not exist "desktop\target\package\desktop.jar" (
    echo [ERROR] Expected desktop\target\package\desktop.jar was not created.
    exit /b 1
)

if exist "dist-windows" rmdir /s /q "dist-windows"
mkdir "dist-windows"

echo [2/3] Running jpackage to produce SchoolDesk Windows EXE installer...
jpackage ^
  --type exe ^
  --name "SchoolDesk" ^
  --app-version "2.0.0" ^
  --vendor "SchoolDesk" ^
  --input "desktop\target\package" ^
  --main-jar "desktop.jar" ^
  --main-class "com.schooldesk.desktop.Launcher" ^
  --dest "dist-windows" ^
  --win-dir-chooser ^
  --win-menu ^
  --win-shortcut

if errorlevel 1 (
    echo [ERROR] jpackage failed. Ensure WiX Toolset 3.14 is installed and on PATH.
    exit /b 1
)

echo.
echo [3/3] Done! Installer saved inside dist-windows\
dir /b "dist-windows"
endlocal
