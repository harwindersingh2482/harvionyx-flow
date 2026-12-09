!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Welcome to Syllorbit"
  !define MUI_WELCOMEPAGE_TEXT "Syllorbit by Harvionyx. Your voice, in motion.$\r$\n$\r$\nHold Caps Lock, speak naturally, then release to place your words in the active app. Speech recognition runs on this PC and no account is needed.$\r$\n$\r$\nIf Harvionyx Flow is installed, this setup updates it and keeps your settings, history and speech models."
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW HarvionyxWelcomeFadeIn
  !insertmacro MUI_PAGE_WELCOME
!macroend

!ifndef BUILD_UNINSTALLER
  Function HarvionyxWelcomeFadeIn
    System::Call 'user32::AnimateWindow(p $HWNDPARENT, i 220, i 0x00080000)'
  FunctionEnd
!endif
