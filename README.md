# bernardorivas.com

This repository contains the source for [Bernardo Rivas's academic website](https://bernardorivas.com). 

The site contains material related to research, teaching, software, and talks.

## DSGRN Studio

[Studio](studio/README.md) runs at `/dsgrn/` in the existing GitHub Pages export. The editor and precomputed Mixed-2, repressilator, and EMT studies run in the browser. Researchers download the standalone app for new computations. Python and SQLite run on their computers.

Use Node 22 and Python 3. Run `npm ci` and `npm ci --prefix studio` before `npm run verify`. Use `npm run dev` for the academic pages and `npm run preview:studio` for the [complete static export](http://127.0.0.1:8915/dsgrn/). The [deployment guide](studio/deploy/README.md) covers verification, updates and rollback.
