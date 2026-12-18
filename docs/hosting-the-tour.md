# Hosting the Tour on GitHub Pages

The Tour is a static site (no server, no Db2). The built files live in this `docs/` folder next to the other documents, so GitHub Pages can serve them straight from the `main` branch. No GitHub Actions are needed.

## Turn it on

1. Open the repository on GitHub: **Settings > Pages**.
2. Under **Build and deployment**, choose **Source: Deploy from a branch**.
3. Choose branch **main** and folder **/docs**, then **Save**.
4. After a minute the tour is at `https://<user>.github.io/prisma-db2-demo/`.

All addresses in the tour are relative, so it works under that sub-folder. The file `docs/.nojekyll` tells Pages to serve the files as they are.

## Update it after re-recording

```
cd studio
npm run build:tour:docs
```

This rebuilds `index.html`, `demo.html`, `tour.js`, `studio.css`, `data/` and `shop/` in `docs/` from `studio/recordings/bookshop`. The Markdown documents in `docs/` are left alone. Commit the changed files and push to `main`.

## Good to know

- Pages for a **private** repository needs a GitHub plan that allows it. On a plan that does not, the Pages setting is not offered.
- Publishing makes the tour readable by **anyone with the link** when the site is public. The recordings contain the SQL and the sample data of the demo shop, and no passwords (the build refuses a recording that holds one), but check that you are happy to share them first.
- Live mode is not hosted this way. It needs your own Db2 and runs on your computer.
