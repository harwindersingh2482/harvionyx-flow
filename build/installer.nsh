!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Welcome to Harvionyx Flow"
  !define MUI_WELCOMEPAGE_TEXT "Turn your voice into text with Harvionyx Flow.$\r$\n$\r$\nHold Caps Lock, speak naturally, then release to place your words in the active app. Local Whisper transcription runs on this PC. Optional AI writing providers can be configured later in Settings.$\r$\n$\r$\nThis installer creates your shortcuts and keeps your settings and models when you update or uninstall."
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW HarvionyxWelcomeFadeIn
  !insertmacro MUI_PAGE_WELCOME
!macroend

!ifndef BUILD_UNINSTALLER
  Function HarvionyxWelcomeFadeIn
    System::Call 'user32::AnimateWindow(p $HWNDPARENT, i 220, i 0x00080000)'
  FunctionEnd
!endif
