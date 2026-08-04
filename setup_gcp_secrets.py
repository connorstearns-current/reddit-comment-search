from __future__ import annotations

import argparse
import getpass
import secrets
import subprocess
import tempfile
from pathlib import Path


SECRET_NAMES = {
    "reddit-client-id": "Reddit client ID",
    "reddit-client-secret": "Reddit client secret",
    "reddit-user-agent": "Reddit user agent",
    "reddit-search-api-token": "Devvit-to-Cloud-Run API token",
}


def run(command: list[str], *, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        command,
        check=check,
        text=True,
        capture_output=not check,
    )


def secret_exists(project: str, name: str) -> bool:
    result = run(
        [
            "gcloud",
            "secrets",
            "describe",
            name,
            "--project",
            project,
        ],
        check=False,
    )
    return result.returncode == 0


def create_or_update_secret(project: str, name: str, value: str) -> None:
    if not secret_exists(project, name):
        subprocess.run(
            [
                "gcloud",
                "secrets",
                "create",
                name,
                "--project",
                project,
                "--replication-policy",
                "automatic",
            ],
            check=True,
        )

    with tempfile.NamedTemporaryFile(
        mode="w",
        encoding="utf-8",
        delete=False,
    ) as temporary_file:
        temporary_file.write(value)
        temporary_path = Path(temporary_file.name)

    try:
        subprocess.run(
            [
                "gcloud",
                "secrets",
                "versions",
                "add",
                name,
                "--project",
                project,
                f"--data-file={temporary_path}",
            ],
            check=True,
        )
    finally:
        temporary_path.unlink(missing_ok=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--project", required=True)
    parser.add_argument(
        "--output-token-file",
        required=True,
        type=Path,
    )
    args = parser.parse_args()

    print("\nEnter the legacy Reddit API credentials for your script app.")
    client_id = getpass.getpass("Reddit client ID: ").strip()
    client_secret = getpass.getpass("Reddit client secret: ").strip()

    default_user_agent = (
        "windows:current-comment-scra:v1.0 "
        "(by /u/connor-current)"
    )
    user_agent = input(
        f"Reddit user agent [{default_user_agent}]: "
    ).strip() or default_user_agent

    if not client_id or not client_secret:
        raise SystemExit("Client ID and secret are required.")

    api_token = secrets.token_urlsafe(48)

    values = {
        "reddit-client-id": client_id,
        "reddit-client-secret": client_secret,
        "reddit-user-agent": user_agent,
        "reddit-search-api-token": api_token,
    }

    for name, value in values.items():
        print(f"\nWriting {SECRET_NAMES[name]}...")
        create_or_update_secret(args.project, name, value)

    args.output_token_file.write_text(api_token, encoding="utf-8")
    print(
        "\nSecrets are configured. A temporary copy of the API token "
        f"was written to:\n{args.output_token_file}\n"
        "Delete this file after setting the Devvit secret."
    )


if __name__ == "__main__":
    main()
