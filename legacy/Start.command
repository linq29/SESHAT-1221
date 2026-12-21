#!/bin/bash
set -e
cd "$(dirname "$0")"
if [ -d dist/BENTEN.app ]; then exec open "$PWD/dist/BENTEN.app"; fi
if [ ! -f .venv/bin/python ]; then python3 -m venv .venv; fi
if [ ! -f .venv/ready ] || ! .venv/bin/python -c "import webview" 2>/dev/null; then
 .venv/bin/python -m pip install -r requirements.txt
 touch .venv/ready
fi
exec .venv/bin/python desktop.py
