"""Pipeline entry point: `python -m pipeline.run fetch|process|build [source_id ...]`.

Discovers modules in pipeline/fetch, pipeline/process and pipeline/build and calls their `main()`.
Keep this file small; put logic in the per-source modules.
"""
import importlib
import pkgutil
import sys

STAGES = {"fetch": "pipeline.fetch", "process": "pipeline.process", "build": "pipeline.build"}


def run(stage: str, only: list[str]) -> None:
    pkg = importlib.import_module(STAGES[stage])
    names = [m.name for m in pkgutil.iter_modules(pkg.__path__)]
    for name in sorted(names):
        if only and name not in only:
            continue
        mod = importlib.import_module(f"{STAGES[stage]}.{name}")
        if hasattr(mod, "main"):
            print(f"[{stage}] {name}")
            mod.main()


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in STAGES:
        sys.exit("usage: python -m pipeline.run fetch|process|build [source_id ...]")
    run(sys.argv[1], sys.argv[2:])
