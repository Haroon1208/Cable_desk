@echo off
title CableDesk - Reset Password
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is required but was not found on this computer.
  echo Install Node.js, then double-click this file again.
  echo.
  pause
  exit /b 1
)
echo Opening the CableDesk password recovery tool...
echo.
node scripts\reset-password.mjs
echo.
pause
