@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "ELECTRON_RUN_AS_NODE="
if exist "..\tools\node\node-v26.15.0-win-x64\node.exe" (
  set "NODE_EXE=%CD%\..\tools\node\node-v26.15.0-win-x64\node.exe"
) else (
  set "NODE_EXE=node"
)
"%NODE_EXE%" scripts\release.mjs %*
echo.
pause
