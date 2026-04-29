#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${HOME}/.local/share/orbasy/print-driver"
CONFIG_DIR="${XDG_CONFIG_HOME:-${HOME}/.config}/orbasy/print-driver"
UNIT="${HOME}/.config/systemd/user/orbasy-print-driver.service"
LEGACY_UDEV="/etc/udev/rules.d/99-orbasy-print-driver.rules"

echo "→ Parando e desabilitando serviço"
systemctl --user disable --now orbasy-print-driver.service || true

echo "→ Removendo unit e binário"
rm -f "${UNIT}"
rm -rf "${APP_DIR}"

read -r -p "Remover configuração pareada em ${CONFIG_DIR}? [y/N] " yn
if [[ "${yn}" == "y" || "${yn}" == "Y" ]]; then
  rm -rf "${CONFIG_DIR}"
  echo "  ✓ Configuração removida"
fi

if [ -f "${LEGACY_UDEV}" ]; then
  read -r -p "Remover regra udev legada (${LEGACY_UDEV})? [y/N] " yn
  if [[ "${yn}" == "y" || "${yn}" == "Y" ]]; then
    sudo rm -f "${LEGACY_UDEV}"
    sudo udevadm control --reload-rules
    echo "  ✓ udev rule legada removida"
  fi
fi

systemctl --user daemon-reload
echo "✓ Desinstalado."
