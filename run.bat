@echo off
chcp 65001 >nul
cd /d "%~dp0"

:: Cần quyền Administrator để sửa hosts + bind port 80
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Cần quyền Administrator, đang nâng quyền...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

set EXTRA=
if /I "%~1"=="--collect" set EXTRA=-collect

echo ===============================================
echo  Captcha Server (Windows)
echo ===============================================
echo  Bind upxu.net -^> 127.0.0.1...
dist\captcha-server.exe -hosts-bind

echo  Đang chạy... (Ctrl+C để dừng)
dist\captcha-server.exe %EXTRA% -addr 127.0.0.1:80

echo  Unbind hosts...
dist\captcha-server.exe -hosts-unbind
pause
