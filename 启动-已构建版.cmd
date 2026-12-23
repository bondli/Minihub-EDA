@echo off
cd /d "%~dp0"
set "ELECTRON_RUN_AS_NODE="
where node >nul 2>nul
if errorlevel 1 goto :no_node
node "%~dp0scripts\start-local.mjs" built
if errorlevel 1 pause
exit /b
:no_node
echo Node.js not found. Install Node.js and add it to PATH.
pause
exit /b 1
