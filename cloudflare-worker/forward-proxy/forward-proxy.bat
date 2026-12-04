@echo off
setlocal
cd /d "%~dp0"
title Forward upxu.net -> captcha.kietvh.io.vn

rem Yeu cau quyen Administrator de bind port 80.
fltmc >nul 2>&1
if errorlevel 1 (
    echo Can quyen Administrator, dang yeu cau UAC...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

if not exist "forward-proxy.exe" (
    echo [LOI] Khong thay forward-proxy.exe trong thu muc nay.
    pause
    exit /b 1
)

echo ===============================================
echo  Forward http://upxu.net:80
echo       -> http://captcha.kietvh.io.vn
echo ===============================================
echo  Nho them vao hosts:
echo    127.0.0.1 upxu.net
echo  (C:\Windows\System32\drivers\etc\hosts)
echo.
echo  Ctrl+C de dung.
echo.

forward-proxy.exe -listen 127.0.0.1:80 -target http://captcha.kietvh.io.vn

echo.
echo Proxy da dung.
pause
