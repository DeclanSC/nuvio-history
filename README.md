# Nuvio History

Self-hosted web app to view, edit and export your Nuvio watch history and progress.

> Unofficial project, not affiliated with Nuvio.

## Features
- Sign in with your Nuvio account
- Activity, progress, titles and stats views
- Add, edit, bulk-change and delete entries; CSV export
- Optional artwork via your own TMDB API key
- Optional admin password in front of the app
- Tokens and settings encrypted in SQLite

## Requirements
- Docker with Docker Compose
- A Nuvio account

## Install
```sh
git clone https://github.com/DeclanSC/nuvio-history.git
cd nuvio-history
cp .env.example .env
# edit .env
docker compose up -d --build
```
Open `http://<host-ip>:8080`.

1. Enter the admin password (if enabled).
2. Enter your Nuvio email and password. The official server is used by default; tick **Use a self-hosted server** to enter your own URL.
3. If asked, enter the server's publishable key.
4. Optional: add a TMDB API key in the menu.

## Configuration
| Variable | Default | Description |
|---|---|---|
| `ADMIN_ENABLED` | `true` | `false` removes the admin password screen |
| `ADMIN_PASSWORD` | none | Required when admin is enabled, 10+ characters |
| `NUVIO_SERVER` | none | Locks sign-in to one server. With admin disabled, defaults to the official server |
| `COOKIE_SECURE` | `false` | Set `true` when served over HTTPS |

Apply changes with `docker compose up -d`.

To change the port, edit `docker-compose.yml`, e.g. `"3000:8080"`.

## HTTPS
Use a reverse proxy for any access outside your LAN. Caddy example:
```
history.example.com {
    reverse_proxy localhost:8080
}
```
Then set `COOKIE_SECURE=true`. You can also change the port mapping to `"127.0.0.1:8080:8080"` if Caddy runs on the host.

## Update
```sh
git pull
docker compose up -d --build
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
| Sign-in loops back to the login screen over HTTP | Set `COOKIE_SECURE=false` |
| Can't reach a Nuvio server on the same host | Use the host's LAN IP, not `localhost` |
