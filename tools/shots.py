#!/usr/bin/env python3
"""Render Emberlight's four deterministic 1280x800 screenshots with Playwright.

Serves game/ on a free localhost port from a background thread, opens headless
Chromium, visits each shot URL, waits for the synchronous first frame, and saves
JPEG quality 82 into screenshots/.
"""

from __future__ import annotations

import functools
import http.server
import os
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
GAME_DIR = ROOT / "game"
SHOTS_DIR = ROOT / "screenshots"

SHOTS = [
    ("play", 7, "1-play.jpg"),
    ("hard", 11, "2-hard.jpg"),
    ("start", 7, "3-start.jpg"),
    ("win", 7, "4-win.jpg"),
]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    """Serve files without spamming stdout on every request."""

    def log_message(self, fmt: str, *args: object) -> None:  # noqa: D401
        pass


def serve(directory: Path) -> tuple[http.server.ThreadingHTTPServer, threading.Thread]:
    handler = functools.partial(QuietHandler, directory=str(directory))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, thread


def main() -> None:
    SHOTS_DIR.mkdir(parents=True, exist_ok=True)
    server, thread = serve(GAME_DIR)
    port = server.server_address[1]
    base = f"http://127.0.0.1:{port}/index.html"

    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=True, args=["--no-sandbox"])
            page = browser.new_page(viewport={"width": 1280, "height": 800}, device_scale_factor=1)
            for mode, seed, filename in SHOTS:
                page.goto(f"{base}?shot={mode}&seed={seed}", wait_until="networkidle")
                page.wait_for_timeout(600)
                path = SHOTS_DIR / filename
                page.screenshot(path=str(path), type="jpeg", quality=82)
                size = os.path.getsize(path)
                print(f"{filename}: {size} bytes ({size / 1024:.1f} KiB)")
                if size > 262144:
                    print(f"  WARNING: {filename} exceeds 262144 bytes; lower JPEG quality.")
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


if __name__ == "__main__":
    main()
