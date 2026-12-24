@echo off
cd /d "%~dp0"

if not exist ".env" (
  if exist ".env.example" (
    copy ".env.example" ".env" >nul
  )
)

echo Starting Watershed...
start "" /b cmd /c "timeout /t 1 /nobreak >nul && start "" "http://127.0.0.1:8888""
node src/server.js

if errorlevel 1 (
  echo.
  echo Watershed exited with an error.
  pause
)
