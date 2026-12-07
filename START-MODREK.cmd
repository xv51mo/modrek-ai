@echo off
setlocal
cd /d "%~dp0"
title MODREK AI - Local Studio
echo MODREK AI - Windows local launcher
echo Runs locally, without Codespaces or public ports.
if not exist ".modrek-studio\windows-ready" (
  echo First run needs free software and model downloads. No paid API is activated.
  choice /C YN /M "Install required local dependencies"
  if errorlevel 2 exit /b 0
)
set "NODEEXE=node"
node -e "process.exit(+process.versions.node.split('.')[0]>=22?0:1)" >nul 2>&1
if errorlevel 1 (
  if exist "%ProgramFiles%\nodejs\node.exe" set "NODEEXE=%ProgramFiles%\nodejs\node.exe"
)
"%NODEEXE%" -e "process.exit(+process.versions.node.split('.')[0]>=22?0:1)" >nul 2>&1
if errorlevel 1 (
  winget install --id OpenJS.NodeJS.LTS -e --source winget
  if errorlevel 1 goto failed
  if exist "%ProgramFiles%\nodejs\node.exe" set "NODEEXE=%ProgramFiles%\nodejs\node.exe"
)
"%NODEEXE%" -e "process.exit(+process.versions.node.split('.')[0]>=22?0:1)" >nul 2>&1
if errorlevel 1 goto restart
if not exist ".modrek-studio\windows-ready" (
  call :setup
  if errorlevel 1 goto failed
)
if not exist ".env" copy ".env.example" ".env" >nul
set "HOST=127.0.0.1"
set "PORT=3000"
"%NODEEXE%" studio/launch-local.mjs
if errorlevel 1 goto failed
exit /b 0
:setup
set "PYEXE=py"
set "PYARG=-3.12"
py -3.12 -c "import sys" >nul 2>&1
if errorlevel 1 (
  if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" (
    set "PYEXE=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
    set "PYARG="
  )
)
"%PYEXE%" %PYARG% -c "import sys" >nul 2>&1
if errorlevel 1 (
  winget install --id Python.Python.3.12 -e --source winget
  if errorlevel 1 exit /b 1
  if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" (
    set "PYEXE=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
    set "PYARG="
  )
  if exist "%ProgramFiles%\Python312\python.exe" (
    set "PYEXE=%ProgramFiles%\Python312\python.exe"
    set "PYARG="
  )
)
"%PYEXE%" %PYARG% -c "import sys" >nul 2>&1
if errorlevel 1 (
  echo Python not detected. Close this window, then double-click START-MODREK.cmd again.
  exit /b 1
)
"%PYEXE%" %PYARG% -m venv ".modrek-studio\venv"
if errorlevel 1 exit /b 1
".modrek-studio\venv\Scripts\python.exe" -m pip install --disable-pip-version-check piper-tts Pillow imageio-ffmpeg
if errorlevel 1 exit /b 1
".modrek-studio\venv\Scripts\python.exe" studio/setup-windows.py
exit /b %errorlevel%
:restart
echo Node.js not detected. Close this window and open the launcher again.
pause
exit /b 1
:failed
echo Setup or startup failed. Copy the error above. No changes to Codespaces were made.
pause
exit /b 1
