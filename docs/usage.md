# Using Transfer

[Open the sample gallery](https://antoanbg3.github.io/wizard-psitransfer/) to try previews and ZIP downloads. The [sender demo](https://antoanbg3.github.io/wizard-psitransfer/?send) starts with three postcards. **Upload** opens the recipient view on the same device. Try a sample password and enter it again to unlock the files. Links and expiry are simulated.

## Send files from your server

1. Drop files or a folder onto the page. Check the names and add a comment to any file that needs context.
2. Choose **Retention**. One week is the default. Choose **one time download** if each file should disappear after its first completed download.
3. For a random link, leave **Link name** empty. For a name you can say aloud, enter something like `trip-photos`. A named link needs a password and can last at most one day. Case, hyphens, underscores and spaces do not distinguish names.
4. Choose **Upload** and keep the tab open. If the connection drops, retry from the same tab.
5. Copy the download link or show its QR code. Send any password separately. Keep the **delete link** private. Anyone with it can confirm deletion of the whole transfer.

A download password controls access through the server. It does not encrypt files on the server’s disk.

## Download a selection

Open a thumbnail to preview it. Swipe or use the arrow keys to browse. Select individual files in the preview or grid, then use the bottom bar to save them. The arrow on a tile downloads the original immediately.

For multiple files, **Download all (ZIP)** and **tar.gz** include the entire transfer. One-time files skip previews. Large files and formats your browser cannot display are still available to download. See [preview limits](configuration.md#file-and-link-previews).

## Invite someone to upload

Set [upload and admin passwords](deployment-docker.md#passwords-and-https), sign in at `/admin` and open **Upload Invites**. Choose **Expires** and **Max uses**, add an optional **Label**, then select **Create invite**. Send the link to the uploader. You can revoke it on the same page.

Use the [invite API](api.md#create-an-invite) to limit the size of each file or the whole transfer, or to set how long the uploaded files stay available.

An invite lets someone send files. A download link lets someone receive them. In the admin panel you can delete individual files from transfers without a download password. For password-protected transfers, you can only delete the whole transfer.

## Send from a terminal

In the [local quickstart](../README.md#quickstart), upload a file for one day.

```sh
curl -fsS -T notes.txt -H 'X-Retention: 86400' http://localhost:8092/files/notes.txt
```

The response is the share URL. Add `-H 'Accept: application/json'` to get the delete URL too. Treat that response as private. On a protected instance, send the upload password in `X-Passwd` or an invite token in `X-Invite-Token`. Use `X-Bucket-Password` for the recipient’s password.

See the [API examples](api.md) to add multiple files to one transfer, issue an invite or delete a transfer from a script.
