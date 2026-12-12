# Adding CI/CD

## Webapps
### Building & Change Detection
On push to `main` (under `webapps/**`), [webapps-cicd.yml](./webapps-cicd.yml):
1. **`detect-changes`**: Diffs the pushed commits to determine which webapps changed and maps them to ARM64 Docker build targets.
2. **`build-images`**: Builds changed ARM64 images in parallel on `ubuntu-24.04-arm` (with GitHub Actions BuildKit caching) and pushes them to `ghcr.io/patrick-ed/monorepo/<service>:latest` (and `:<sha>`).
3. **`deploy`**: Installs `cloudflared` once and sequentially deploys all changed webapps to the Raspberry Pi via [`webapps/deploy.sh`](../../webapps/deploy.sh).

You can also trigger a manual deploy of a specific webapp via `workflow_dispatch`.

To register a new webapp, add its folder name to:
- `workflow_dispatch.inputs.webapp.options`
- the `for app in ...` loop and `case "$app"` build target mapping in `Detect changed webapps`

### Testing
TODO

### Deploying
All webapps share [`webapps/deploy.sh`](../../webapps/deploy.sh), which uses checksum-based `rsync -rlzc --delete` (excluding server-only `.env` and `environment.ts` files), logs into `ghcr.io`, pulls the pre-built ARM64 images, and runs `docker compose up -d --no-build --remove-orphans`. *(Exception: `statify-frontend` builds on the Pi with BuildKit caching because its `environment.ts` lives only on the server.)*

Checklist for adding a new project:
- Add a `docker-compose.yml` in `webapps/<app>/` with `image: ghcr.io/patrick-ed/monorepo/<service>:latest` (and `build:` for local dev).
- Add `<app>` to `webapps-cicd.yml` as noted above.