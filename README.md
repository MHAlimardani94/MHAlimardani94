# Operation Shahed — Web Game

Browser-hosted Three.js flight game deployed with GitHub Pages.

## Pages

- Campaign hub: https://mhalimardani94.github.io/MHAlimardani94/
- Mission 01: https://mhalimardani94.github.io/MHAlimardani94/mission-01.html

The campaign hub is intentionally lightweight: it does not load Three.js or any 3D models. Each playable mission has its own HTML entry page and loads its mission runtime when opened. Future missions should use separate entry pages and mission-specific asset manifests; shared runtime modules and shared assets should not be duplicated.

## Publish

The GitHub Actions workflow deploys the contents of `site/` to GitHub Pages whenever files in `site/` or the workflow change on `main`.

The two legacy `shahed-pages-upload.part*` files are retained as historical upload material and are not needed for current deployments.
