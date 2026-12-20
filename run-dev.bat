@echo off
REM ============================================================
REM  52Game - local dev launcher
REM ============================================================
REM  Double-click to:
REM    1. Verify Node.js is installed
REM    2. Install dependencies (only if needed)
REM    3. Start the Vite dev server
REM    4. Open the game in your default browser
REM
REM  Press Ctrl+C in this window to stop the server.
REM ============================================================

setlocal
title 52Game - Dev Server

cd /d "%~dp0"

echo.
echo ============================================================
echo   52Game - starting local dev server
echo ============================================================
echo.

REM --- Check Node ---
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js was not found on your PATH.
    echo         Install Node 18+ from https://nodejs.org/ and try again.
    echo.
    pause
    exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set NODE_VER=%%v
echo [OK]   Node %NODE_VER% detected.

REM --- Install dependencies if node_modules is missing ---
if not exist "node_modules\" (
    echo [..]  node_modules not found - running "npm install"...
    echo.
    call npm.cmd install
    if errorlevel 1 (
        echo.
        echo [ERROR] npm install failed. See messages above.
        pause
        exit /b 1
    )
    echo.
    echo [OK]   Dependencies installed.
) else (
    echo [OK]   Dependencies already installed.
)

echo.
echo ============================================================
echo   Launching Vite dev server on http://localhost:5173/
echo   Opening browser in 3 seconds...
echo   Press Ctrl+C in this window to stop.
echo ============================================================
echo.

REM --- Open browser shortly after server boots ---
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:5173/"

REM --- Run the dev server (blocks until Ctrl+C) ---
call npm.cmd run dev

echo.
echo Dev server stopped.
pause
endlocal
