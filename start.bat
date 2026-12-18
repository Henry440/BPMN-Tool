@echo off
rem Startet das Prozess-Tool ohne Docker (Windows).
cd /d "%~dp0"
if not exist .venv ( py -3 -m venv .venv )
call .venv\Scripts\activate.bat
pip install -q -r requirements.txt
python app.py
pause
