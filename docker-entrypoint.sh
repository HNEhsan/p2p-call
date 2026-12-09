#!/bin/sh
# Create a self-signed certificate once; it persists in the "certs" volume.
set -eu
dir="${CERT_DIR:-/app/certs}"

# Outside Docker, take LAN_IP from .env unless it is already set.
if [ -z "${LAN_IP:-}" ] && [ -f .env ]; then
    LAN_IP="$(sed -n 's/^LAN_IP=//p' .env | tr -d '\r')"
fi

if [ ! -f "$dir/cert.pem" ] || [ ! -f "$dir/key.pem" ]; then
    san="DNS:localhost,IP:127.0.0.1"
    [ -n "${LAN_IP:-}" ] && san="$san,IP:$LAN_IP"
    openssl req -x509 -nodes -newkey rsa:2048 -days 825 \
        -keyout "$dir/key.pem" -out "$dir/cert.pem" \
        -subj "/CN=p2p-screenshare" -addext "subjectAltName=$san"
fi

exec "$@"
