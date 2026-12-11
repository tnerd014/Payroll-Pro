; Custom NSIS pre-install & pre-uninstall hook for Payroll Pro
; 1. Force-closes any lingering Payroll Pro.exe processes so file locks never block upgrades.
; 2. Cleans up legacy unpacked @capacitor Android build paths (which could exceed Windows' 260-char MAX_PATH
;    when old-uninstaller.exe moves files to %TEMP%) using the \\?\ extended-length path prefix.

!macro customCheckAppRunning
  nsExec::ExecToLog '"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}" /T'
  Pop $0
  Sleep 300

  ${If} $INSTDIR != ""
    nsExec::ExecToLog '"$SYSDIR\cmd.exe" /C if exist "\\?\$INSTDIR\resources\app.asar.unpacked\node_modules\@capacitor" rmdir /S /Q "\\?\$INSTDIR\resources\app.asar.unpacked\node_modules\@capacitor"'
    Pop $0
  ${EndIf}
!macroend
