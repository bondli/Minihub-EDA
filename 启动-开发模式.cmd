@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PATH=%~dp0..\tools\node\node-v26.15.0-win-x64;%PATH%"
set "ELECTRON_RUN_AS_NODE="
set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
call npm.cmd run dev -- --noSandbox
pause
