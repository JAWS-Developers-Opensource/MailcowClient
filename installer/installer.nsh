; electron-builder has no welcome page by default; this one opens the installer with the logo.
!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !insertmacro MUI_PAGE_WELCOME
!macroend
