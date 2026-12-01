#!/usr/bin/env python3
"""Create a consistent SQLite or PostgreSQL backup from DATABASE_URL."""

import os
import shutil
import sqlite3
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy.engine import make_url


ROOT = Path(__file__).resolve().parents[1]
DATABASE_URL = os.environ.get("DATABASE_URL", "sqlite:///./api/limpiaya.db")
BACKUP_DIR = Path(os.environ.get("BACKUP_DIR", ROOT / "backups")).resolve()
RETENTION_DAYS = int(os.environ.get("BACKUP_RETENTION_DAYS", "30"))


def backup_sqlite(url, destination: Path) -> None:
    source_path = Path(url.database)
    if not source_path.is_absolute():
        source_path = (Path.cwd() / source_path).resolve()
    if not source_path.is_file():
        raise FileNotFoundError(f"No se encuentra la base SQLite: {source_path}")
    with sqlite3.connect(f"file:{source_path}?mode=ro", uri=True) as source:
        with sqlite3.connect(destination) as target:
            source.backup(target)


def backup_postgres(url, destination: Path) -> None:
    if shutil.which("pg_dump") is None:
        raise RuntimeError("Instala pg_dump (cliente de PostgreSQL) para respaldar esta base")
    environment = os.environ.copy()
    if url.password:
        environment["PGPASSWORD"] = url.password
    if url.query.get("sslmode"):
        environment["PGSSLMODE"] = str(url.query["sslmode"])
    command = ["pg_dump", "--no-password", "--format=custom", "--no-owner", "--no-acl", "--file", str(destination)]
    if url.host:
        command.extend(["--host", url.host])
    if url.port:
        command.extend(["--port", str(url.port)])
    if url.username:
        command.extend(["--username", url.username])
    command.append(url.database)
    subprocess.run(command, check=True, env=environment)


def main() -> None:
    BACKUP_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(BACKUP_DIR, 0o700)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    url = make_url(DATABASE_URL)
    extension = ".sqlite3" if url.get_backend_name() == "sqlite" else ".dump"
    final = BACKUP_DIR / f"limpiaya-{stamp}{extension}"
    temporary = final.with_suffix(final.suffix + ".partial")
    try:
        if url.get_backend_name() == "sqlite":
            backup_sqlite(url, temporary)
        elif url.get_backend_name() == "postgresql":
            backup_postgres(url, temporary)
        else:
            raise RuntimeError(f"Tipo de base de datos no soportado: {url.get_backend_name()}")
        os.chmod(temporary, 0o600)
        temporary.replace(final)
    finally:
        temporary.unlink(missing_ok=True)

    cutoff = datetime.now(timezone.utc) - timedelta(days=RETENTION_DAYS)
    for old_backup in BACKUP_DIR.glob("limpiaya-*"):
        if old_backup.is_file() and datetime.fromtimestamp(old_backup.stat().st_mtime, timezone.utc) < cutoff:
            old_backup.unlink()
    print(f"Respaldo creado: {final}")


if __name__ == "__main__":
    main()
