@echo off
setlocal
cd /d "%~dp0"
set "PADDOCK_PROFILE_SWITCH="
if "%PADDOCK_STALL_PROFILE%"=="1" set "PADDOCK_PROFILE_SWITCH=--stall-profile"
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0" %PADDOCK_PROFILE_SWITCH%
