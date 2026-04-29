; NSIS installer script for Orbasy Print Driver (Windows x64)
; Build with: makensis orbasy-print-driver.nsi (no arguments needed, assumes
; orbasy-print-driver.exe, orbasy-print-helper.exe e nssm.exe sit alongside
; this script).

!include "MUI2.nsh"
!include "FileFunc.nsh"

!define APP_NAME        "Orbasy Print Driver"
; APP_VERSION pode ser sobrescrito via linha de comando:
;   makensis -DAPP_VERSION=<versao> orbasy-print-driver.nsi
; deploy.sh passa a versão lida de apps/print-driver/package.json.
!ifndef APP_VERSION
  !define APP_VERSION   "0.1.0"
!endif
!define APP_PUBLISHER   "Orbasy"
!define APP_EXE         "orbasy-print-driver.exe"
!define HELPER_EXE      "orbasy-print-helper.exe"
!define APP_REG_KEY     "Software\Orbasy\PrintDriver"
!define UNINSTALL_KEY   "Software\Microsoft\Windows\CurrentVersion\Uninstall\OrbasyPrintDriver"
!define LEGACY_RUN_KEY  "Software\Microsoft\Windows\CurrentVersion\Run"
!define LEGACY_RUN_VAL  "OrbasyPrintDriver"
!define LEGACY_TASK     "OrbasyPrintDriver"
!define SERVICE_NAME    "OrbasyPrintDriver"
; $APPDATA com ShellVarContext=all resolve para C:\ProgramData no Windows.
; Definimos aqui como macro textual; as Sections fazem SetShellVarContext all
; logo no início para garantir que o caminho seja o compartilhado.
!define SHARED_DATA_DIR "$APPDATA\Orbasy\print-driver"

Name "${APP_NAME}"
OutFile "OrbasyPrintDriverSetup-${APP_VERSION}.exe"
InstallDir "$PROGRAMFILES64\Orbasy\PrintDriver"
InstallDirRegKey HKLM "${APP_REG_KEY}" "InstallDir"
RequestExecutionLevel admin
Unicode true

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Instalar ${APP_NAME}"
!define MUI_WELCOMEPAGE_TEXT "Este assistente irá instalar o ${APP_NAME} v${APP_VERSION} no seu computador.$\r$\n$\r$\nO driver roda como Windows Service em segundo plano e inicia automaticamente com o sistema. Nenhuma janela de terminal é exibida durante o uso."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION "LaunchPairingPage"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir página de pareamento (http://127.0.0.1:17004/)"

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
  SetShellVarContext all
  SetOutPath "$INSTDIR"

  ; Se uma versão anterior já registrou o driver como serviço, pára e remove
  ; antes de sobrescrever os arquivos (senão `File` falha com o EXE em uso).
  DetailPrint "Parando serviço existente, se houver..."
  nsExec::Exec 'sc stop "${SERVICE_NAME}"'
  nsExec::Exec '"$INSTDIR\nssm.exe" stop "${SERVICE_NAME}"'
  nsExec::Exec '"$INSTDIR\nssm.exe" remove "${SERVICE_NAME}" confirm'

  ; Também mata qualquer processo solto (instaladores antigos usavam
  ; HKLM\Run direto no exe, que pode ter sido iniciado na sessão atual).
  nsExec::Exec 'taskkill /F /IM ${APP_EXE}'
  nsExec::Exec 'taskkill /F /IM ${HELPER_EXE}'

  File "${APP_EXE}"
  File "${HELPER_EXE}"
  File "nssm.exe"

  WriteRegStr HKLM "${APP_REG_KEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "${APP_REG_KEY}" "Version" "${APP_VERSION}"

  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "UninstallString" "$INSTDIR\uninstall.exe"
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoRepair" 1

  ; Migrações de versões anteriores — remove qualquer mecanismo antigo de
  ; autostart. A partir desta versão o driver roda 100% como serviço.
  DeleteRegValue HKLM "${LEGACY_RUN_KEY}" "${LEGACY_RUN_VAL}"
  DeleteRegValue HKCU "${LEGACY_RUN_KEY}" "${LEGACY_RUN_VAL}"
  nsExec::Exec 'schtasks /Delete /F /TN "${LEGACY_TASK}"'

  ; Cria diretório de dados compartilhado (config + logs), acessível tanto
  ; pelo serviço (LocalSystem) quanto pelo usuário logado. Sem isso, o
  ; `--reset-pairing` rodado pelo user escreveria no APPDATA dele e não no
  ; do LocalSystem — duas configs paralelas.
  CreateDirectory "${SHARED_DATA_DIR}"
  CreateDirectory "${SHARED_DATA_DIR}\logs"
  nsExec::ExecToLog 'icacls "${SHARED_DATA_DIR}" /grant "*S-1-5-32-545:(OI)(CI)M" /T'

  ; Registra o driver como Windows Service via nssm.
  DetailPrint "Instalando serviço ${SERVICE_NAME}..."
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" install "${SERVICE_NAME}" "$INSTDIR\${APP_EXE}"'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" AppDirectory "$INSTDIR"'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" DisplayName "${APP_NAME}"'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" Description "Ponte HTTP local do Orbasy Notas para impressoras ESC/POS via Windows Print Spooler. Roda em segundo plano."'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" Start SERVICE_AUTO_START'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" AppStdout "${SHARED_DATA_DIR}\logs\driver.log"'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" AppStderr "${SHARED_DATA_DIR}\logs\driver.log"'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" AppRotateFiles 1'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" AppRotateOnline 1'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" AppRotateSeconds 86400'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" AppRotateBytes 5242880'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" AppRestartDelay 3000'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" set "${SERVICE_NAME}" AppEnvironmentExtra "ORBASY_SERVICE_MODE=1"'

  DetailPrint "Iniciando serviço ${SERVICE_NAME}..."
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" start "${SERVICE_NAME}"'

  WriteUninstaller "$INSTDIR\uninstall.exe"
SectionEnd

Function LaunchPairingPage
  ExecShell "open" "http://127.0.0.1:17004/"
FunctionEnd

Section "Uninstall"
  SetShellVarContext all
  DetailPrint "Parando e removendo o serviço ${SERVICE_NAME}..."
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" stop "${SERVICE_NAME}"'
  nsExec::ExecToLog '"$INSTDIR\nssm.exe" remove "${SERVICE_NAME}" confirm'

  ; Em ambientes onde nssm foi removido antes da hora, garante o service
  ; deletado via sc.exe.
  nsExec::Exec 'sc stop "${SERVICE_NAME}"'
  nsExec::Exec 'sc delete "${SERVICE_NAME}"'

  ; Limpa vestígios dos mecanismos antigos de autostart.
  DeleteRegValue HKLM "${LEGACY_RUN_KEY}" "${LEGACY_RUN_VAL}"
  DeleteRegValue HKCU "${LEGACY_RUN_KEY}" "${LEGACY_RUN_VAL}"
  nsExec::Exec 'schtasks /Delete /F /TN "${LEGACY_TASK}"'
  nsExec::Exec 'taskkill /F /IM ${APP_EXE}'
  nsExec::Exec 'taskkill /F /IM ${HELPER_EXE}'

  Delete "$INSTDIR\${APP_EXE}"
  Delete "$INSTDIR\${HELPER_EXE}"
  Delete "$INSTDIR\nssm.exe"
  RMDir /r "$INSTDIR\prebuilds"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"

  ; Mantém ${SHARED_DATA_DIR} intocado — contém logs e o pareamento; um
  ; reinstall deve reaproveitar. Usuário que quer limpar de verdade apaga
  ; manualmente.

  DeleteRegKey HKLM "${APP_REG_KEY}"
  DeleteRegKey HKLM "${UNINSTALL_KEY}"
SectionEnd
