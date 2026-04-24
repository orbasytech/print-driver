; NSIS installer script for Orbasy Print Driver (Windows x64)
; Build with: makensis orbasy-print-driver.nsi (no arguments needed, assumes
; orbasy-print-driver.exe and prebuilds\ sit alongside this script).

!include "MUI2.nsh"
!include "FileFunc.nsh"

!define APP_NAME        "Orbasy Print Driver"
!define APP_VERSION     "0.1.0"
!define APP_PUBLISHER   "Orbasy"
!define APP_EXE         "orbasy-print-driver.exe"
!define APP_REG_KEY     "Software\Orbasy\PrintDriver"
!define UNINSTALL_KEY   "Software\Microsoft\Windows\CurrentVersion\Uninstall\OrbasyPrintDriver"
!define TASK_NAME       "OrbasyPrintDriver"

Name "${APP_NAME}"
OutFile "OrbasyPrintDriverSetup-${APP_VERSION}.exe"
InstallDir "$PROGRAMFILES64\Orbasy\PrintDriver"
InstallDirRegKey HKLM "${APP_REG_KEY}" "InstallDir"
RequestExecutionLevel admin
Unicode true

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Instalar ${APP_NAME}"
!define MUI_WELCOMEPAGE_TEXT "Este assistente irá instalar o ${APP_NAME} v${APP_VERSION} no seu computador.$\r$\n$\r$\nO driver é necessário para imprimir cupons pelo Orbasy Notas em impressoras térmicas USB."

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "PortugueseBR"
!insertmacro MUI_LANGUAGE "English"

Section "Driver (obrigatório)" SEC_MAIN
  SectionIn RO
  SetOutPath "$INSTDIR"
  File "${APP_EXE}"
  File /r "prebuilds"

  WriteRegStr HKLM "${APP_REG_KEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "${APP_REG_KEY}" "Version" "${APP_VERSION}"

  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "UninstallString" "$INSTDIR\uninstall.exe"
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoRepair" 1

  WriteUninstaller "$INSTDIR\uninstall.exe"
SectionEnd

Section "Iniciar automaticamente no login" SEC_AUTOSTART
  ; Remove qualquer task anterior e registra uma nova rodando como o usuário
  ; autenticado, ao logar.
  nsExec::ExecToLog 'schtasks /Delete /F /TN "${TASK_NAME}"'
  nsExec::ExecToLog 'schtasks /Create /F /SC ONLOGON /RL HIGHEST /TN "${TASK_NAME}" /TR "\"$INSTDIR\${APP_EXE}\""'
SectionEnd

Section "Iniciar driver agora" SEC_START_NOW
  Exec '"$INSTDIR\${APP_EXE}"'
SectionEnd

Section "Uninstall"
  nsExec::ExecToLog 'schtasks /Delete /F /TN "${TASK_NAME}"'
  nsExec::ExecToLog 'taskkill /F /IM ${APP_EXE}'

  Delete "$INSTDIR\${APP_EXE}"
  RMDir /r "$INSTDIR\prebuilds"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKLM "${APP_REG_KEY}"
  DeleteRegKey HKLM "${UNINSTALL_KEY}"
SectionEnd
