# P2P Screenshare

Self-hosted video call, voice call, screen sharing and text chat for your local network. Two people connect directly with WebRTC. Nothing goes through a cloud service, and the server only helps them find each other.

![P2P Screenshare on desktop and mobile](mobile-preview.png)

## Features

- Voice call, camera, and screen sharing, each switchable at any time during the call
- Front and back camera switching on phones
- Text chat
- Mobile-first, responsive UI with RTL (Persian) layout
- Tiny footprint: about 41 KB on first load, no CDN, no external fonts or icon packs
- One HTTPS port for the app and the PeerJS signaling server
- Self-signed certificate generated automatically on the first run

## Requirements

- [Docker](https://docs.docker.com/get-docker/) with Docker Compose v2
- Devices on the same network that can reach the server and each other directly

## Quick start

```bash
git clone https://github.com/<your-username>/p2p-screenshare.git
cd p2p-screenshare

cp .env.example .env      # on Windows PowerShell: copy .env.example .env
```

Edit `.env` and set `LAN_IP` to the IP address of the machine that runs Docker:

```env
PORT=3000
LAN_IP=192.168.1.10
```

Then build and start:

```bash
docker compose up -d --build
```

Open `https://<LAN_IP>:<PORT>` (for example `https://192.168.1.10:3000`) on every device.

The first time, the browser warns about the certificate because it is self-signed. Choose **Advanced**, then **Proceed**. Camera and microphone only work over HTTPS, so do not use a plain `http://` address.

## Making a call

The interface is in Persian, so button names below are given in English with the Persian label in parentheses.

1. Open the site on both devices. Each one shows a 6-digit code.
2. On one device, type the other device's code and press **Voice call** (تماس صوتی), or press **Invite link** (لینک دعوت) to send a link that fills the code in.
3. The other side answers. The call starts as voice only.
4. Use the bottom bar to turn the camera on, share your screen, open the chat, or mute the microphone.

## Configuration

Docker Compose reads these values from `.env`:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | HTTPS port, used on the host and inside the container |
| `LAN_IP` | empty | Server IP added to the certificate so it matches the address you open |
| `NPM_REGISTRY` | `https://registry.npmjs.org/` | npm mirror to use while building, if the default one is unreachable |

## Managing the container

```bash
docker compose logs -f          # follow logs
docker compose restart          # restart
docker compose down             # stop and remove the container
docker compose up -d --build    # rebuild after pulling new code
```

The certificate is stored in the `certs` Docker volume, so it survives rebuilds. To create a new one, for example after the server's IP address changes, update `LAN_IP` in `.env` and run:

```bash
docker compose down -v
docker compose up -d --build
```

## Firewall

If other devices cannot open the site, allow the port through the server's firewall.

Windows (PowerShell as Administrator):

```powershell
New-NetFirewallRule -DisplayName "p2p-screenshare" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow
```

Linux (ufw):

```bash
sudo ufw allow 3000/tcp
```

Use your own port if you changed `PORT`.

## Troubleshooting

| Problem | What to try |
|---|---|
| Build fails while fetching npm packages | Your network may block `registry.npmjs.org`. Set `NPM_REGISTRY` in `.env` to a reachable mirror, or configure a proxy in Docker Desktop. |
| `port is already allocated` | Another program uses the port. Change `PORT` in `.env` and rebuild. |
| Site does not open from another device | Check `LAN_IP`, the firewall rule, and that both devices are on the same network. |
| Browser says the certificate does not match | `LAN_IP` was wrong or changed. Fix it and recreate the certificate (see above). |
| No camera or microphone prompt | Open the site over `https://`, allow Camera and Microphone in the site settings, and close other apps that use the camera. |
| Call connects but there is no video | The two devices cannot reach each other directly, for example across separate VLANs or a VPN. This app has no TURN relay. |
| Audio does not play | Tap the **Tap to play audio** button (برای پخش صدا لمس کنید). Some browsers block autoplay until you touch the page. |

## Limitations

- Calls are one-to-one.
- Phone browsers cannot share their screen. They can still view the other side's screen and use the camera.
- The 6-digit code is an address, not a password. Run this on a trusted local network and do not expose it to the internet.
- Some mobile browsers, especially Safari on iOS, can be strict about self-signed certificates. If the page will not load there, use a certificate from a local CA such as [mkcert](https://github.com/FiloSottile/mkcert).

## Tech stack

Node.js, Express, [PeerJS](https://peerjs.com/) (WebRTC), Tailwind CSS v4, inline SVG icons, Docker.