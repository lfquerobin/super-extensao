"""Produce a stable ZIP for a given set of files, independent of checkout times."""
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

source, output = map(Path, sys.argv[1:3])
version = sys.argv[3]
tracked = set(subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0"))
files = {}
for path in sorted(source.rglob("*")):
    name = path.relative_to(source).as_posix()
    if path.is_symlink() or not path.resolve().is_relative_to(source.resolve()):
        raise ValueError(f"Unexpected link {name}")
    if path.is_dir():
        continue
    if name not in tracked or path.name.startswith(".") or "node_modules" in path.parts:
        raise ValueError(f"Unexpected file in extension: {name}")
    files[name] = path

required = {"manifest.json", "newtab/LICENSE.txt", "sync/LICENSE.txt", "vpn/LICENSE"}
for module in ("newtab", "sync", "vpn"):
    required.update({f"{module}/THIRD-PARTY-NOTICES.txt", f"{module}/MODIFICATIONS.md"})
if missing := required.difference(files):
    raise ValueError(f"Missing files: {sorted(missing)}")

archive = output / f"super-extensao-v{version}.zip"
with ZipFile(archive, "w") as package:
    for name, path in files.items():
        info = ZipInfo(name)
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        package.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
with ZipFile(archive) as package:
    if package.testzip() or set(package.namelist()) != set(files):
        raise ValueError("ZIP verification failed")

digest = sha256(archive.read_bytes()).hexdigest()
(output / "SHA256SUMS.txt").write_bytes(f"{digest}  {archive.name}\n".encode())
print(f"{len(files)} files, SHA-256 {digest}  {archive}")
