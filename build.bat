@echo off
setlocal enabledelayedexpansion

echo ========================================================
echo   GitFlow Desktop - Standalone EXE Builder
echo ========================================================
echo.

set "ROOT=%~dp0"
set "BUILD_DIR=%ROOT%build"
set "DIST_DIR=%ROOT%dist"
set "PHP_ZIP=%BUILD_DIR%\php_runtime.zip"
set "APP_ZIP=%BUILD_DIR%\app_bundle.zip"
set "OUT_EXE=%DIST_DIR%\GitFlow.exe"
set "CSC=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
set "ICON_ARG="

if exist "%ROOT%gitflow.ico" (
    set ICON_ARG=/win32icon:"%ROOT%gitflow.ico"
)

if not exist "%CSC%" (
    set "CSC=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
)

if not exist "%CSC%" (
    echo [!] Error: C# compiler csc.exe not found in %CSC%
    pause
    exit /b 1
)

if not exist "%BUILD_DIR%" mkdir "%BUILD_DIR%"
if not exist "%DIST_DIR%" mkdir "%DIST_DIR%"

:: Close previous instance if running so the file is not locked
powershell -NoProfile -Command "Get-Process -Name GitFlow -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.Id -Force }" >nul 2>&1

:: 1. Verify / cache portable PHP runtime package
if not exist "%PHP_ZIP%" (
    echo [*] First time: Packaging portable PHP runtime into %PHP_ZIP%...
    if not exist "%ROOT%bin\php\php.exe" (
        echo [!] Error: bin\php\php.exe missing! Please ensure bin\php exists.
        pause
        exit /b 1
    )
    powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('%ROOT%bin', '%PHP_ZIP%', [System.IO.Compression.CompressionLevel]::Optimal, $false)"
    if not exist "%PHP_ZIP%" (
        echo [!] Error: Failed to create php_runtime.zip
        pause
        exit /b 1
    )
    echo [*] PHP runtime packaged successfully.
) else (
    echo [*] Using cached PHP runtime: %PHP_ZIP%
)

:: 2. Package current server.php and public/ assets into app_bundle.zip
echo [*] Packaging app bundle into %APP_ZIP%...
powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; $stage = Join-Path $env:TEMP ('gitflow_app_' + [Guid]::NewGuid().ToString('N')); New-Item -ItemType Directory -Path $stage | Out-Null; Copy-Item '%ROOT%server.php' -Destination $stage; Copy-Item '%ROOT%public' -Destination $stage -Recurse; if (Test-Path '%APP_ZIP%') { Remove-Item '%APP_ZIP%' -Force }; [System.IO.Compression.ZipFile]::CreateFromDirectory($stage, '%APP_ZIP%', [System.IO.Compression.CompressionLevel]::Fastest, $false); Remove-Item $stage -Recurse -Force"
if not exist "%APP_ZIP%" (
    echo [!] Error: Failed to create app_bundle.zip
    pause
    exit /b 1
)

:: 3. Compile standalone .exe directly into dist/ folder
echo [*] Compiling standalone executable with csc.exe...
"%CSC%" /nologo /target:winexe /optimize+ /platform:x64 %ICON_ARG% /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /resource:"%PHP_ZIP%",php_runtime.zip /resource:"%APP_ZIP%",app_bundle.zip /out:"%OUT_EXE%" "%ROOT%launcher.cs"

if %ERRORLEVEL% equ 0 (
    copy /y "%OUT_EXE%" "%ROOT%GitFlow.exe" >nul 2>&1
    echo.
    echo ========================================================
    echo   BUILD SUCCESSFUL!
    echo   Output executable: dist\GitFlow.exe
    echo   Also mirrored at:  GitFlow.exe
    echo   Zero runtime dependencies - ready to distribute!
    echo ========================================================
) else (
    echo.
    echo [!] Build failed with error code %ERRORLEVEL%.
)

echo.
exit /b %ERRORLEVEL%

