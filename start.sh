#!/usr/bin/env bash
# Startet das Prozess-Tool ohne Docker (Linux/macOS).
set -e
cd "$(dirname "$0")"
[ -d .venv ] || python3 -m venv .venv
. .venv/bin/activate
pip install -q -r requirements.txt
exec python app.py
