@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Ara 3D Gen with GNM Face - http://127.0.0.1:5173/app/

rem ---------------------------------------------------------------------------
rem  3d-gen-main_gnm - double-click launcher for Windows
rem  Opens http://127.0.0.1:5173/app/ when the local Vite server is ready.
rem  Press the GNM Face button in the top-right toolbar.
rem  Close this window or press Ctrl+C to stop the server.
rem  Set GNM_NO_OPEN=1 before calling to skip opening a browser.
rem ---------------------------------------------------------------------------

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [ERROR] Node.js was not found in PATH.
  echo         Install Node.js 20 or newer from https://nodejs.org/ and try again.
  goto :fail
)

if not exist "node_modules\vite\bin\vite.js" (
  echo [setup] Installing npm dependencies for 3d-gen-main_gnm...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    goto :fail
  )
)

if not exist "public\assets\catalog.json" (
  echo [setup] Character assets are missing.
  echo         Running the one-time CC0 asset setup; this downloads a large asset pack.
  call npm run setup-assets
  if errorlevel 1 (
    echo [ERROR] Character asset setup failed.
    goto :fail
  )
)

echo.
echo  Ara 3D Gen with GNM Face  -  http://127.0.0.1:5173/app/
echo  Starting the local server... Press Ctrl+C in this window to stop it.
echo  Once the page opens, press "GNM Face" in the top-right toolbar.
echo.

if not defined GNM_NO_OPEN (
  start "" powershell.exe -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 160;$i++){try{$r=Invoke-WebRequest -Uri 'http://127.0.0.1:5173/app/' -UseBasicParsing -TimeoutSec 1; if($r.StatusCode -eq 200){Start-Process 'http://127.0.0.1:5173/app/'; break}}catch{}; Start-Sleep -Milliseconds 250}"
)

call npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
if errorlevel 1 (
  echo.
  echo [ERROR] The server stopped unexpectedly.
  echo         Check that port 5173 is free and Node.js is working.
  goto :fail
)
goto :end

:fail
echo.
pause
exit /b 1

:end
endlocal
exit /b 0
