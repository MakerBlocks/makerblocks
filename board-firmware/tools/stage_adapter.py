#!/usr/bin/env python3
"""Stage the Bluetooth adapter's firmware (bluetooth-adapter/): its images go into the folder of the board that carries them,
firmware/<version>_bluetooth/, with a firmware.json and a README, and the manifests of that board and of those that share its
images offer it as the `firmware.alternatives` entry `bluetooth-adapter`.

    stage_adapter.py --build-dir <idf build> [--license NAME=path ...] <boards/<id>/manifest.json> [<sharing manifest.json> ...]
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import sys

from stage import dump_pretty

ID = "bluetooth-adapter"
NAMES = {"bootloader.bin": "bootloader", "partition-table.bin": "partitionTable", "makerblocks_bluetooth.bin": "app"}
README = """# Bluetooth adapter {version}

Firmware of MakerBlocks that turns a board with an ESP32 into a Bluetooth adapter for another board: it plays that board's sound
on Bluetooth speakers and headphones. It has no MicroPython and runs no programs. MakerBlocks installs it (Settings > Board
settings > Firmware) and can put the board's own firmware back; the files on the board stay.

Source: `bluetooth-adapter/` in https://github.com/MakerBlocks/makerblocks (MIT), built with ESP-IDF 6.1.1 (Apache-2.0).
firmware.json has the address of each image.
"""


def adapter_version(app: str) -> str | None:
    """What the image answers to `hello`: "bluetooth-adapter 0.2 free %u"."""
    with open(app, "rb") as f:
        found = re.search(rb"bluetooth-adapter (\d[\w.]*) free", f.read())
    return found.group(1).decode("ascii") if found else None


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--build-dir", required=True)
    ap.add_argument("--license", action="append", default=[], metavar="NAME=PATH", help="staged as LICENSE-<NAME>.txt")
    ap.add_argument("manifests", nargs="+", metavar="manifest.json", help="the board that carries the images, then the sharing ones")
    a = ap.parse_args(argv)

    with open(os.path.join(a.build_dir, "flasher_args.json"), encoding="utf-8") as f:
        flasher = json.load(f)
    files = {os.path.basename(path): (int(addr, 16), os.path.join(a.build_dir, path))
             for addr, path in flasher["flash_files"].items()}
    if set(files) != set(NAMES):
        print(f"expected the images {sorted(NAMES)}, the build has {sorted(files)}", file=sys.stderr)
        return 1
    said = adapter_version(files["makerblocks_bluetooth.bin"][1])
    if said is None:
        print("the image does not say its version (bluetooth-adapter ...)", file=sys.stderr)
        return 1
    version = f"{said}_bluetooth"
    manifests = []
    for path in a.manifests:
        with open(path, encoding="utf-8") as f:
            manifests.append(json.load(f))
        own = manifests[-1]["firmware"]
        if own["chip"] != flasher["extra_esptool_args"]["chip"]:
            print(f"{path}: the adapter is for {flasher['extra_esptool_args']['chip']}, the board has {own['chip']}", file=sys.stderr)
            return 1

    home = os.path.dirname(os.path.abspath(a.manifests[0]))
    folder = os.path.join(home, "firmware", version)
    os.makedirs(folder, exist_ok=True)
    images = []
    for name, (addr, source) in sorted(files.items(), key=lambda item: item[1][0]):
        shutil.copyfile(source, os.path.join(folder, name))
        with open(source, "rb") as f:
            data = f.read()
        images.append({"name": name, "addr": addr, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    with open(os.path.join(folder, "firmware.json"), "w", encoding="utf-8") as f:
        json.dump({"version": version, "chip": flasher["extra_esptool_args"]["chip"], "images": images}, f, indent=2)
        f.write("\n")
    with open(os.path.join(folder, "README.md"), "w", encoding="utf-8") as f:
        f.write(README.format(version=said))
    for spec in a.license:
        name, _, path = spec.partition("=")
        shutil.copyfile(path, os.path.join(folder, f"LICENSE-{name}.txt"))

    release = f"fw-{manifests[0]['id']}-{version}"
    for path, manifest in zip(a.manifests, manifests):
        here = os.path.dirname(os.path.abspath(path))
        entry = {"id": ID, "name": "Bluetooth adapter", "version": version, "release": release, "images": [
            {"name": NAMES[i["name"]], "addr": "0x%x" % i["addr"],
             "url": os.path.relpath(os.path.join(folder, i["name"]), here).replace(os.sep, "/"),
             "size": i["size"], "sha256": i["sha256"]} for i in images]}
        own = manifest["firmware"]
        own["alternatives"] = [alt for alt in own.get("alternatives", []) if alt["id"] != ID] + [entry]
        with open(path, "w", encoding="utf-8") as f:
            f.write(dump_pretty(manifest) + "\n")
        print(f"  {manifest['id']}: {ID} {version}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
