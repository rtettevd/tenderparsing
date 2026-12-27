@echo off
cd /d "%~dp0"
set NODE_ENV=production
set NODE_USE_SYSTEM_CA=1
set "NODE_EXTRA_CA_CERTS=%~dp0certs\russian_trusted_bundle.pem"
start "TenderScan local" /min cmd /c "node --use-system-ca server.ts"
timeout /t 4 /nobreak >nul
start "" http://127.0.0.1:3000
echo Schedule running. Keep this window and TenderScan local open.
:loop
curl.exe -fsS -X POST http://127.0.0.1:3000/api/data -H "Content-Type: application/json" -d "{\"action\":\"tick\"}" >nul
timeout /t 60 /nobreak >nul
goto loop
