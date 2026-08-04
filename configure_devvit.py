from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path
from urllib.parse import urlparse


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--project-dir", required=True, type=Path)
    parser.add_argument("--service-url-file", required=True, type=Path)
    args = parser.parse_args()

    project_dir = args.project_dir.resolve()
    service_url = args.service_url_file.read_text(
        encoding="utf-8"
    ).strip()
    parsed = urlparse(service_url)

    if parsed.scheme != "https" or not parsed.hostname:
        raise SystemExit(
            f"Invalid Cloud Run service URL: {service_url}"
        )

    source_root = Path(__file__).resolve().parent / "devvit-patch"

    for relative_path in [
        Path("src/shared/api.ts"),
        Path("src/server/routes/api.ts"),
        Path("src/client/game.tsx"),
    ]:
        source = source_root / relative_path
        destination = project_dir / relative_path
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)
        print(f"Copied {relative_path}")

    config_path = project_dir / "devvit.json"
    config = json.loads(config_path.read_text(encoding="utf-8"))

    permissions = config.setdefault("permissions", {})
    http_permission = permissions.setdefault("http", {})
    http_permission["enable"] = True
    domains = http_permission.setdefault("domains", [])

    if parsed.hostname not in domains:
        domains.append(parsed.hostname)

    settings = config.setdefault("settings", {})
    global_settings = settings.setdefault("global", {})
    global_settings["praw-api-url"] = {
        "type": "string",
        "label": "PRAW search API URL",
        "helpText": "Cloud Run URL for the external PRAW service.",
    }
    global_settings["praw-api-token"] = {
        "type": "string",
        "label": "PRAW search API token",
        "helpText": "Shared secret used only by the Devvit server.",
        "isSecret": True,
    }

    config_path.write_text(
        json.dumps(config, indent=2) + "\n",
        encoding="utf-8",
    )

    print(f"Updated devvit.json for domain: {parsed.hostname}")
    print("Devvit patch installed.")


if __name__ == "__main__":
    main()
