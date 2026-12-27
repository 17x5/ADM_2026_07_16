"""Neue Version des Cockpits vorbereiten.

1. Sicherung: die bisher veröffentlichte Version (git HEAD) als EINE lauffähige Datei nach backup/index_<Zeit>.html
   Zurück geht es, indem man diese Datei als index.html ins Hauptverzeichnis kopiert.
2. Setzt Datum und Zeit in index.html und bei allen eingebundenen Dateien (?v=…).
3. Behält die letzten 5 Sicherungen, ältere stehen im Git-Verlauf.
Start im Hauptverzeichnis: python3 scripts/release.py
"""
import re
import subprocess
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

KEEP = 5


def bundle(read) -> str:
    """Setzt CSS und JS wieder in die Seite ein. read(pfad) liefert den Inhalt einer Datei."""
    html = read("index.html")
    html = re.sub(r'<link rel="stylesheet" href="(css/[^"?]+)[^"]*">', lambda m: f"<style>\n{read(m[1])}</style>", html)
    return re.sub(r'<script src="(js/[^"?]+)[^>]*></script>', lambda m: f"<script>\n{read(m[1])}</script>", html)


def published(path: str) -> str:
    return subprocess.run(["git", "show", f"HEAD:{path}"], capture_output=True, check=True).stdout.decode("utf-8")


def stamp(html: str, now: datetime) -> str:
    html = re.sub(r'APP_VERSION = "[^"]*"', f'APP_VERSION = "{now:%Y-%m-%d | %H:%M}"', html)
    return re.sub(r'((?:css|js)/[\w-]+\.(?:css|js))\?v=[^"]*', rf"\g<1>?v={now:%Y-%m-%d_%H%M}", html)


def main() -> None:
    now = datetime.now(ZoneInfo("Europe/Zurich"))
    backup = Path("backup") / f"index_{now:%Y-%m-%d_%H%M}.html"
    backup.write_text(bundle(published), encoding="utf-8")
    page = Path("index.html")
    page.write_text(stamp(page.read_text(encoding="utf-8"), now), encoding="utf-8")
    for old in sorted(Path("backup").glob("index_*.html"))[:-KEEP]:
        old.unlink()
    print(f"Version {now:%Y-%m-%d | %H:%M}, Sicherung {backup}")


if __name__ == "__main__":
    main()
