#!/usr/bin/env bash
set -euo pipefail

# Orbasy Print Driver — installer para Linux (x86_64).
# Copia o binário e os prebuilds para ~/.local/share/orbasy/print-driver
# e habilita o serviço systemd user unit para iniciar com o login.

APP_DIR="${HOME}/.local/share/orbasy/print-driver"
SYSTEMD_DIR="${HOME}/.config/systemd/user"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "→ Instalando Orbasy Print Driver em ${APP_DIR}"
mkdir -p "${APP_DIR}"
cp "${SCRIPT_DIR}/orbasy-print-driver" "${APP_DIR}/"
chmod +x "${APP_DIR}/orbasy-print-driver"
cp -r "${SCRIPT_DIR}/prebuilds" "${APP_DIR}/"

echo "→ Instalando regra udev para acesso USB (requer sudo)"
UDEV_FILE="/etc/udev/rules.d/99-orbasy-print-driver.rules"
if [ ! -f "${UDEV_FILE}" ]; then
  sudo tee "${UDEV_FILE}" > /dev/null <<'EOF'
# Libera acesso a impressoras classe 7 (Printer) e a dispositivos USB
# vendor-specific tipicamente usados por impressoras térmicas.
SUBSYSTEM=="usb", ATTR{bDeviceClass}=="07", MODE="0666"
SUBSYSTEM=="usb", ATTR{bDeviceClass}=="ff", MODE="0666"
EOF
  sudo udevadm control --reload-rules
  sudo udevadm trigger
  echo "  ✓ udev rules aplicadas"
else
  echo "  ✓ udev rules já existem"
fi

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
