; Mars Cosmos installer: always install for the current Windows user, so the
; "Who should this application be installed for?" page is never shown.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Uninstall: ask whether to delete all shop data as well (default No).
; Never asked, and never deleted, when a newer version is installing over this one (--updated) or the uninstall is silent.
!macro customUnInstall
  ${ifNot} ${isUpdated}
  ${andIfNot} ${Silent}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete all shop data?$\r$\n$\r$\nThis deletes sales, bills, products, stock, customers, staff, settings, the activation and the backups on this PC.$\r$\n$\r$\nChoose No to keep the data (for example to reinstall later)." IDNO marsKeepData
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "Are you sure? Deleted shop data cannot be recovered.$\r$\n$\r$\nA copy saved to the MARS cloud is not deleted." IDNO marsKeepData
      ; the app deletes the database wherever it is (config.json can point elsewhere) and its backup files, then exits
      System::Call 'Kernel32::SetEnvironmentVariable(t "MARS_UNINSTALL_WIPE", t "1")'
      ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --wipe-shop-data'
      System::Call 'Kernel32::SetEnvironmentVariable(t "MARS_UNINSTALL_WIPE", t "")'
      ; then the app data folder itself (photos, default backups, config, caches)
      RMDir /r "$APPDATA\mars-pos"
      RMDir /r "$APPDATA\${PRODUCT_FILENAME}"
    marsKeepData:
  ${endIf}
!macroend
