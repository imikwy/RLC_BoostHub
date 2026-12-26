@echo off
rem BoostHub: the uninstall's window. "Uninstall RLC BoostHub.bat" in the install folder and the hub's
rem Settings -> Setup -> "Uninstall BoostHub" copy this file to %TEMP% and start it from there: the install folder
rem goes, this file must not be in it. First argument: the install folder; the rest goes on to uninstall.js
rem (--keep-saves, --delete-saves, --wait-pid <pid>).
rem   1. the runtime: RL Career Hub's own (install.json hubDir), else BoostHub's copy of the game,
rem   2. uninstall.js checks and shows the question about the saves (code 5: the hub's runtime cannot read a key),
rem      choice.exe takes 1, 2 or 3 here, and uninstall.js does the rest with that answer,
rem   3. code 3: the runtime was the game copy: it is removed here, once uninstall.js has ended.
rem No labels: works with LF line ends too. The last line deletes this file.
setlocal EnableExtensions DisableDelayedExpansion
rem started where it lies (installer\ of the install): it hands over to its copy in %TEMP%, with the install folder
if /i not "%~nx0"=="rlc-boosthub-uninstall.cmd" (
  copy /y "%~f0" "%TEMP%\rlc-boosthub-uninstall.cmd" >nul
  "%TEMP%\rlc-boosthub-uninstall.cmd" "%~dp0.." %*
)
title RLC BoostHub
cd /d "%TEMP%"
set "BH_ROOT=%~f1"
set "BH_LANG=en"
set "BH_HUB="
set "BH_EXE="
set "BH_CP="
for /f %%L in ('powershell.exe -NoProfile -NonInteractive -Command "(Get-UICulture).TwoLetterISOLanguageName" 2^>nul') do set "BH_LANG=%%L"
for /f "usebackq delims=" %%H in (`powershell.exe -NoProfile -NonInteractive -Command "try { [string](Get-Content -Raw -LiteralPath (Join-Path $env:BH_ROOT 'install.json') | ConvertFrom-Json).hubDir } catch { }" 2^>nul`) do set "BH_HUB=%%H"
if defined BH_HUB if exist "%BH_HUB%\RL Career Hub.exe" set "BH_EXE=%BH_HUB%\RL Career Hub.exe"
if not defined BH_EXE if exist "%BH_ROOT%\game\RL Career Hub.exe" set "BH_EXE=%BH_ROOT%\game\RL Career Hub.exe"

if not exist "%BH_ROOT%\installer\uninstall.js" set "BH_EXE="
if not defined BH_EXE (
  echo.
  if /i "%BH_LANG%"=="de" (
    echo In "%BH_ROOT%" wurde keine vollstaendige RLC BoostHub-Installation gefunden: nichts wurde entfernt.
    echo Loesche den Ordner von Hand, wenn du sicher bist, dass er weg soll.
  ) else (
    echo No complete RLC BoostHub install was found in "%BH_ROOT%": nothing was removed.
    echo Delete the folder by hand if you are sure it should go.
  )
  echo.
  pause
  exit /b 1
)

rem UTF-8 for umlauts and folder names; restored at the end
for /f "tokens=2 delims=:." %%C in ('chcp') do set "BH_CP=%%C"
chcp 65001 >nul
set "ELECTRON_RUN_AS_NODE=1"
set "BOOSTHUB_LANG=%BH_LANG%"
"%BH_EXE%" "%BH_ROOT%\installer\uninstall.js" --root "%BH_ROOT%" %*
set "BH_RC=%errorlevel%"
set "BH_ANSWER="
if "%BH_RC%"=="5" (
  "%SystemRoot%\System32\choice.exe" /c 123 /n
  if errorlevel 4 (set "BH_ANSWER=none") else if errorlevel 3 (set "BH_ANSWER=3") else if errorlevel 2 (set "BH_ANSWER=2") else if errorlevel 1 (set "BH_ANSWER=1") else (set "BH_ANSWER=none")
)
if defined BH_ANSWER "%BH_EXE%" "%BH_ROOT%\installer\uninstall.js" --root "%BH_ROOT%" --answer %BH_ANSWER% %*
if defined BH_ANSWER set "BH_RC=%errorlevel%"
set "ELECTRON_RUN_AS_NODE="
set "BOOSTHUB_LANG="
if defined BH_CP chcp %BH_CP% >nul

rem the game copy was the runtime: it has ended now, so its folder and then the install folder (if empty) can go
if "%BH_RC%"=="3" (
  if exist "%BH_ROOT%\game" rd /s /q "%BH_ROOT%\game"
  if exist "%BH_ROOT%" rd "%BH_ROOT%" 2>nul
  set "BH_RC=0"
  if exist "%BH_ROOT%\game" set "BH_RC=1"
)

echo.
if "%BH_RC%"=="0" "%SystemRoot%\System32\timeout.exe" /t 30
if not "%BH_RC%"=="0" pause
(goto) 2>nul & del "%~f0"
