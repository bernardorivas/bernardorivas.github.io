# DSGRN Studio on your computer

Use macOS, Linux or the Windows Subsystem for Linux (WSL). Extract the entire ZIP into a writable, private folder. For WSL, use your Linux home directory. The interface is already built.

## First start

Install Python 3.12 with venv support and headers, Git, a C++ compiler and Graphviz. Check that `git`, `c++` and `dot` are on your path. On macOS, install the Xcode Command Line Tools and use Homebrew for `python@3.12` and `graphviz`. On Ubuntu 24.04, the packages are `python3.12-venv`, `python3.12-dev`, `git`, `build-essential` and `graphviz`.

In a terminal, enter the extracted folder and run

```sh
cd DSGRN-Studio
python3.12 start.py
```

If you use uv, you can run `uv run --no-project --python 3.12 start.py` in this folder instead. The first start needs internet access to install the pinned Python packages and compile DSGRN in a private `.venv`. Allow several minutes. Subsequent starts reuse that environment.

When the server is ready, open [DSGRN Studio](http://127.0.0.1:3000/). Leave the terminal running. For a first example, select Mixed-2, choose a single parameter in Compute and run the study. In Explore, select a Morse vertex to see its support in the cubical complex. Use **Import file** to open a Studio network JSON, saved graph or text specification.

To start from a numerical point, choose **Compute**, **Locate sample**, **Use example** and **Find parameter** on Mixed-2. Choose **Compute here** and run the study at parameter 49. You can replace the example with a DSGRN sampler JSON file or enter named values. Open **Sample** in a completed study to specify bounds, fix values or ratios and generate new points. Use a neighborhood or a full study to compare adjacent nodes. Sampling, lookup and storage run on this computer.

## Results and updates

The service is for one trusted user on this computer. It has no login. Keep the port private. Computations and saved results stay on your computer in `.studio/runs.sqlite`. Your browser stores designs. Export important results before changing versions.

Press Ctrl+C to stop. This cancels unfinished runs. Use the same start command next time. For updates, extract each release to a fresh directory and keep the previous directory for access to its saved runs.
