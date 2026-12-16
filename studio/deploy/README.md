# Publishing DSGRN Studio

## Architecture and cost

The existing GitHub Pages workflow serves the academic site and Studio in one static artifact. The additional recurring cost for computation hosting is $0. This configuration requires no API server, DNS changes, server credentials or repository variables. Researchers supply their own CPU, memory and storage. The first local installation downloads dependencies.

The site navigation and the Software entry open `/dsgrn/` as a separate Vite document. GitHub Pages serves the studies at `/dsgrn/#mixed-2`, `/dsgrn/#repressilator`, and `/dsgrn/#emt-6d` using the same directory index. The editor reads exact counts for the five templates and their Boolean and essential variants from `examples/networks.json` and `examples/logic.json`. Selecting a study loads a compressed report generated from fixed public specifications. The public editor saves drafts to the browser profile. It makes no requests to a computation service or to localhost.

The **Compute locally** dialog links to `/dsgrn/DSGRN-Studio.zip` and [local Studio](http://127.0.0.1:3000/). A researcher transfers the specification and layout with **Network JSON** and **Import file**. The standalone build serves both the interface and `/api/` from loopback. Each private installation owns its SQLite database. The local server assumes a trusted single-user computer. Other processes on that machine can reach loopback. Never forward this port or expose it on a network. Use separate installations and browser profiles on shared computers.

## Verify the site

Run from the website root with Node 22.12 or later in the 22.x series and Python 3. The Pages build uses the Python standard library for packaging.

```sh
npm ci
npm ci --prefix studio
npm run lint
npm run verify
```

The build runs the existing Next.js tests and export, builds Vite with the Pages base path, and builds a second copy with root URLs for the ZIP. The packager includes named Python modules, the dependency lock, launcher, instructions and compiled standalone assets. It prints the archive SHA-256. The site checks navigation, sitemap, assets, links, browser-only editing, all three example reports and the download link. Uploaded files come only from `out/`. Databases, virtual environments and local exports stay outside this directory.

Run `npm run preview:studio` to rebuild and serve [the exported site](http://127.0.0.1:8915/dsgrn/). Check the Software link, the three example views and the ZIP. To verify a download, extract it into a new temporary directory, follow [INSTALL.md](../INSTALL.md), and run `node studio/tests/compute_smoke.mjs` from the website root while this new instance is running. The test creates studies. Stop Studio afterward.

## Update and release

The locked DSGRN revision predates the sampling API. The standalone ZIP includes copies of the five Python sampling modules from the DSGRN source checkout, without modifying the installed scientific packages. When updating them, run `python3 sync_sampling.py /path/to/DSGRN --update` in `studio/` and repeat without `--update` to check equality. Inspect the changes before releasing. Run the Python tests in both repositories and repeat the ZIP test. Once the pinned upstream version includes the same API, these copies can be removed together with their packaging entries and the imports redirected to the tested package.

For changes to the computation libraries, update the exact pins in `studio/requirements.lock`, use a fresh environment and review the cache version in `studio/api/jobs.py`. For changes to the examples, edit `studio/src/examples.json`. Follow the [source installation](../README.md) and run these checks from `studio/`.

```sh
npm run build
.venv/bin/python -m pytest -q
.venv/bin/python generate_examples.py
```

Review the regenerated `examples/networks.json`, `examples/logic.json`, `examples/mixed-2.b64`, `examples/repressilator.b64`, and `examples/emt-6d.b64` alongside their sources. The generator checks counts, cohomology, native diagrams and requested products. Graphviz versions can affect the SVG bytes. For a partial update, pass the study names, for example `.venv/bin/python generate_examples.py repressilator emt-6d`. Include changed data files with their sources. The website workflow uses these files directly, so routine publication never compiles the scientific stack.

Repeat site verification. The existing workflow publishes on a push to `main` or a manual dispatch. After publication, check the live navigation and all three example URLs, then test a fresh ZIP. To roll back, redeploy the previous verified website revision. A website rollback leaves downloaded installations and their results unchanged.

The [optional hosted API](hosted.md) is disabled. It has separate safeguards and is outside the Pages deployment.
