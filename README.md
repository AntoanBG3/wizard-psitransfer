<p align="center">
  <img src="public/assets/icon.svg" width="80" height="80" alt="Transfer icon">
</p>

<h1 align="center">wizard-psitransfer</h1>

<p align="center">
  <strong>Self-hosted file sharing</strong><br>
  Send a folder in one expiring link. Let people preview the files and download just what they need.
</p>

<p align="center">
  <a href="https://github.com/AntoanBG3/wizard-psitransfer/actions/workflows/wizard.yml"><img alt="Server and frontend checks" src="https://github.com/AntoanBG3/wizard-psitransfer/actions/workflows/wizard.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="BSD 2-Clause licence" src="https://img.shields.io/badge/license-BSD--2--Clause-008080"></a>
  <a href="compose.yaml"><img alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-000080"></a>
</p>

<p align="center">
  <a href="https://antoanbg3.github.io/wizard-psitransfer/"><strong>Try the live demo</strong></a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="#transfer-in-action">Screenshots</a> ·
  <a href="#self-hosting">Hosting</a> ·
  <a href="#documentation">Docs</a>
</p>

![Transfer showing eight pixel art postcards in a Windows 98 window, with a download button on each tile](docs/images/transfer.png)

Drop files into **Transfer**, pick an expiry and share the link. Recipients can open it in a browser without an account.

- **Send** · Add a comment to each file, set a password or make a link you can read aloud. Keep the private delete link if you want to take the files down early.
- **Receive** · Browse photos, play videos or read text before downloading. Save one file, a selection as a ZIP or the whole transfer.
- **Collect** · Give someone a one-use upload invite with its own deadline. Set size limits through the [API](docs/api.md#create-an-invite). Your upload password stays private.
- **Automate** · Upload from a terminal with [curl](docs/usage.md#send-from-a-terminal) or use the resumable Tus API.

[Try the demo](https://antoanbg3.github.io/wizard-psitransfer/). Open a postcard, select two and download a ZIP. Choose **New upload** to try the other side. Files stay in the tab. Reloading resets the demo. It creates no public links.

## Quickstart

With Git and Docker Compose installed, build the app from source.

```sh
git clone --depth 1 https://github.com/AntoanBG3/wizard-psitransfer.git
cd wizard-psitransfer
docker compose up -d --build
```

Open [localhost:8092](http://localhost:8092/). Drop in two files, press **Upload** and open the download link in a second tab. The [local stack](compose.yaml) accepts uploads on this machine only. Use [HTTPS and an upload password](docs/deployment-docker.md) before sharing across devices.

## Transfer in action

<p align="center">
  <img src="docs/images/download.gif" width="700" alt="Opening Orbit, selecting it and the next postcard, then downloading both as a ZIP. Green checks mark the saved files.">
</p>

**On the receiving end**, open a thumbnail and use the arrows to move between files. Select favourites without leaving the preview, then close it and choose **Download ZIP**. One-time files skip previews so you can decide when to download them.

**On the sending end**, choose how long the files should last. Leave **Link name** blank for a random address. A memorable name such as `trip-photos` requires a password and expires within a day.

![Four files ready to upload with comment fields, a one-day retention setting and optional link name and password fields](docs/images/upload.png)

## Self-hosting

Transfer stores files and metadata in a Docker volume mounted at `/data`. The default retention is one week. Running `docker compose down` keeps the volume. Adding `-v` deletes it.

Set separate upload and admin passwords to control who can send files and who can manage them. The [hosting guide](docs/deployment-docker.md) covers storage, passwords, HTTPS and upgrades. The [user guide](docs/usage.md) explains invites and early deletion.

## Documentation

| Guide | What you’ll find |
| --- | --- |
| [Using Transfer](docs/usage.md) | Sending, previews, invites and terminal uploads |
| [Docker](docs/deployment-docker.md) · [systemd](docs/deployment-systemd.md) | Installation, storage and updates |
| [Configuration](docs/configuration.md) | File limits, retention, previews, webhooks and logs |
| [HTTP API](docs/api.md) | Streaming PUT, Tus, archives, deletion and admin routes |
| [Development](wizard/README.md) | Local builds, tests, changes from PsiTransfer, [theme](docs/layout-customization.md) and [demo builds](demo/README.md) |

## Credits and licence

Based on [PsiTransfer](https://github.com/psi-4ward/psitransfer) by [Christoph Wiechert](https://github.com/psi-4ward) and contributors. This independent project has no affiliation with or endorsement from the original author. Report problems [here](https://github.com/AntoanBG3/wizard-psitransfer/issues). Pull requests target `main`.

The original application and changes here use the [BSD 2-Clause licence](LICENSE). The theme uses [98.css](public/assets/98/LICENSE) under the MIT licence.
