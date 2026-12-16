# DSGRN Studio

Studio lets researchers design a signed regulatory network, select parameters and inspect the resulting dynamics. At `/dsgrn/`, use **Explore examples** to open the complete Mixed-2 and repressilator studies or two 6D EMT parameters. All three run in a current browser with gzip decompression support. The editor shows parameter counts for the supplied examples and saves designs in the current browser profile.

Choose **Compute locally** to download the app. Follow [the installation instructions](INSTALL.md) to start it. Choose **Network JSON** in the website’s **Compute locally** dialog, then **Import file** in the local app to restore the specification and layout. The website never submits the specification to a server. The local app validates custom designs, runs computations with FastAPI, DSGRN, PyCHomP and DSGRN_sheaves, and stores results in SQLite. See [deployment and updates](deploy/README.md) for the site workflow.

## Import and export

The **Import file** button sits above the example networks. A text file (`.txt` or `.dsgrn`) contains a network specification. **Export** offers text and a JSON design with `name`, `spec` and `positions` in editor coordinates. **Save here** keeps a named copy in this browser profile.

A Studio run summary can reopen as a read-only parameter graph or supply its network to the editor. A legacy DSGRN database can also display saved inequalities and Morse labels. If only signed interactions are present, the editor asks before using a product of inputs at each node. Check the grouping and both flags before computing. Parameter IDs depend on that information. Parameter JSON from this version includes the original network, while older detail files may lack a specification. For all interactive results, save the self-contained HTML report.

Imports are limited to 16 MiB per file, 20,000 parameters and 150,000 undirected edges. Editable networks allow 16,384 ASCII characters, 64 nodes and 512 interactions. The application treats imported labels as plain text and ignores embedded markup and diagram data.

## Locating a sample

In **Compute** or **Explore**, choose **Locate sample**. Paste a native DSGRN sampler response, load a JSON file or enter individual coordinates. Use **Use example** on Mixed-2 for [a point at parameter 49](examples/mixed-2-49.json). Changing `T[X->X]` from 2.5 to 1.98 moves this example to parameter 50. At 2 the point lies on their shared wall. The **Import file** button in Design also accepts single samples. If the file has a network, Studio uses that specification. Otherwise it uses the current design.

Studio recomputes the ID from the named positive switching parameters using the normalized convention with unit degradation rates. Use `L[source->target]`, `U[source->target]` and `T[source->target]`, plus `B[X]` for a basal source and `T[X->]` for a terminal variable. Every coordinate is required. Ties and near ties with relative gap at most 1e-12 in strict comparisons are rejected. Equal production values are permitted away from thresholds. Essential flags restrict admissible IDs. Boolean logic tables have no continuous sampling interface here.

**Open result** selects a saved node. **Compute here** selects that ID in the computation settings, where you can choose outputs or include neighbors. A new study keeps the original vector with its seed and in the seed's parameter JSON. The native computations apply to the whole DSGRN node. They do not integrate a smooth ODE. The website examples and self-contained HTML reports locate points only among saved IDs, in the browser. Use the local app for full graph lookup or new computations.

## Sampling a region

Open a local study, then choose **Explore** and **Sample**. Select one node, its connected region, its graph type, custom IDs or the whole computed study. A region and type refer to the current study. A study with only the parameter graph has no graph types or regions. The default coordinate bounds are 0.01 and 100. Enter a constraint as a variable compared to a positive factor times another variable or the constant 1. For example, set `U[X->X] = 2 × L[X->X]` to fix a fold change. For every native comparison `A < B`, the minimum log slack `m` requires `ln(B/A) > m`.

| Method | Interpretation |
| --- | --- |
| Representative | For pure products, maximize the smallest normalized slack among the active inequalities in log coordinates. Return one witness per compatible ID up to the batch limit. |
| Random by ID | Balance draws across compatible nodes and use seeded hit-and-run inside each log polytope. |
| Random by log volume | Target uniform log volume over the selected union. Draw inside the shared constraints and reject proposals outside the union. A thin union can exhaust the proposal budget. |
| Screen only | Test the entire selection and color the parameter graph by compatibility. |
| Parameter ranges | For one node, bound each coordinate as the others vary. Infima and suprema need not be attained. |
| Neighbor pair | Find nearby points on opposite sides of a shared face under the supplied constraints. A constrained crossing can fail even if both nodes are individually feasible. |

Both hit-and-run modes use finite walks and may produce correlated draws. Narrow intersections can be numerically unresolved. For products containing sums, representative and random modes use nonlinear optimization with a bounded number of starts. These are verified witnesses without a prescribed distribution. An unsuccessful search is unresolved. Range, volume and paired computations require pure products. Every returned sample is assigned back to its parameter ID independently. Exclusions from linear programs are numerical results.

Use **Show coverage on graph** to distinguish compatible, excluded, unresolved and untested IDs. Use **Sample JSON** to save a single point for lookup, **CSV** for a table, and **Batch JSON** for coordinates, selected IDs, constraints, bounds, seed and coverage. The local app accepts up to 2,000 IDs, 100 samples and 64 comparisons per request, subject to complexity and time limits. Numerical search accepts up to 64 IDs and 24 draws.

## Local research from source

Use Node.js 22.12 or later in the 22.x series, Python 3.12, Git, a C++ compiler and Graphviz with `dot` on the path. From this directory, install the pinned packages and run the service.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
CMAKE_BUILD_PARALLEL_LEVEL=2 python -m pip install -r requirements.lock
npm ci
npm run build
./run.sh
```

Open [the local app](http://127.0.0.1:3000/). Set `PORT` to choose a different port. The launcher binds to loopback and uses `api.main:app`, a single-user server. Keep it private. The hosted API uses `api.public:app`. Neither the public service nor a browser access key is needed for local work.

The lock installs the [DSGRN](https://github.com/bernardorivas/DSGRN/tree/0dd438c5aa97c2a5dd7767bac271c5c086a54c0f) and [DSGRN_sheaves](https://github.com/bernardorivas/DSGRN_sheaves/tree/9ec4f7cb58dc1883bd800a946583db5eb75de9b9) revisions from `faster-dsgrn`. For research with your own checkouts, install `requirements.txt` and the compatible DSGRN checkout in a separate environment. Only shared faces and cohomology require DSGRN_sheaves. The full regression suite uses both libraries.

Only one server may own a given SQLite database. The default is `.studio/runs.sqlite`. Set `STUDIO_DB` to use another local file. A separate worker process runs one study at a time. Closing a browser tab leaves it running. Stopping the service cancels unfinished jobs. Completed results persist and identical requests reuse them. Start a fresh database after changing the computation libraries. The browser stores the current draft and named designs locally.

## Try a study

1. In **Design**, choose Mixed-2, the toggle switch, repressilator, Dense 3D or essential EMT 6D. Alternatively, draw a network, paste a specification or import a file. Drawing adds a product factor. Use `~X` for repression, `(X)(Y)` for a product, `(X + Y)` for a sum. Append `: E` for essential logic, `: B` for Boolean logic or `: BE` for both. You can also use `:EB`. The two checkboxes act independently per node or across all nodes. Select a node to rename it, or click it twice with an edge tool for self-regulation.
2. In **Compute**, choose one parameter, a neighborhood, one node's logic and threshold-order factor, an explicit list of IDs or the whole graph. The selected subgraph contains all codimension-one edges between its members. IDs refer to this exact network, including its Boolean and essential flags. The run estimate uses a grid-size heuristic. Actual times include worker startup and persistence, excluding subsequent visualization and export.
3. For a quick Mixed-2 comparison, enter `27, 47` under **Custom IDs**, enable **Shared-face restrictions**, then run. Open **Compare**. The changed inequality at Y moves its code from `40` to `44`. The nine-cell shared set maps to M0 on one side and M0 plus M2 on the other. To see a threshold swap, try `0, 400`.
4. In **Explore**, click a parameter, type an ID or use the result arrows. Select a Morse vertex to highlight its support in the cubical complex. Select a colored cell to go back to its vertex. The parameter panel switches among native partial orders, named thresholds, inequalities and code. Drag the central divider, expand a panel, or select the panels to show. Drag to pan, scroll to zoom, and rotate by 15° with the curved arrows or the bracket keys. Press 0 to reset the view. Large graphs use WebGL where available with a Canvas fallback.
5. **Runs** reopens completed studies. **Export** saves specifications, parameter CSVs, run summaries and details as JSON, native graphs as SVG or a self-contained interactive HTML report. The HTML report opens on the exported parameter in a current browser with `DecompressionStream`. It includes all computed parameters and saved plots. For studies without a complete field, the report retains the saved cut and the available Morse supports. Use local Studio to request other slices. Report data is limited to 64 MiB before compression.

## Computation conventions

- The network uses `edge_blowup="none"`. The dynamics use the cubical rook map with `legacy=False` at the selected level F0 through F3. F3 applies Rules 0–3. Its strongly connected components determine the grading. The Conley–Morse diagram uses DSGRN's `PlotMorseGraph(label="s:c")` layout and shows each Morse set's display ID and Conley ranks. **Show cell counts** adds the number of top-dimensional cells in each Morse set to the diagram and its SVG export. Parameter JSON always includes these counts. Grade IDs and display IDs are separate.
- The parameter graph starts with uniform coloring. Essentiality tests whether the selected parameter belongs to the all-essential parameter graph with the same Boolean flags. A collapsed region containing both classes has a distinct color. Minimal nodes are the vertices with no outgoing edges in the native Conley–Morse order. Older JSON files use the key `sinks` for this count.
- Conley–Morse graph type is directed graph isomorphism class with the Conley rank vectors preserved. A region is a connected component of one type **within the chosen subgraph**. Type and region IDs are local to the study. Collapse regions only changes the display.
- Rank labels use the DSGRN rank computation. The optional connection matrix is PyCHomP's full reduced differential over GF(2). Columns are sources and rows are targets. Select **Show columns** to inspect generator degrees, grades and boundaries.
- A shared face uses the pointwise union of the two rook maps. The union gets its own grading with gradient pruning disabled. Each restriction checks containment of the full endpoint support in a union set. Sheaf cohomology uses the one-dimensional parameter complex over GF(2), including one-sided faces at leaves and isolated parameters. It reports dimensions of H⁰ and H¹ for the selected graph.
- The **Cubical complex** panel uses the dimension of the ambient grid. By default it omits cells incident to the fringe in any coordinate and transitions touching those cells. **Show boundary** restores that outer layer. Grading always uses the full padded grid.

### Exploring a cubical complex

For one or two variables, Studio displays the entire cropped field. With three variables, drag the 3D complex to rotate, hold Shift and drag to pan, and scroll to zoom. The arrow keys, Shift with the arrow keys, plus, minus, and 0 provide keyboard control. Select a colored block, a set label, or a Conley–Morse vertex to isolate that set, including cells behind other sets. The bracket keys cycle through visible sets and Enter selects one. **Clip** removes layers along one axis. Reverse the inequality to inspect the opposite side.

With more variables, a 3D slice varies three coordinates and fixes the others. Use **2D slice** for a single plane or **Parallel slices** to compare planes along another variable. Clicking a layer heading opens that plane. All cuts show only native transitions with both endpoints in the displayed cut. A gallery counts transitions within planes. In 3D, **Arrows** defaults to off when a Morse graph is available. Selecting a set filters 3D arrows to transitions incident to that set.

**Find slice** maximizes the number of visible Morse sets or directed transitions for the current slice dimension and boundary choice. Select a Morse set for two further options. Maximize its visible cell count or choose another set to maximize the minimum Manhattan distance in grid indices between their supports in a shared slice. If no shared slice exists, Studio keeps the current view. Selecting an off-slice set automatically looks for its support. A search stops with a message if its work budget is exceeded.

**2D projection** and **3D projection** combine Morse support over all omitted coordinates. Each occupied bin is split by set, with intensity indicating multiplicity and exact counts on hover. Selecting a set restricts the projection to that support. Projected bins have no transition arrows.

Fields up to 4,096 nonfringe top cells store the explicit graph. Larger fields can store grades and outgoing transition masks with a separate list of nonaxial edges. This requires at most 120,000 nonfringe top cells, 32,768 exceptional edges, and 1,000,000 padded top cells across the run. Both public EMT examples include the complete field. Beyond these limits, local Studio requests individual slices of up to 4,096 cells. These requests rebuild the transition graph and grading without another homology computation.

## Local run limits

Studio refuses selections that exceed the budgets and never silently samples a graph. A run can include up to 20,000 parameter IDs. Dynamics require at most 500,000 padded top cells and 32 million cubical cells per parameter. The products of the grid size with the selected vertex and shared-face counts are each limited to 400 million cells. Full matrix requests allow 262,144 cubical cells per parameter and 8 million summed across parameters. These are workload limits. Peak memory also depends on the topology and the native reduction.

The essential 6D EMT example has **21,563,136 parameters** and 14,745,600 cubical cells per parameter. It opens on one parameter. Try `0, 5390784` with shared faces to inspect a crossing without enumerating the full graph.

## Development and tests

For live editing, run `npm run dev` with the local API on port 3000. Vite proxies `/api` to the service. The local API reference lives at `/docs`. Rebuild after frontend changes so offline reports also use the current UI.

```bash
npm test
npm run build
.venv/bin/python -m pytest -q
```

The site build runs `tests/pages_smoke.mjs` against the exported files. To exercise a fresh, running standalone package on port 3000, run `node tests/compute_smoke.mjs` from this directory. This check submits real studies and requires an empty disposable database. These checks use jsdom without visual layout or WebGL rendering.

The reference suite computes all 1,600 Mixed-2 parameters and 5,600 codimension-one edges, including the connection matrices and cleaned degree-one sheaf. At F3 with gradient pruning it checks 13 types, 45 regions and cohomology dimensions 10,849 and 5. It also checks the individual essential EMT parameters 0 and 5,390,784, including native diagrams and additional rook-field slices. Separate tests compare the restrictions with DSGRN_sheaves on small subgraphs.
