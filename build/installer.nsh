; Clean up any temporary "PRISM" test installation if present before upgrading Prism Soundboard in-place
!macro customInit
  nsExec::ExecToLog 'taskkill /F /IM "PRISM.exe" /T'

  ${If} ${FileExists} "$LOCALAPPDATA\Programs\PRISM\Uninstall PRISM.exe"
    ExecWait '"$LOCALAPPDATA\Programs\PRISM\Uninstall PRISM.exe" /S _?=$LOCALAPPDATA\Programs\PRISM'
    RMDir /r "$LOCALAPPDATA\Programs\PRISM"
  ${EndIf}

  Delete "$DESKTOP\PRISM.lnk"
  Delete "$SMPROGRAMS\PRISM.lnk"
  RMDir /r "$SMPROGRAMS\PRISM"
!macroend
