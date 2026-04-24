#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${HOME}/.local/share/orbasy/print-driver"
CONFIG_DIR="${XDG_CONFIG_HOME:-${HOME}/.config}/orbasy/print-driver"
UNIT="${HOME}/.config/systemd/user/orbasy-print-driver.service"

echo "→ Parando e desabilitando serviço"
systemctl --user disable --now orbasy-print-driver.service || true

echo "→ Removendo unit, binário e prebuilds"
rm -f "${UNIT}"
rm -rf "${APP_DIR}"

read -r -p "Remover configuração pareada em ${CONFIG_DIR}? [y/N] " yn
if [[ "${yn}" == "y" || "${yn}" == "Y" ]]; then
  rm -rf "${CONFIG_DIR}"
  echo "  ✓ Configuração removida"
fi

read -r -p "Remover regra udev (/etc/udev/rules.d/99-orbasy-print-driver.rules)? [y/N] " yn
if [[ "${yn}" == "y" || "${yn}" == "Y" ]]; then
  sudo rm -f /etc/udev/rules.d/99-orbasy-print-driver.rules
  sudo udevadm control --reload-rules
  echo "  ✓ udev rule removida"
fi

systemctl --user daemon-reload
echo "✓ Desinstalado."
