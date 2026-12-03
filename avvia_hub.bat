@echo off
rem ============================================================================
rem  AVVIA HUB - Open Day Liceo Casardi
rem  Doppio click su questo file: avvia il server locale (PowerShell, nessuna
rem  installazione richiesta) e apre l'Hub nel browser predefinito.
rem  Per fermare: chiudi la finestra del server (Ctrl+C) o la finestra nera.
rem ============================================================================
chcp 65001 >nul
title Hub Open Day - Liceo Casardi
cd /d "%~dp0"

echo.
echo  ============================================================
echo    HUB OPEN DAY - LICEO CASARDI  ^|  server locale
echo  ============================================================
echo.
echo    Indirizzo : http://localhost:8765
echo    Suggerimento : premi F11 nel browser per lo schermo intero
echo.

rem chiave evento: se event.key è accanto a questo file (chiavetta/cartella
rem dell'organizzatore) apri il link GIÀ con #k=…: i PC che resettano il
profilo (localStorage cancellato) ritroveranno comunque la chiave.
set "EVENTKEY="
if exist "%~dp0event.key" set /p EVENTKEY=<"%~dp0event.key"
if defined EVENTKEY (
  echo    Chiave evento: trovata (event.key) — il link include #k=…
  start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8765/index.html#k=%EVENTKEY%"
) else (
  echo    ATTENZIONE: event.key non trovato — apri il link senza chiave
  echo    (la scheda LIM chiedera' il link evento al team)
  start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8765/"
)

rem server in primo piano: Ctrl+C o chiusura finestra = stop
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"

pause