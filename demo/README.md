# Transfer demo

[Open the gallery](https://antoanbg3.github.io/wizard-psitransfer/) or [start a transfer](https://antoanbg3.github.io/wizard-psitransfer/?send). The static build uses the application’s Vue components and window templates. The upload action opens the recipient view in memory. The demo checks a sample password in the tab and creates ZIP files locally with fflate. It has no upload server, persistent links or expiry timer.

From the repository root with npm and Node.js 24.11+ or 26.15.1+, build into a new directory outside the checkout.

```sh
npm ci --prefix app
npm ci --prefix demo
node demo/build.cjs ../transfer-demo
```

Serve the output as static files. Check the eight thumbnails and preview navigation. Select two postcards, download a ZIP and check its contents. Choose **New upload**, enter a sample password, press **Upload** and unlock the same files. No form data should leave the tab. Reload to reset.

Only the output directory’s contents go on the `gh-pages` branch, including `.nojekyll` and the licence files. The [social preview](../public/assets/transfer.png) is also the image for the repository’s Social preview setting on GitHub.
