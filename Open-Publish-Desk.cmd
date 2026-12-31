@echo off
setlocal
cd /d "%~dp0"
set "OPD_NODE=node"
if exist "%~dp0runtime\node.exe" set "OPD_NODE=%~dp0runtime\node.exe"
if not exist "node_modules\playwright-core\package.json" (
  echo Missing dependencies. Run npm ci or download the Windows ZIP from Releases.
  pause
  exit /b 1
)
echo Open Publish Desk - keep this window open while publishing.
echo Close this window only after your scheduled jobs finish.
"%OPD_NODE%" src\main.cjs --open
if errorlevel 1 pause
