# Nuvio History

Self-hosted web app to view, edit and export your Nuvio watch history and progress.

> Unofficial project, not affiliated with Nuvio.

## Features
- Sign in with your Nuvio account
- Watched, progress, titles, library and stats views
- Add or remove library titles, with search
- View one profile or all profiles combined
- Mark episodes or whole seasons watched or unwatched
- Installable to your home screen
- Add, edit, bulk-change and delete entries; CSV export
- Optional artwork via your own TMDB API key
- Optional admin password in front of the app
- Tokens and settings encrypted in SQLite

## Requirements
- Docker with Docker Compose
- A Nuvio account

## Install
No cloning or building needed (amd64 and arm64).
```sh
mkdir nuvio-history && cd nuvio-history
curl -O https://raw.githubusercontent.com/DeclanSC/nuvio-history/main/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/DeclanSC/nuvio-history/main/.env.example
nano .env
docker compose up -d
```
Open `http://<host-ip>:8080` (or your `HOST_PORT`).

1. Enter the admin password (if enabled).
2. Sign in with your Nuvio account. Tick **Use a self-hosted server** to use your own URL.
3. Add a TMDB API key in the menu (needed for artwork, episodes and search).

### Add to home screen
In Chrome on Android: menu → **Add to Home screen** / **Install app**. Opening as a standalone app needs HTTPS.

### Build from source
```sh
git clone https://github.com/DeclanSC/nuvio-history.git && cd nuvio-history
docker build -t ghcr.io/declansc/nuvio-history:latest .
cp .env.example .env   # edit, then
docker compose up -d
```

## Configuration
| Variable | Default | Description |
|---|---|---|
| `ADMIN_ENABLED` | `true` | `false` removes the admin password screen |
| `ADMIN_PASSWORD` | none | Required when admin is enabled, 10+ characters |
| `NUVIO_SERVER` | none | Locks sign-in to one server. With admin disabled, defaults to the official server |
| `COOKIE_SECURE` | `false` | Set `true` when served over HTTPS |
| `HOST_PORT` | `8080` | Port on the host. Change if already in use |

Apply changes with `docker compose up -d`.

If another app (such as a self-hosted Nuvio stack) already uses port 8080, set `HOST_PORT=8090` and open `http://<host-ip>:8090`. In the examples below, replace the first `8080` with your port.

## HTTPS
Use a reverse proxy for any access outside your LAN. Caddy example:
```
history.example.com {
    reverse_proxy localhost:8080
}
```
Then set `COOKIE_SECURE=true`. You can also change the port mapping to `"127.0.0.1:${HOST_PORT:-8080}:8080"` if Caddy runs on the host.

## Update
```sh
docker compose pull
docker compose up -d
```

## Data and backup
The `data` volume holds `app.db` and `secret.key`. Back up both together.
```sh
docker compose cp nuvio-history:/data ./backup
```
The backup can access signed-in accounts, so keep it private.

Reset everything (deletes all stored data): `docker compose down -v`

## Security notes
- Your Nuvio password is forwarded to your Nuvio server and never stored.
- Login attempts are limited to 10 per 15 minutes per connecting IP. Behind a reverse proxy, all users share this limit.
- Anyone with access to the host's data volume can decrypt stored sessions.

## Troubleshooting
Check logs: `docker compose logs -f`

| Problem | Fix |
|---|---|
| Container keeps restarting | Check `ADMIN_PASSWORD` length |
| No **Use a self-hosted server** box | Sign-in is locked: set `ADMIN_ENABLED=true` and leave `NUVIO_SERVER` blank |
| A different site loads | The port is taken: change `HOST_PORT` |
| Sign-in loops back to the login screen over HTTP | Set `COOKIE_SECURE=false` |
| Can't reach a Nuvio server on the same host | Use the host's LAN IP, not `localhost` |
