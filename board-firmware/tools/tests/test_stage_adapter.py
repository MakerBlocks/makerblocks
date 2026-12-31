"""The Bluetooth adapter's firmware as another firmware of the ESP32 boards (tools/stage_adapter.py)."""
import hashlib
import json

import stage
import stage_adapter


def make(tmp_path, chip="esp32", text=b"\0bluetooth-adapter 0.2 free %u\0"):
    build = tmp_path / "build"
    files = {"0x1000": "bootloader/bootloader.bin", "0x8000": "partition_table/partition-table.bin", "0x10000": "makerblocks_bluetooth.bin"}
    for path in files.values():
        (build / path).parent.mkdir(parents=True, exist_ok=True)
        (build / path).write_bytes(path.encode())
    (build / "makerblocks_bluetooth.bin").write_bytes(text)
    (build / "flasher_args.json").write_text(json.dumps({"flash_files": files, "extra_esptool_args": {"chip": chip}}))
    manifests = []
    for board, prefix in (("home", ""), ("sharer", "../home/")):
        path = tmp_path / board / "manifest.json"
        path.parent.mkdir()
        path.write_text(json.dumps({"id": board, "firmware": {"version": "abc", "chip": "esp32", "release": "fw-home-1.0-abc", "images": [
            {"name": "app", "addr": "0x10000", "url": f"{prefix}firmware/abc/micropython.bin"}]}}))
        manifests.append(path)
    return build, manifests


def run(build, manifests):
    return stage_adapter.main(["--build-dir", str(build), "--license", f"X={build / 'flasher_args.json'}", *map(str, manifests)])


def test_both_boards_offer_the_adapter_and_share_its_images(tmp_path):
    build, manifests = make(tmp_path)
    for _ in range(2):  # staging again does not name it twice
        assert run(build, manifests) == 0
    for path in manifests:
        firmware = json.loads(path.read_text())["firmware"]
        assert firmware["version"] == "abc", "the board's own firmware stays"
        [alt] = firmware["alternatives"]
        assert (alt["id"], alt["version"], alt["release"]) == ("bluetooth-adapter", "0.2_bluetooth", "fw-home-0.2_bluetooth")
        assert [(i["name"], i["addr"]) for i in alt["images"]] == [
            ("bootloader", "0x1000"), ("partitionTable", "0x8000"), ("app", "0x10000")]
        for image in alt["images"]:
            assert hashlib.sha256((path.parent / image["url"]).read_bytes()).hexdigest() == image["sha256"]
    folder = tmp_path / "home" / "firmware" / "0.2_bluetooth"
    assert sorted(p.name for p in folder.iterdir()) == [
        "LICENSE-X.txt", "README.md", "bootloader.bin", "firmware.json", "makerblocks_bluetooth.bin", "partition-table.bin"]


def test_the_boards_own_firmware_staged_later_keeps_the_adapter_in_both(tmp_path):
    build, (home, sharer) = make(tmp_path)
    assert run(build, [home, sharer]) == 0
    stage.update_shared_manifest(str(sharer), str(home), json.loads(home.read_text()))
    [alt] = json.loads(sharer.read_text())["firmware"]["alternatives"]
    assert alt["images"][0]["url"] == "../home/firmware/0.2_bluetooth/bootloader.bin"


def test_another_chip_or_an_image_without_a_version_is_refused(tmp_path, capsys):
    build, manifests = make(tmp_path, chip="esp32s3")
    assert run(build, manifests) == 1
    assert "the board has esp32" in capsys.readouterr().err
    (build / "makerblocks_bluetooth.bin").write_bytes(b"no version")
    assert run(build, manifests) == 1
    assert "does not say its version" in capsys.readouterr().err
    assert not (tmp_path / "home" / "firmware").exists()
