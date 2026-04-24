@echo off
taskkill /F /IM orbasy-print-driver.exe 2>nul
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v OrbasyPrintDriver /f >nul 2>&1
REM Limpeza da task antiga (versões anteriores usavam Task Scheduler).
schtasks /Delete /F /TN "OrbasyPrintDriver" >nul 2>&1
echo Autostart removido.
