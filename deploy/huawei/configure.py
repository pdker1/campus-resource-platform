"""Create one local, private configuration per target. No cloud credentials needed."""
import argparse
import os
from pathlib import Path
import secrets

BASE = Path.home() / ".local" / "state" / "campus"
TARGETS = {"test": 18081, "production": 28081}


def configure(target, base=None):
    directory = (base or BASE) / target
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    if directory.is_symlink() or directory.stat().st_uid != os.getuid():
        raise SystemExit("Expected a private deployment directory owned by this user")
    directory.chmod(0o700)
    config = directory / "service.env"
    values = {"CAMPUS_ENV": target, "WEB_PORT": TARGETS[target],
              "ADMIN_LOGIN": "campus_admin"}
    for field in ("MYSQL_ROOT_PASSWORD", "M1_PASSWORD", "WORKFLOW_PASSWORD",
                  "CACHE_PASSWORD", "SERVICE_TOKEN", "ADMIN_PASSWORD"):
        values[field] = "A9" + secrets.token_hex(23)
    # Exclusive creation prevents a rerun from silently changing database credentials.
    try:
        fd = os.open(config, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        raise SystemExit(f"Existing configuration preserved at {config}")
    with os.fdopen(fd, "w") as out:
        for key, value in values.items():
            out.write(f"{key}={value}\n")
    print(f"Created {config} (0600). Keep a private backup.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("environment", choices=TARGETS)
    configure(parser.parse_args().environment)
