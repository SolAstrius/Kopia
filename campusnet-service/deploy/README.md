# Deploying the KOPIA backend

The backend is a single Node.js process with a SQLite database. It must run behind HTTPS. Two deployment styles are supported.

## Container (recommended)

`campusnet-service/compose.yaml` builds the image, publishes the API to `127.0.0.1:8787` for a reverse proxy on the same host, and mounts the `campusplus-data` volume at `/var/lib/campusplus` for the database and diagnostics. Set `CAMPUSPLUS_HOST_PORT` when port `8787` is already in use and point your proxy to that port. A proxy on the same Docker network can use the container's `api:8787` address.

```sh
cd campusnet-service
cp .env.example .env   # fill in production values
docker compose up -d --build
curl --fail-with-body https://api.example.com/health
```

Put a TLS-terminating reverse proxy (for example Caddy, see `Caddyfile`) in front of it. Keep the named volume and the production `.env` across deployments. Replacing `CAMPUSNET_SESSION_SECRET` outright invalidates every issued session and makes existing encrypted records unreadable; rotate it as described in [the service README](../README.md#rotating-the-encryption-key) instead.

## systemd

`campusplus.service` runs the built service as an unprivileged `campusplus` user with this layout:

- application: `/opt/campusplus`;
- private configuration: `/etc/campusplus/campusplus.env` (root-only, mode `0600`);
- SQLite database: `/var/lib/campusplus/campusplus.sqlite`;
- internal listener `127.0.0.1:8787`, published through Caddy on port 443.

Copy only application files to the server — never local databases, `node_modules` or secrets:

```sh
COPYFILE_DISABLE=1 tar --no-xattrs -czf - -C campusnet-service \
  package.json package-lock.json tsconfig.json src script deploy README.md .env.example \
  | ssh deploy@your-server 'tar -xzf - -C /opt/campusplus'
```

Then on the server:

```sh
cd /opt/campusplus
npm ci --no-audit --no-fund
npm test
npm prune --omit=dev --no-audit --no-fund
systemctl restart campusplus
curl --fail-with-body https://api.example.com/health
```

## Web pages

`Caddyfile.kopia` and `kopia-web.service` serve the web export of the app together with the privacy and support pages in `site/`. Replace the domain names and contact addresses with your own before using them.

## Push notifications

Exam push notifications are described in [`../NOTIFICATIONS.md`](../NOTIFICATIONS.md).
