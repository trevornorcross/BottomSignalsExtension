# BottomSignalsExtension

A Chrome (MV3) extension for Bottom Signals members that labels wallet lists on
[TaoStats](https://taostats.io) with your group's `/owner` tags — the same ones
you curate in StackBot (Loki). Holder lists, subnet transactions, anywhere an
address shows up, you see **who it is** as a small blue pill right after the
address, instead of an anonymous `5Grw…utQY`.

It reads those labels privately from **your own StackBot**: each member gets a
personal token from Loki over Telegram, and the extension fetches the owner map
from your StackBot's read-only API behind that token. Your labels are never
published anywhere public.

```
TaoStats row:   6   5HYMi3…Pr8q6Q  ● 5gurl     Missy   3.4%   …
                                   └─ injected by this extension from /owner
```

---

## For members — install & connect (2 minutes)

1. **Get the extension.** Clone or download this repo to a folder on your
   machine. (It's loaded "unpacked" — no Chrome Web Store needed.)
2. **Load it in Chrome:**
   - Open `chrome://extensions`
   - Turn on **Developer mode** (top-right)
   - Click **Load unpacked** and pick this folder
3. **Get your key.** In Telegram, DM Loki:
   ```
   /extension
   ```
   Loki replies with an **API URL** and a **token**.
4. **Connect.** Click the extension's icon → **Options** (or right-click →
   Options). Paste the **API URL** and **token**, then **Save & connect**. Chrome
   will ask permission to reach that URL — allow it. You should see
   *"Connected ✓ N owners · M wallets loaded."*
5. **Use it.** Open any TaoStats page with a wallet list. Labelled wallets get a
   blue owner pill. The extension refreshes the owner map automatically every 15
   minutes; the toolbar popup has a **Refresh** button for right-now.

**Lost your token?** `/extension` again shows the same one.
**Think it leaked?** `/extension rotate` gives a fresh one (the old stops working).
**Done with it?** `/extension revoke` kills your key immediately.

---

## For the operator — expose StackBot's owners API

The extension needs to reach StackBot's read-only owners endpoint. StackBot binds
it to **localhost only**; you put a **Cloudflare Tunnel** in front so members can
reach it over a stable HTTPS URL, while nothing is ever opened on your LAN or
exposed directly. The endpoint requires a per-user bearer token, so the tunnel
URL is useless to anyone without a key issued by `/extension`.

### 1. Turn the API on in StackBot

In your StackBot `.env` (on SmartBox):

```bash
OWNERS_API_ENABLED=1
OWNERS_API_HOST=127.0.0.1        # keep localhost — cloudflared reaches it locally
OWNERS_API_PORT=8787
OWNERS_API_PUBLIC_URL=https://owners.yourdomain.com   # set after step 3
# OWNERS_API_TOKEN=               # optional static master token for your own testing
```

Restart StackBot, then confirm it's up locally:

```bash
curl -s http://127.0.0.1:8787/health
# {"ok": true, "service": "stackbot-owners-api"}
```

### 2. Install cloudflared (on SmartBox / WSL Ubuntu)

```bash
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 \
  -o /usr/local/bin/cloudflared
sudo chmod +x /usr/local/bin/cloudflared
cloudflared --version
```

### 3. Create a named tunnel (stable URL on a domain you control)

You need a domain on Cloudflare (free plan is fine). Then:

```bash
cloudflared tunnel login                       # opens a browser; pick your domain
cloudflared tunnel create stackbot-owners      # creates a tunnel + credentials file
```

Create `~/.cloudflared/config.yml`:

```yaml
tunnel: stackbot-owners
credentials-file: /root/.cloudflared/<TUNNEL-UUID>.json   # path printed by 'create'

ingress:
  - hostname: owners.yourdomain.com
    service: http://127.0.0.1:8787
  - service: http_status:404
```

Point DNS at the tunnel and run it:

```bash
cloudflared tunnel route dns stackbot-owners owners.yourdomain.com
cloudflared tunnel run stackbot-owners
```

Set `OWNERS_API_PUBLIC_URL=https://owners.yourdomain.com` in StackBot's `.env`
(step 1) and restart StackBot so `/extension` hands out the right URL. Verify
from anywhere:

```bash
curl -s https://owners.yourdomain.com/health
```

> **Quick test without a domain:** `cloudflared tunnel --url http://127.0.0.1:8787`
> prints a random `https://<random>.trycloudflare.com` URL you can paste as the
> API URL for a throwaway test. It changes every run, so it's for testing only —
> use a named tunnel for the real thing.

### 4. Keep it running

Install cloudflared as a service so the tunnel comes back after a reboot:

```bash
sudo cloudflared service install
sudo systemctl enable --now cloudflared
```

(StackBot itself restarts the owners API automatically; see the StackBot repo's
`.env.example` for all `OWNERS_API_*` / `EXTENSION_TOKENS_PATH` settings and the
`/extension` admin commands — `/extension list`, `/extension revoke <user>`.)

---

## How it fits together

```
Telegram  ──/extension──▶  Loki issues you a token
                               │
Chrome extension ──Bearer token──▶  https://owners.yourdomain.com/owners.json
   (background worker)                        │  (Cloudflare Tunnel)
        │ caches owner map                    ▼
        ▼                            StackBot on SmartBox (127.0.0.1:8787)
   content script labels                 reads data/owners.json
   wallet rows on taostats.io            validates token per request
```

- **Private:** labels live only in your StackBot; the API is token-gated and
  bound to localhost behind the tunnel.
- **Revocable:** tokens are per-member and checked on every request, so
  `/extension revoke` takes effect immediately.
- **Transport-agnostic:** the extension only needs a base URL + token, so you can
  swap Cloudflare Tunnel for Tailscale or a LAN address without changing anything
  in the extension.

## Development notes

- Pure MV3, no build step — load the folder unpacked.
- `content.js` reads the **full** ss58 from each row's `/account/<addr>` link
  (robust against the truncated display text), with a prefix/suffix fallback for
  addresses shown as plain text. Pill styling lives in `content.css` (all colors
  are CSS variables at the top).
- `background.js` fetches + caches the owner map (`chrome.storage.local`) and
  refreshes on an alarm.
