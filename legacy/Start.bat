@echo off
cd /d "%~dp0"
if exist "dist\BENTEN\BENTEN.exe" (
 start "" "dist\BENTEN\BENTEN.exe"
 exit /b
)
if not exist ".venv\Scripts\python.exe" (
 python -m venv .venv || goto fail
)
if not exist ".venv\ready" goto install
.venv\Scripts\python.exe -c "import webview" 2>nul && goto launch
:install
.venv\Scripts\python.exe -m pip install -r requirements.txt || goto fail
echo ready>.venv\ready
:launch
start "" ".venv\Scripts\pythonw.exe" desktop.py
exit /b
:fail
pause
