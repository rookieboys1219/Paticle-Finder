; Paticle Finder installer include: registers the app as a browser (Settings > Default apps).

!macro customInstall
  !define /ifndef PF_KEY "Software\Clients\StartMenuInternet\PaticleFinder"
  WriteRegStr HKCU "${PF_KEY}" "" "Paticle Finder"
  WriteRegStr HKCU "${PF_KEY}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "${PF_KEY}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  WriteRegStr HKCU "${PF_KEY}\Capabilities" "ApplicationName" "Paticle Finder"
  WriteRegStr HKCU "${PF_KEY}\Capabilities" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "${PF_KEY}\Capabilities" "ApplicationDescription" "Paticle browser"
  WriteRegStr HKCU "${PF_KEY}\Capabilities\StartMenu" "StartMenuInternet" "PaticleFinder"
  WriteRegStr HKCU "${PF_KEY}\Capabilities\URLAssociations" "http" "PaticleFinderURL"
  WriteRegStr HKCU "${PF_KEY}\Capabilities\URLAssociations" "https" "PaticleFinderURL"
  WriteRegStr HKCU "${PF_KEY}\Capabilities\FileAssociations" ".htm" "PaticleFinderHTML"
  WriteRegStr HKCU "${PF_KEY}\Capabilities\FileAssociations" ".html" "PaticleFinderHTML"
  WriteRegStr HKCU "Software\RegisteredApplications" "Paticle Finder" "${PF_KEY}\Capabilities"

  WriteRegStr HKCU "Software\Classes\PaticleFinderURL" "" "Paticle Finder URL"
  WriteRegStr HKCU "Software\Classes\PaticleFinderURL" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\PaticleFinderURL\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\PaticleFinderURL\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'

  WriteRegStr HKCU "Software\Classes\PaticleFinderHTML" "" "Paticle Finder HTML Document"
  WriteRegStr HKCU "Software\Classes\PaticleFinderHTML\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\PaticleFinderHTML\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'

  ; notify Explorer that associations changed
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\PaticleFinder"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Paticle Finder"
  DeleteRegKey HKCU "Software\Classes\PaticleFinderURL"
  DeleteRegKey HKCU "Software\Classes\PaticleFinderHTML"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
