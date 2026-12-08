"""Read secrets from the environment, falling back to the gitignored .env file. Never log values."""
import os

from pipeline.common.paths import ROOT


def secret(name: str) -> str:
    if os.environ.get(name):
        return os.environ[name]
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            k, sep, v = line.partition("=")
            if sep and k.strip() == name and v.strip():
                return v.strip().strip("'\"")
    raise RuntimeError(f"{name} is not set (add it to .env locally or as a GitHub Actions secret)")
