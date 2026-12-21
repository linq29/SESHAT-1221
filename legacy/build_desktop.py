"""Build on the target OS using the project virtual environment."""
import sys
from pathlib import Path
from PyInstaller.__main__ import run

base = Path(__file__).resolve().parent
args = [
    str(base / "desktop.py"), "--name=BENTEN", "--windowed", "--onedir",
    "--add-data", f"{base / 'static'}:static",
    "--add-data", f"{base / 'THIRD-PARTY.txt'}:.",
    "--distpath", str(base / "dist"), "--workpath", str(base / "build"),
    "--specpath", str(base / "build"),
    "--noconfirm", "--exclude-module=pytest",
]
if sys.platform == "darwin":
    args += ["--osx-bundle-identifier=local.benten.archive", "--exclude-module=tkinter"]
run(args)
