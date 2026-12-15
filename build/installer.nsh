; Mars Cosmos installer: always install for the current Windows user, so the
; "Who should this application be installed for?" page is never shown.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; DB Browser for SQLite (portable, shipped in resources\DB Browser for SQLite): Desktop and Start menu shortcuts,
; and its own entry in Windows "Uninstall or change a program" (current user, no admin needed).
; Keep DBB_VERSION the same as VERSION in scripts/get-dbbrowser.mjs.
!define DBB_VERSION "3.13.1"
!define DBB_DIR "$INSTDIR\resources\DB Browser for SQLite"
!define DBB_EXE "$INSTDIR\resources\DB Browser for SQLite\DB Browser for SQLite.exe"
!define DBB_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MarsCosmos-DBBrowserForSQLite"

!macro customInstall
  CreateShortCut "$DESKTOP\DB Browser for SQLite.lnk" "${DBB_EXE}"
  CreateShortCut "$SMPROGRAMS\DB Browser for SQLite.lnk" "${DBB_EXE}"
  ; its own uninstaller: removes the shortcuts, this list entry and the folder (Mars Cosmos itself stays)
  FileOpen $0 "${DBB_DIR}\Uninstall DB Browser.cmd" w
  FileWrite $0 '@echo off$\r$\n'
  FileWrite $0 'cd /d "%TEMP%"$\r$\n'
  FileWrite $0 'del "$DESKTOP\DB Browser for SQLite.lnk" 2>nul$\r$\n'
  FileWrite $0 'del "$SMPROGRAMS\DB Browser for SQLite.lnk" 2>nul$\r$\n'
  FileWrite $0 'reg delete "HKCU\${DBB_KEY}" /f >nul 2>nul$\r$\n'
  FileWrite $0 '(goto) 2>nul & rmdir /s /q "${DBB_DIR}"$\r$\n'
  FileClose $0
  WriteRegStr HKCU "${DBB_KEY}" "DisplayName" "DB Browser for SQLite"
  WriteRegStr HKCU "${DBB_KEY}" "DisplayVersion" "${DBB_VERSION}"
  WriteRegStr HKCU "${DBB_KEY}" "Publisher" "DB Browser for SQLite Team"
  WriteRegStr HKCU "${DBB_KEY}" "DisplayIcon" "${DBB_EXE}"
  WriteRegStr HKCU "${DBB_KEY}" "InstallLocation" "${DBB_DIR}"
  WriteRegStr HKCU "${DBB_KEY}" "UninstallString" '"$SYSDIR\cmd.exe" /c ""${DBB_DIR}\Uninstall DB Browser.cmd""'
  WriteRegStr HKCU "${DBB_KEY}" "URLInfoAbout" "https://sqlitebrowser.org"
  WriteRegDWORD HKCU "${DBB_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${DBB_KEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${DBB_KEY}" "EstimatedSize" 49800
!macroend

; Uninstall removes everything: the app, DB Browser, its shortcuts and list entry, and ALL shop data (database, photos, backups the app made,
; settings, error logs, caches). The one exception is an update (a newer version installing over this one, --updated): that keeps everything.
; An interactive uninstall shows one warning (default Yes, answer No to keep the data); a silent uninstall deletes without asking.
; A copy saved in the MARS cloud, and files the owner copied by hand, are not touched.
!macro customUnInstall
  ; DB Browser for SQLite lives in $INSTDIR\resources (removed with the app): remove its shortcuts too
  Delete "$DESKTOP\DB Browser for SQLite.lnk"
  Delete "$SMPROGRAMS\DB Browser for SQLite.lnk"
  DeleteRegKey HKCU "${DBB_KEY}"
  ${ifNot} ${isUpdated}
    StrCpy $1 "wipe"
    ${ifNot} ${Silent}
      MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON1 "Mars Cosmos will be removed together with ALL its data on this PC: sales, bills, products, stock, customers, staff, settings, photos, error logs and the backups saved on this PC.$\r$\n$\r$\nDeleted data cannot be recovered. A copy saved to the MARS cloud is not deleted.$\r$\n$\r$\nRemove everything?$\r$\n(Choose No to remove only the program and keep the data, for example to reinstall later.)" IDYES marsWipe
      StrCpy $1 "keep"
      marsWipe:
    ${endIf}
    ${if} $1 == "wipe"
      ; the app deletes the database wherever it is (config.json can point elsewhere) and its backup files (a USB or second-disk folder too), then exits
      System::Call 'Kernel32::SetEnvironmentVariable(t "MARS_UNINSTALL_WIPE", t "1")'
      ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --wipe-shop-data'
      System::Call 'Kernel32::SetEnvironmentVariable(t "MARS_UNINSTALL_WIPE", t "")'
      ; then the app data folder itself (photos, default backups, config, error logs, caches) and the error-log viewer's temporary profile
      RMDir /r "$APPDATA\mars-pos"
      RMDir /r "$APPDATA\${PRODUCT_FILENAME}"
      RMDir /r "$LOCALAPPDATA\mars-pos"
      RMDir /r "$LOCALAPPDATA\${PRODUCT_FILENAME}"
      RMDir /r "$TEMP\mars-logviewer"
    ${else}
      ; data kept: a reinstall asks for the activation key again (reactivate.flag)
      IfFileExists "$APPDATA\mars-pos\*.*" 0 marsNoData
        FileOpen $0 "$APPDATA\mars-pos\reactivate.flag" w
        FileClose $0
      marsNoData:
    ${endIf}
  ${endIf}
!macroend
