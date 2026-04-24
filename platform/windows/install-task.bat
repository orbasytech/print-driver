@echo off
REM Registra o driver para iniciar com o login do usuário atual.
REM Rode como administrador se o instalador NSIS não foi usado.

set SCRIPT_DIR=%~dp0
set EXE=%SCRIPT_DIR%orbasy-print-driver.exe

schtasks /Create /F /SC ONLOGON /RL HIGHEST /TN "OrbasyPrintDriver" /TR "\"%EXE%\""
if errorlevel 1 (
  echo Falha ao registrar a tarefa. Rode este script como administrador.
  exit /b 1
)

echo Tarefa registrada. O driver iniciará no proximo login.
echo Para iniciar agora:
echo   start "" "%EXE%"
