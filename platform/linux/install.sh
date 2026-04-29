#!/usr/bin/env bash
set -euo pipefail

# Orbasy Print Driver — installer para Linux (x86_64).
# Copia o binário para ~/.local/share/orbasy/print-driver e habilita o serviço
# systemd user unit. Requer CUPS instalado para falar com a impressora.

if ! command -v lpstat >/dev/null 2>&1; then
  cat >&2 <<'EOF'
✗ CUPS é obrigatório para o Orbasy Print Driver (a partir da v2).

Instale o pacote do sistema:
  Debian/Ubuntu:   sudo apt install cups
  Fedora/RHEL:     sudo dnf install cups
  Arch:            sudo pacman -S cups

Depois rode novamente este install.sh.
EOF
  exit 1
fi

APP_DIR="${HOME}/.local/share/orbasy/print-driver"
SYSTEMD_DIR="${HOME}/.config/systemd/user"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "→ Instalando Orbasy Print Driver em ${APP_DIR}"
mkdir -p "${APP_DIR}"
rm -rf "${APP_DIR}/prebuilds"
cp "${SCRIPT_DIR}/orbasy-print-driver" "${APP_DIR}/"
chmod +x "${APP_DIR}/orbasy-print-driver"

echo "→ Registrando systemd user unit"
mkdir -p "${SYSTEMD_DIR}"
cp "${SCRIPT_DIR}/orbasy-print-driver.service" "${SYSTEMD_DIR}/"

systemctl --user daemon-reload
systemctl --user enable --now orbasy-print-driver.service

echo ""
echo "✓ Driver instalado e rodando."
echo "  Status:   systemctl --user status orbasy-print-driver"
echo "  Logs:     journalctl --user -u orbasy-print-driver -f"
echo ""
echo "  Para obter o código de pareamento, rode:"
echo "    ${APP_DIR}/orbasy-print-driver --reset-pairing"
echo "    systemctl --user restart orbasy-print-driver"
echo "    journalctl --user -u orbasy-print-driver -n 30"
echo ""
echo "  Cadastre a impressora no CUPS pela interface gráfica do seu sistema"
echo "  (Configurações → Impressoras) ou via CLI (lpadmin) antes de selecioná-la"
echo "  no Orbasy Notas."
