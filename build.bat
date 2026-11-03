@echo off
setlocal enabledelayedexpansion

echo ===================================================
echo  GitFlow Desktop - Fast C# Launcher Build
echo ===================================================

set CSC_PATH=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe

if not exist "%CSC_PATH%" (
    set CSC_PATH=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe
)

if not exist "%CSC_PATH%" (
    echo [ERROR] csc.exe compiler not found in .NET Framework directory.
    exit /b 1
)

echo Using C# Compiler: %CSC_PATH%
echo Compiling launcher.cs into GitFlow.exe...

"%CSC_PATH%" /nologo /target:winexe /optimize+ /platform:x64 /out:GitFlow.exe launcher.cs

if %ERRORLEVEL% equ 0 (
    echo [SUCCESS] GitFlow.exe built successfully.
    echo Binary size:
    for %%I in (GitFlow.exe) do echo   %%~zI bytes
) else (
    echo [FAILED] Compilation error occurred.
    exit /b %ERRORLEVEL%
)

endlocal
