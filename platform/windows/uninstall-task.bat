@echo off
taskkill /F /IM orbasy-print-driver.exe 2>nul
schtasks /Delete /F /TN "OrbasyPrintDriver"
echo Tarefa removida.
