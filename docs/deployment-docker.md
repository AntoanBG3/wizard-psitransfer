# Hosting Transfer with Docker

The [quickstart](../README.md#quickstart) builds the checkout and listens on `127.0.0.1:8092`. Docker restarts the service after a reboot unless you stopped it manually. The admin panel is disabled until you set an admin password.

## Passwords and HTTPS

1. Create a private `.env` next to [compose.yaml](../compose.yaml). Set `UPLOAD_PASS` and `ADMIN_PASS` to different random values. Generate each with `openssl rand -hex 24`. Never commit this file.
2. Run `docker compose up -d`. Visit [localhost:8092](http://localhost:8092/) and verify the upload password prompt. Open [the admin panel](http://localhost:8092/admin) to manage transfers and create invites.
3. To share across devices, put an HTTPS reverse proxy in front of `127.0.0.1:8092`. Forward the original host and scheme. Set `PSITRANSFER_TRUST_PROXY` on the service for your actual proxy chain. A value of `1` assumes exactly one trusted hop and no direct route to the app.
4. Set [file and transfer limits](configuration.md#common-settings) to fit your storage. Check the proxy’s request size and timeout settings. Test the public upload and download URLs with a small file before sharing them.

## Keep your files when updating

The local stack uses the `transfers` named volume. Keep the same Compose project name and directory when updating. Stop uploads and back up the entire volume, including hidden files, before changing storage. Protect backups like the originals.

```sh
git pull --ff-only
docker compose up -d --build
```

To stop the app, use `docker compose down`. The `-v` flag would remove the volume and everything in it.

## Alternative with a host directory

Use this separate example if your backup system needs a directory on the host. It builds from GitHub and listens on port 3000. Existing named volumes are not copied automatically.

### Volume permissions

The container runs as the unprivileged `node` user (UID `1000`, GID `1000`) and stores uploaded files, bucket metadata, `.invites.json`, `.daily-totals.json`, and `.log-key` under `/data`. Ensure the host mount is owned by `1000:1000`.

```bash
mkdir -p data
sudo chown 1000:1000 data
```

### Compose file

The image runs cleanly with a read-only root filesystem, dropped Linux capabilities, and `no-new-privileges`.

```yaml
services:
  psitransfer:
    image: wizard-psitransfer
    build: https://github.com/AntoanBG3/wizard-psitransfer.git#main
    restart: unless-stopped
    init: true
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    mem_limit: 512m
    environment:
      TZ: UTC
      PSITRANSFER_UPLOAD_PASS: ${UPLOAD_PASS:?Set UPLOAD_PASS}
      PSITRANSFER_ADMIN_PASS: ${ADMIN_PASS:?Set ADMIN_PASS}
      PSITRANSFER_TRUST_PROXY: "1"
      PSITRANSFER_DEFAULT_RETENTION: "604800"
      PSITRANSFER_MAX_AGE: "34560000"
    volumes:
      - ./data:/data
    ports:
      - "127.0.0.1:3000:3000"
    healthcheck:
      # robots.txt is served from memory/image and does not wake sleeping disks
      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3000/robots.txt"]
      interval: 60s
      timeout: 5s
      retries: 3
```

### Update or roll back the host directory deployment

Update to the latest `main`:

```bash
docker compose build --pull
docker compose up -d
```

To roll back, replace `#main` in the `build` URL with the full SHA of an earlier [commit](https://github.com/AntoanBG3/wizard-psitransfer/commits/main) and re-run `docker compose build && docker compose up -d`.
