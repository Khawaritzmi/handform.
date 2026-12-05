"""Render the studio's preset gestures and assemble their labeled PNGs into one ZIP."""
import argparse
import csv
import io
import json
import os
import struct
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
GESTURES = ("open", "fist", "point", "peace", "thumbs-up", "relaxed")


def render(browser, url, gesture, args, archive):
    # Each gesture starts with a fresh scene and releases its WebGL resources afterward.
    context = browser.new_context(viewport={"width": 1280, "height": 900})
    try:
        page = context.new_page()
        page.on("pageerror", lambda error: print(f"Browser error: {error}", flush=True))
        page.on("console", lambda msg: print(msg.text, flush=True) if msg.type == "error" else None)
        page.set_default_timeout(90_000)
        page.goto(url)
        page.locator("#generate-dataset:enabled").wait_for()
        page.locator(f'[data-preset="{gesture}"]').click()
        page.locator("#generate-dataset").click()
        page.locator("#bulk-start:enabled").wait_for()
        page.locator("#bulk-count").fill(str(args.count))
        page.locator("#bulk-size").select_option(str(args.size))
        page.locator(".bulk-repro summary").click()
        page.locator("#bulk-seed").fill(str(args.seed))
        with page.expect_download(timeout=3_600_000) as download:
            page.locator("#bulk-start").click()
            page.wait_for_function("!window.__bulkExport.busy", timeout=3_600_000)
            if not page.evaluate("window.__bulkExport.manifest?.complete === true"):
                raise RuntimeError(page.locator("#bulk-status").inner_text())
        download.value.save_as(archive)
    finally:
        context.close()


def add_gesture(source, dataset, gesture, args, labels):
    with ZipFile(source) as batch:
        manifest = json.loads(batch.read("manifest.json"))
        records = list(csv.DictReader(io.StringIO(batch.read("labels.csv").decode())))
        files = [row["filename"] for row in records]
        if (manifest["source"]["title"] != gesture or manifest["seed"] != args.seed
                or not manifest["complete"] or manifest["exported"] != args.count
                or len(files) != args.count or len(set(files)) != args.count
                or files != [image["filename"] for image in manifest["images"]]):
            raise ValueError(f"Inconsistent {gesture} export")
        for row in records:
            name = row["filename"]
            png = batch.read(name)
            if (row["gesture"] != gesture or not png.startswith(b"\x89PNG\r\n\x1a\n")
                    or struct.unpack(">II", png[16:24]) != (args.size, args.size)):
                raise ValueError(f"Invalid labeled image {gesture}/{name}")
            row["filename"] = f"{gesture}/{name}"
            dataset.writestr(row["filename"], png, compress_type=ZIP_STORED)
        dataset.writestr(f"{gesture}/manifest.json", batch.read("manifest.json"))
        labels.extend(records)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gesture", choices=("all", *GESTURES), default="all")
    parser.add_argument("--count", type=int, default=10, help="Images per gesture (1–1000)")
    parser.add_argument("--size", type=int, choices=(512, 1024, 1920), default=512)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--output", type=Path, default=Path("handform-dataset.zip"))
    args = parser.parse_args()
    if not 1 <= args.count <= 1000 or not 0 <= args.seed <= 0xffffffff:
        parser.error("Count must be 1–1000 and seed must be 0–4294967295.")
    gestures = GESTURES if args.gesture == "all" else (args.gesture,)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.output.parent) as temp:
        temp = Path(temp)
        # Serve under a repository-style path, just as GitHub Pages does.
        (temp / "site").mkdir()
        (temp / "site/handform").symlink_to(ROOT / "docs", target_is_directory=True)
        handler = partial(SimpleHTTPRequestHandler, directory=temp / "site")
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
            Thread(target=server.serve_forever, daemon=True).start()
            url = f"http://127.0.0.1:{server.server_port}/handform/"
            browser = pw.chromium.launch(channel="chrome", args=[
                "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            ])
            try:
                labels = []
                with ZipFile(temp / "dataset.zip", "w", compression=ZIP_DEFLATED) as dataset:
                    for gesture in gestures:
                        print(f"Rendering {args.count} × {gesture}", flush=True)
                        batch = temp / f"{gesture}.zip"
                        render(browser, url, gesture, args, batch)
                        add_gesture(batch, dataset, gesture, args, labels)
                        batch.unlink()
                    stream = io.StringIO(newline="")
                    writer = csv.DictWriter(stream, fieldnames=list(labels[0]))
                    writer.writeheader()
                    writer.writerows(labels)
                    dataset.writestr("labels.csv", stream.getvalue())
            finally:
                browser.close()
                server.shutdown()
        os.replace(temp / "dataset.zip", args.output)
    print(f"Saved {len(labels)} labeled images to {args.output}")


if __name__ == "__main__":
    main()
