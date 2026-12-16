"""Check or update the sampling modules shipped with the standalone build."""

import argparse
from pathlib import Path

MODULES = ("ConstrainedSampling", "ParameterGeometry", "ParameterRanges", "LogSampler", "LogVolume")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("--update", action="store_true", help="Copy the named sources into Studio.")
    args = parser.parse_args()
    api = Path(__file__).resolve().parent / "api"
    src = args.checkout / "src" / "DSGRN"
    sources = {f"{key}.py": (src / f"{key}.py").read_bytes() for key in MODULES}
    changed = []
    for name, data in sources.items():
        dest = api / name
        if dest.is_symlink():
            raise ValueError(f"Refusing a symbolic link at {dest}.")
        if not dest.exists() or dest.read_bytes() != data:
            changed.append(name)
            if args.update:
                dest.write_bytes(data)
    if changed and not args.update:
        raise SystemExit(f"Sampling modules differ in {', '.join(changed)}.")
    print(f"Verified {len(sources)} sampling modules. Updated {len(changed)}.")


if __name__ == "__main__":
    main()
