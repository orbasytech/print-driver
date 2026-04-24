@echo off
REM Registra o driver para iniciar no login do usuário atual via HKCU\...\Run.
REM Use este script se o instalador NSIS (HKLM\...\Run) não foi aplicado.

set SCRIPT_DIR=%~dp0
set EXE=%SCRIPT_DIR%orbasy-print-driver.exe

reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v OrbasyPrintDriver /t REG_SZ /d "\"%EXE%\"" /f
if errorlevel 1 (
  echo Falha ao registrar autostart em HKCU.
  exit /b 1
)

REM Limpa eventual task scheduler de versões anteriores.
schtasks /Delete /F /TN "OrbasyPrintDriver" >nul 2>&1

echo Autostart registrado. O driver iniciará no proximo login.
echo Para iniciar agora:
echo   start "" "%EXE%"
