"""Native desktop entry point. Keep the archive and preferences outside the bundle."""

import argparse
import multiprocessing
import sys
import threading
import traceback
from pathlib import Path


def main():
    import webview
    from waitress.server import create_server
    import benten

    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--library")
    group.add_argument("--choose-library", action="store_true")
    args = parser.parse_args()
    if args.library:
        benten.init(args.library)
    else:
        benten.open_library(benten.library_preference(), choose=args.choose_library)

    server = create_server(
        benten.get_wsgi_application(),
        host="127.0.0.1",
        port=0,
        threads=8,
        max_request_body_size=26000000,
    )
    benten.host = f"127.0.0.1:{server.effective_port}"
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        webview.settings["ALLOW_DOWNLOADS"] = True
        webview.create_window(
            "BENTEN-1221",
            f"http://{benten.host}/",
            width=1180,
            height=800,
            min_size=(640, 480),
            confirm_close=True,
            localization={
                "global.quitConfirmation": "Quit BENTEN? Wait for Saved and any image uploads before quitting."
            },
        )
        webview.start(gui="edgechromium" if sys.platform == "win32" else None)
    finally:
        server.task_dispatcher.shutdown()
        server.trigger.pull_trigger(server.close)
        thread.join(timeout=1)


if __name__ == "__main__":
    multiprocessing.freeze_support()
    try:
        main()
    except Exception:
        log = Path.home() / "BENTEN-startup.log"
        log.write_text(traceback.format_exc(), encoding="utf-8")
        if sys.platform == "darwin":
            import subprocess
            subprocess.run(["/usr/bin/osascript", "-e", 'display alert "BENTEN could not start" message "See BENTEN-startup.log in your home folder."'])
        elif sys.platform == "win32":
            import ctypes
            ctypes.windll.user32.MessageBoxW(None, f"See {log}", "BENTEN could not start", 16)
        raise
