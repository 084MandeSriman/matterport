@echo off
title Appartement Tour
cd /d "%~dp0"

echo Starting the apartment tour...
echo.

REM Start the local server in its own minimized window (tries "python", then "py -3")
start "AppartementServer - do not close while viewing the tour" /min cmd /c "python -m http.server 8080 || py -3 -m http.server 8080 || (echo. & echo Could not find Python. Please install it from https://python.org and try again. & pause)"

REM Give the server a moment to start, then open the browser
ping -n 3 127.0.0.1 >nul
start "" http://localhost:8080

echo Your browser should now be opening the tour at http://localhost:8080
echo.
echo IMPORTANT: a second small window titled "AppartementServer" is running
echo the server in the background - keep it open while you use the tour.
echo Closing that window (or this one) will stop the tour.
echo.
pause
