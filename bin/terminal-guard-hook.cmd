@echo off
rem The terminal guard for a Claude on Windows: %1 is the Electron to run it with.
rem A guard that cannot run must not hold up Claude, so this always ends well.
set "ELECTRON_RUN_AS_NODE=1"
"%~1" "%~dp0terminal-guard-hook.js" --whitebox-terminal-guard
exit /b 0
