@echo off
rem ClaudeRules setup: move dot_claude to .claude
cd /d "%~dp0"

if not exist "dot_claude" (
  echo dot_claude not found. Setup is already done.
  pause
  exit /b 0
)

if not exist ".claude" mkdir ".claude"
xcopy /E /I /Y "dot_claude" ".claude" >nul
if errorlevel 1 (
  echo Copy failed.
  pause
  exit /b 1
)

rmdir /S /Q "dot_claude"
echo Setup complete. .claude is ready. You can delete setup.bat.
pause
