#!/usr/bin/env bash
# One-time setup on an Oracle Cloud Ubuntu VM (x86 or Ampere ARM). Safe to run again to update.
#   git clone https://github.com/venkynani1/Utsav-Entry.git && cd Utsav-Entry/deploy/oracle && sudo ./setup.sh [your.domain]
# With no domain, a free <ip>.sslip.io name is used so HTTPS (needed for the camera) still works.
set -euo pipefail
cd "$(dirname "$0")"

. /etc/os-release
if ! command -v docker >/dev/null; then
  echo "Installing Docker..."
  if [ "$ID" = "ol" ] || [ "$ID" = "rhel" ] || [ "$ID" = "centos" ]; then
    # Oracle Linux: Docker CE from the CentOS/RHEL repository
    dnf -y install dnf-plugins-core git openssl >/dev/null
    dnf config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo
    dnf -y remove podman buildah runc >/dev/null 2>&1 || true
    dnf -y install docker-ce docker-ce-cli containerd.io docker-compose-plugin
  else
    curl -fsSL https://get.docker.com | sh
  fi
  systemctl enable --now docker
fi

# Small VMs (1 GB RAM) need swap to build the app.
if [ "$(free -m | awk '/Mem:/{print $2}')" -lt 3000 ] && ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Oracle images block everything except SSH in the host firewall: open 80 and 443.
if command -v firewall-cmd >/dev/null && systemctl is-active --quiet firewalld; then
  firewall-cmd --permanent --add-service=http --add-service=https >/dev/null && firewall-cmd --reload >/dev/null
fi
for p in 80 443; do
  iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 6 -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT -p tcp --dport $p -j ACCEPT || true
done
if command -v netfilter-persistent >/dev/null; then netfilter-persistent save >/dev/null 2>&1 || true; fi

if [ ! -f .env ]; then
  IP=$(curl -fsS https://api.ipify.org || curl -fsS https://ifconfig.me)
  DOMAIN="${1:-$(echo "$IP" | tr . -).sslip.io}"
  ADMIN_PW="Utsav-$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | head -c 16)"
  umask 077
  cat > .env <<ENV
DOMAIN=$DOMAIN
DB_PASSWORD=$(openssl rand -hex 24)
UE_SECRET=$(openssl rand -base64 32)
UE_ADMIN_PASSWORD=$ADMIN_PW
UE_TIMEZONE=Asia/Kolkata
UE_RL_IP_MAX=6000
ENV
  echo "Created .env (keep it private)."
elif [ -n "${1:-}" ]; then
  sed -i "s/^DOMAIN=.*/DOMAIN=$1/" .env
fi
# Older installs: raise the per-network limit (everyone at the venue shares one Wi-Fi address).
sed -i 's/^UE_RL_IP_MAX=3000$/UE_RL_IP_MAX=6000/' .env
mkdir -p backups

docker compose up -d --build

. ./.env
echo
echo "Utsav Entry is starting at https://$DOMAIN"
echo "  Organizer console: https://$DOMAIN/admin   password: $UE_ADMIN_PASSWORD"
echo "  Employee check-in: https://$DOMAIN/checkin"
echo "  Volunteer gate:    https://$DOMAIN/gate"
echo "First start takes a minute while the HTTPS certificate is issued."
echo "Remember: in the Oracle console, the VM's subnet security list must allow TCP 80 and 443 from 0.0.0.0/0."
