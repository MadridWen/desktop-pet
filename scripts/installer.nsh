!macro customUnInstall
  ${ifNot} ${isUpdated}
    Push $0
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Blossom Desk Pet"
    ${if} $0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
    ${orIf} $0 == "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Blossom Desk Pet"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Blossom Desk Pet"
    ${endIf}
    Pop $0
  ${endIf}
!macroend
