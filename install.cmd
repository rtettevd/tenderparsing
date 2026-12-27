@echo off
cd /d "%~dp0"
call npm install || goto error
call npx playwright-core install chromium --only-shell || echo Browser unavailable. Check YANDEX_BROWSER.
call npm run build || goto error
echo Installed. Run start.cmd
pause
exit /b 0
:error
echo Installation failed. Check Node.js and network.
pause
exit /b 1
