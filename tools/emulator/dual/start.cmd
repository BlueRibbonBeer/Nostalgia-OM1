@echo off
setlocal
pushd "%~dp0..\..\.."
if defined EP1_BIN goto run
if defined EP1_STOCK goto run
if defined EP1_V21 goto run
if defined EP1_V26 goto run
if exist "..\ep1-test\DCOLYMP\E0689999.BIN" for %%F in ("..\ep1-test\DCOLYMP\E0689999.BIN") do set "EP1_STOCK=%%~fF"
if exist "out-local\dual\ep1-21.bin" set "EP1_V21=%CD%\out-local\dual\ep1-21.bin"
if not defined EP1_V26 if exist "out-local\dual\ep1-26.bin" set "EP1_V26=%CD%\out-local\dual\ep1-26.bin"
:run
set "WSLENV=EP1_STOCK/p:EP1_V21/p:EP1_V26/p:EP1_BIN/p:%WSLENV%"
echo Nostalgia-OM ^| Open the local URL printed after the checks. Press Ctrl+C to stop.
wsl.exe --exec bash tools/emulator/dual/start.sh %*
set "rc=%errorlevel%"
if "%~1"=="" if "%rc%"=="1" pause
popd
endlocal & exit /b %rc%
