; Automatically uninstall legacy "Prism Soundboard" installations when upgrading to PRISM
!macro customInit
  ; 1. Stop any running legacy Prism Soundboard process
  nsExec::ExecToLog 'taskkill /F /IM "Prism Soundboard.exe" /T'

  ; 2. Uninstall per-user legacy Prism Soundboard if present
  ${If} ${FileExists} "$LOCALAPPDATA\Programs\Prism Soundboard\Uninstall Prism Soundboard.exe"
    ExecWait '"$LOCALAPPDATA\Programs\Prism Soundboard\Uninstall Prism Soundboard.exe" /S _?=$LOCALAPPDATA\Programs\Prism Soundboard'
    RMDir /r "$LOCALAPPDATA\Programs\Prism Soundboard"
  ${EndIf}

  ; 3. Uninstall per-machine legacy Prism Soundboard if present
  ${If} ${FileExists} "$PROGRAMFILES64\Prism Soundboard\Uninstall Prism Soundboard.exe"
    ExecWait '"$PROGRAMFILES64\Prism Soundboard\Uninstall Prism Soundboard.exe" /S _?=$PROGRAMFILES64\Prism Soundboard'
    RMDir /r "$PROGRAMFILES64\Prism Soundboard"
  ${EndIf}

  ; 4. Clean up legacy shortcuts and startup entries
  Delete "$DESKTOP\Prism Soundboard.lnk"
  Delete "$SMPROGRAMS\Prism Soundboard.lnk"
  RMDir /r "$SMPROGRAMS\Prism Soundboard"
  Delete "$STARTMENU\Prism Soundboard.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Prism Soundboard"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.Prism Soundboard"
!macroend
