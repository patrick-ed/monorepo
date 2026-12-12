# Adding CI/CD

## Webapps
### Building & Change Detection
On push to `main` (under `webapps/**`), [webapps-cicd.yml](./webapps-cicd.yml) diffs the pushed commits to find which webapps changed and deploys them sequentially on the Raspberry Pi (`max-parallel: 1` + workflow `concurrency`). You can also trigger a manual deploy of a specific webapp via `workflow_dispatch`.

To register a new webapp, add its folder name to:
- `workflow_dispatch.inputs.webapp.options`
- the `for app in ...` loop in the `Detect changed webapps` step

### Testing
TODO

### Deploying
All webapps share [`webapps/deploy.sh`](../../webapps/deploy.sh), which uses `rsync --delete` (excluding server-only `.env` and `environment.ts` files) and `docker compose up -d --build --remove-orphans`.

Checklist for adding a new project:
- Add a `docker-compose.yml` in `webapps/<app>/` defining your services (note: service name = hostname).
- Add `<app>` to `webapps-cicd.yml` as noted above.