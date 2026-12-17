"""Build the Python Lambda asset: our code + Linux wheels for dependencies (no Docker needed)."""
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "build" / "lambda"
DEPS = ["cedarpy==4.12.2", "reportlab==5.1.3"]

if OUT.exists():
    shutil.rmtree(OUT)
OUT.mkdir(parents=True)
subprocess.check_call([
    sys.executable, "-m", "pip", "install", "--quiet", "--target", str(OUT),
    "--platform", "manylinux2014_x86_64", "--platform", "manylinux_2_28_x86_64", "--implementation", "cp", "--python-version", "3.13",
    "--only-binary=:all:", *DEPS,
])
for pkg in ("cryogate", "handlers"):
    shutil.copytree(ROOT / "backend" / pkg, OUT / pkg, ignore=shutil.ignore_patterns("__pycache__"))
shutil.copytree(ROOT / "data" / "presets", OUT / "presets")
print("built", OUT)
