@echo off
cd /d "%~dp0"
if not exist "node_modules\@mediapipe\tasks-vision\vision_bundle.mjs" (
  call npm ci --ignore-scripts
  if errorlevel 1 (pause & exit /b 1)
)
if not exist "mixer\bin\Release\net10.0-windows10.0.19041.0\Mixer.exe" (
  dotnet build mixer -c Release --nologo
  if errorlevel 1 (pause & exit /b 1)
)
if not exist "desktop\bin\Release\net10.0-windows\AudioFocus.exe" (
  dotnet build desktop -c Release --nologo
  if errorlevel 1 (pause & exit /b 1)
)
start "" "desktop\bin\Release\net10.0-windows\AudioFocus.exe"
