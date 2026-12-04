@echo off
setlocal
cd /d "%~dp0"
title Captcha Server

echo ===============================================
echo  Captcha Server (Windows)
echo ===============================================
echo  Thu muc: %CD%
echo.

rem Tim captcha-server.exe: uu tien dist\, fallback cung thu muc
set "EXE=%~dp0dist\captcha-server.exe"
if not exist "%EXE%" set "EXE=%~dp0captcha-server.exe"
if not exist "%EXE%" (
    echo [LOI] Khong thay captcha-server.exe
    echo Dat run.bat canh thu muc "dist" hoac canh captcha-server.exe.
    echo.
    pause
    exit /b 1
)

rem Kiem tra quyen Admin bang fltmc (khong phu thuoc service Server)
fltmc >nul 2>&1
if errorlevel 1 (
    echo [LOI] Can quyen Administrator.
    echo Hay chuot phai run.bat -^> "Run as administrator".
    echo.
    pause
    exit /b 1
)

set "EXTRA="
if /I "%~1"=="--collect" set "EXTRA=-collect"

echo Bind upxu.net -^> 127.0.0.1...
"%EXE%" -hosts-bind
if errorlevel 1 (
    echo [LOI] Bind hosts that bai.
    pause
    exit /b 1
)

echo.
echo Dang chay server tren http://127.0.0.1:80
echo Ctrl+C de dung.
echo.
"%EXE%" %EXTRA% -addr 127.0.0.1:80

echo.
echo Dang unbind hosts...
"%EXE%" -hosts-unbind

echo.
echo Da dung server.
pause
