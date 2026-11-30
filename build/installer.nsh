; Mars Cosmos installer: always install for the current Windows user, so the
; "Who should this application be installed for?" page is never shown.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend
