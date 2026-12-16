# Optional hosted computation service

This is a separate deployment option for future evaluation. The [current workflow](README.md) uses local computation. No service or DNS record is required for it.

## Architecture and cost

The academic site stays on [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages). The existing workflow tests the Next.js export, builds Studio with Vite under `out/dsgrn/`, checks links and assets, and uploads the same `out/` artifact. The root domain, CNAME, CV checks, analytics on the academic pages and existing routes remain in place. A normal anchor opens the separate Vite document. Its three views use React state, so refreshing `/dsgrn/` needs no rewrite rules. A new visit opens the editor. Use Runs to reopen a computation.

A separate Linux service at `https://dsgrn-api.bernardorivas.com` serves FastAPI over HTTPS behind Caddy. The hosted bundle calls that origin at `/api/...`. A single Uvicorn process owns a SQLite database on persistent disk and dispatches one native study at a time. A separate, standalone Vite build lives with the API for offline HTML exports. The Pages artifact contains neither server code nor stored runs.

An existing, always-on Linux server with sufficient memory and persistent storage can run this service. A candidate dedicated host is the [DigitalOcean Basic 4 GiB, 2 vCPU Droplet](https://www.digitalocean.com/pricing/droplets), listed at $24 per month with 80 GiB of local storage when checked. Optional backups, taxes and overages are extra. The size is an initial estimate for modest usage. Get approval for any paid service and DNS change first. The server instructions below assume a dedicated host.

## Build and check a release

Use Node 22.12 or later in the 22.x series, Python 3.12, Graphviz, Git and a C++ compiler. From the website checkout, install the locked dependencies, test the native API and create a release archive.

```bash
npm ci
npm run lint
python3.12 -m venv studio/.venv
CMAKE_BUILD_PARALLEL_LEVEL=2 studio/.venv/bin/python -m pip install -r studio/requirements.lock
studio/deploy/build.sh
NEXT_PUBLIC_DSGRN_API_ORIGIN=https://dsgrn-api.bernardorivas.com npm run verify
```

Keep the printed SHA-256 with `studio/.studio/studio-api.tar.gz` and the website revision. The script packages only Python source, tests, the lock, server configuration and the root-path UI assets for reports. It runs the complete Mixed-2 study, two individual EMT parameters, the EMT sheaf example, ownership and resource-limit tests against temporary databases. The network and study defaults and mathematical conventions are in [Studio's guide](../README.md).

For an end-to-end hosted check run `npm run preview:studio -- --hosted`. In another terminal run `cd studio && node tests/compute_smoke.mjs --hosted`. This loads the built app at [the local site](http://127.0.0.1:8915/dsgrn/) and communicates with the protected API on port 8916. Stop the preview before rebuilding `out/`. The test uses a separate browser key. The preview database is `studio/.studio/preview.sqlite`.

## Install the API

Use a dedicated Ubuntu host with systemd, Python 3.12 installed in a system path, the Python development headers and venv support, build-essential, Git, Graphviz, util-linux, curl and [Caddy](https://caddyserver.com/docs/install). Use Caddy 2.11 or later. Permit inbound TCP 80 and 443 for [automatic HTTPS](https://caddyserver.com/docs/automatic-https) and restrict administrative access. Uvicorn listens on loopback. Keep the application directory readable by the dynamic service user. The Python interpreter and libraries must be accessible outside any home directory.

Copy the verified archive to the host. Set `SHA` to its expected full digest. From the directory containing the archive, prepare a fresh release as a regular deployment user. The final directory name is significant because Python records absolute paths in a virtual environment.

```bash
printf '%s  studio-api.tar.gz\n' "${SHA:?Set the release SHA-256}" | sha256sum --check -
release="/opt/dsgrn-studio/releases/$SHA"
sudo install -d -m 0755 /opt/dsgrn-studio/releases
test ! -e "$release" && sudo install -d -m 0755 -o "$(id -un)" "$release"
tar -xzf studio-api.tar.gz -C "$release"
"$release/deploy/prepare.sh"
```

Proceed only after the tests pass. For an update, first note the current release with `readlink /opt/dsgrn-studio/current`. Let active studies finish. Restarting interrupts pending computations. Keep the state directory and SQLite database across releases. Before a schema change, take a private SQLite online backup and define when to remove it. Never copy a live database file by itself while WAL mode is active.

```bash
sudo chown -R root:root "$release"
sudo chmod -R a+rX,go-w "$release"
sudo ln -s "$release" /opt/dsgrn-studio/current.new
sudo mv -Tf /opt/dsgrn-studio/current.new /opt/dsgrn-studio/current
sudo install -m 0644 "$release/deploy/dsgrn-studio.service" /etc/systemd/system/dsgrn-studio.service
sudo systemd-analyze verify /etc/systemd/system/dsgrn-studio.service
sudo systemctl daemon-reload
sudo systemctl enable dsgrn-studio
sudo systemctl restart dsgrn-studio
curl --retry 10 --retry-connrefused -fsS http://127.0.0.1:8916/healthz
```

After DNS approval, point only `dsgrn-api.bernardorivas.com` at the host using a DNS-only A record. Add AAAA only with working IPv6. Keep the main website's records unchanged. Review and preserve any existing Caddy configuration before installing the dedicated-host file. Caddy terminates TLS and sets the forwarded client IP. The API [trusts forwarded headers](https://uvicorn.dev/settings/) only from its loopback proxy.

```bash
sudo caddy validate --config "$release/deploy/Caddyfile"
sudo install -m 0644 "$release/deploy/Caddyfile" /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl -fsS https://dsgrn-api.bernardorivas.com/healthz
```

Verify that an unauthenticated request to `/api/runs` returns 401. Confirm that a preflight from `https://bernardorivas.com` allows the Authorization header and that an unrelated origin is rejected. Run the following read-only check before enabling the site.

```bash
curl -fsS -i -X OPTIONS https://dsgrn-api.bernardorivas.com/api/runs \
  -H 'Origin: https://bernardorivas.com' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: authorization,content-type'
```

## Publish, update and roll back

The Pages build deliberately rejects remote API configuration in GitHub Actions. Enabling hosted computation would require a separate reviewed change to the build guard and workflow after cost, DNS and privacy approval. The local build variable `NEXT_PUBLIC_DSGRN_API_ORIGIN` is public. Never put credentials in it.

Check `/dsgrn/`, the Software link, Mixed-2, export, and reopening histories from two separate browser profiles after publication. Monitor `systemctl status dsgrn-studio`, `journalctl -u dsgrn-studio`, disk space, 429 responses and memory pressure. The release uses [systemd resource limits](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html) for the whole service. Test representative workloads on the chosen host before increasing limits.

For updates, rebuild both artifacts from the same checkout. Pin new dependency revisions in `requirements.lock` and update `_CACHE_VERSION` in `api/jobs.py` if computation semantics or serialization change. Preserve readers for old runs or arrange a separate database before an incompatible migration. Install and verify a backward-compatible API before publishing its client. To roll back, repoint `current` to the previous release using the same symlink swap, restore its unit and proxy configuration, reload and restart, then redeploy the matching website revision. Restore an older database only with a compatible service and a plan for newer runs.

## Public data and limits

Each browser profile supplies a random 256-bit bearer key. SQLite stores its SHA-256 digest as the owner. Authorization applies to histories, reuse, status, cancellation, results, details, slices and exports. A key grants access to its runs. Anyone sharing that profile or holding a copy of the key has the same access. Forget this browser clears local designs and access, without deleting the server's copy. Storage-disabled sessions use an in-memory key. No login or key recovery is available.

Studio sends the network for validation while editing. Public inputs and saved runs should contain only material suitable for this service. Keep confidential work on the local research server. Avoid logging authorization headers or request bodies. Drafts and named designs stay in browser storage. Export important results before clearing the browser or leaving a shared computer.

| Resource | Public limit |
| --- | --- |
| JSON input | 64 KiB, 10 seconds to receive, strict request fields |
| Traffic per IP or IPv6 /64 | 240 requests per minute, including at most 8 submissions, 60 plans, 15 slices, 4 reports and 200 reads |
| Queue | 1 active study per browser key, 2 per network and 6 total including the running job |
| Study | 6 nodes, 2,000 selected parameters, 12,000 induced edges and 50,000 logic options per node |
| Dynamics | 250,000 padded top cells and 16 million cubical cells per parameter, 32 million cubical cells over vertices and separately over shared edges |
| Full matrices | 65,536 cubical cells per parameter and 1 million in total |
| Linux study process | 150 CPU seconds, 180 seconds elapsed, 2,304 MiB address space |
| Stored JSON | 4 MiB per detail, 12 MiB per summary, 64 MiB per run |
| Retention | Up to 7 days from completion, 24 finished runs per key, 512 finished runs or 2 GiB of serialized output overall |

Selection limits reject the request without sampling. Native network checks, estimates and plane changes run in short-lived subprocesses. One such calculation may overlap a study. Graphviz has separate limits. A diagram failure leaves numerical results available. Rate counters are in memory. SQLite overhead, active jobs, WAL files and any operator backups require additional disk space. Keep the service at one worker per database. This design assumes trusted, pinned native libraries and accepts only structured network data.
