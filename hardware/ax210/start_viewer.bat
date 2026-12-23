@echo off
chcp 65001 >nul
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 start_viewer.py
) else (
  python start_viewer.py
)
pause
