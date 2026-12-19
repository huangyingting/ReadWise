#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = [
#   "huggingface_hub>=2.8,<3",
#   "psycopg[binary]>=3.2,<4",
# ]
# ///
"""Import provider SQLite snapshots from a private Hugging Face bucket into PostgreSQL."""

import argparse
import hashlib
import json
import os
import re
import sqlite3
import sys
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import psycopg
from huggingface_hub import HfApi, get_token
from huggingface_hub.errors import HfHubHTTPError
from psycopg import sql
from psycopg.types.json import Jsonb


DEFAULT_BUCKET = "huangyingting/readwise-db"
DEFAULT_CACHE = "~/.cache/readwise-hf-db-import"
TABLES = {
    "Article": ("id",),
    "Translation": ("articleId", "targetLang"),
    "MediaAsset": ("storageKey",),
    "ArticleSpeech": ("articleId",),
}
DATE_COLUMNS = {"createdAt", "updatedAt", "publishedAt"}
JSON_COLUMNS = {"qualityFlags", "words"}


@dataclass(frozen=True)
class Snapshot:
    path: str
    size: int
    sha256: str
    xet_hash: str | None = None
    counts: dict | None = None


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bucket", default=DEFAULT_BUCKET, help="Private Hugging Face bucket ID.")
    parser.add_argument("--db", action="append", default=[], help="Provider name or manifest path; repeatable.")
    parser.add_argument("--all-dbs", action="store_true", help="Select all provider databases, not local/fixture snapshots.")
    parser.add_argument("--tts", nargs="?", const="full", choices=("full", "none"), default="none",
                        help="Import MediaAsset and ArticleSpeech; omitted or 'none' skips TTS.")
    parser.add_argument("--dry-run", action="store_true", help="List selected snapshots without downloading or writing PostgreSQL.")
    parser.add_argument("--cache-dir", default=DEFAULT_CACHE, help="Directory for verified downloads.")
    parser.add_argument("--local-dir", help="Use an already downloaded snapshot tree and manifest.json instead of Hugging Face.")
    parser.add_argument("--batch-size", type=int, default=100, help="Rows per PostgreSQL upsert (default: 100).")
    args = parser.parse_args(argv)
    if not args.db and not args.all_dbs:
        parser.error("select at least one --db or use --all-dbs")
    if args.db and args.all_dbs:
        parser.error("--db and --all-dbs cannot be combined")
    if args.batch_size < 1 or args.batch_size > 10000:
        parser.error("--batch-size must be between 1 and 10000")
    if args.bucket.startswith("/") or ".." in args.bucket.split("/") or len(args.bucket.split("/")) != 2:
        parser.error("--bucket must be namespace/bucket")
    return args


def safe_path(value):
    if not isinstance(value, str) or not value or "\\" in value or value.startswith("/"):
        raise ValueError("Invalid snapshot path in manifest.")
    path = PurePosixPath(value)
    if ".." in path.parts or path.suffix != ".db" or path.as_posix() != value:
        raise ValueError("Invalid snapshot path in manifest.")
    return path


def parse_manifest(data):
    if not isinstance(data, dict) or not isinstance(data.get("files"), list):
        raise ValueError("Invalid Hugging Face database manifest.")
    if data.get("private") is not True:
        raise ValueError("Database snapshots must come from a private bucket.")
    result = {}
    for item in data["files"]:
        if not isinstance(item, dict):
            raise ValueError("Invalid snapshot entry in manifest.")
        path = item.get("path")
        safe_path(path)
        size = item.get("remote_size", item.get("size"))
        digest = item.get("sha256")
        xet_hash = item.get("xet_hash")
        if path in result or type(size) is not int or size <= 0:
            raise ValueError(f"Duplicate or invalid snapshot entry: {path}")
        if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError(f"Invalid SHA-256 for snapshot: {path}")
        if xet_hash is not None and (not isinstance(xet_hash, str) or not re.fullmatch(r"[0-9a-f]{64}", xet_hash)):
            raise ValueError(f"Invalid Xet hash for snapshot: {path}")
        if item.get("encrypted"):
            raise ValueError(f"Encrypted snapshots are not supported: {path}")
        counts = item.get("row_counts")
        if counts is not None and not isinstance(counts, dict):
            raise ValueError(f"Invalid row counts for snapshot: {path}")
        result[path] = Snapshot(path, size, digest, xet_hash, counts)
    if not result:
        raise ValueError("Database manifest contains no snapshots.")
    return result


def select_snapshots(entries, names, all_dbs):
    if all_dbs:
        selected = [entry for path, entry in entries.items() if path.startswith("provider-dbs/")]
        if not selected:
            raise ValueError("No provider databases found in manifest.")
        return sorted(selected, key=lambda entry: entry.path)
    selected = []
    for name in names:
        if name.endswith(".db"):
            name = name[:-3]
        if name.startswith("provider-dbs/") or name.startswith("local/") or name.startswith("fixtures/"):
            key = name + ".db"
            matches = [entry for path, entry in entries.items() if path == key]
        else:
            matches = [entry for path, entry in entries.items() if PurePosixPath(path).stem == name]
        if len(matches) != 1:
            raise ValueError(f"Unknown or ambiguous database: {name}")
        if matches[0] not in selected:
            selected.append(matches[0])
    return selected


def read_manifest(api, bucket, local_dir):
    if local_dir:
        path = Path(local_dir).expanduser() / "manifest.json"
        with path.open(encoding="utf-8") as source:
            return parse_manifest(json.load(source))
    info = api.bucket_info(bucket)
    if info.private is not True:
        raise ValueError(f"Refusing non-private database bucket: {bucket}")
    with tempfile.TemporaryDirectory(prefix="readwise-db-manifest-") as temp:
        path = Path(temp) / "manifest.json"
        api.download_bucket_files(bucket, [("manifest.json", path)], raise_on_missing_files=True)
        with path.open(encoding="utf-8") as source:
            data = json.load(source)
    if isinstance(data, dict) and data.get("bucket") and data["bucket"] != bucket:
        raise ValueError("Manifest belongs to a different bucket.")
    return parse_manifest(data)


def file_sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(4 * 1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def cache_path(cache, entry):
    root = Path(cache).expanduser().resolve()
    target = root / safe_path(entry.path)
    if not target.resolve().is_relative_to(root):
        raise ValueError("Snapshot path escapes the cache directory.")
    return target


def snapshot_file(api, bucket, entry, cache, local_dir):
    if local_dir:
        root = Path(local_dir).expanduser().resolve()
        path = root / safe_path(entry.path)
        if not path.resolve().is_relative_to(root):
            raise ValueError("Snapshot path escapes the local directory.")
        if not path.is_file() or path.stat().st_size != entry.size or file_sha256(path) != entry.sha256:
            raise ValueError(f"Local snapshot size/SHA-256 mismatch: {entry.path}")
        return path
    if entry.xet_hash:
        remote = list(api.get_bucket_paths_info(bucket, [entry.path]))
        if len(remote) != 1 or remote[0].path != entry.path or remote[0].size != entry.size or remote[0].xet_hash != entry.xet_hash:
            raise ValueError(f"Hugging Face snapshot differs from manifest: {entry.path}")
    path = cache_path(cache, entry)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.is_file() and path.stat().st_size == entry.size and file_sha256(path) == entry.sha256:
        return path
    temporary = path.with_name(path.name + ".part")
    if temporary.exists():
        temporary.unlink()
    try:
        api.download_bucket_files(bucket, [(entry.path, temporary)], raise_on_missing_files=True)
        if not temporary.is_file() or temporary.stat().st_size != entry.size or file_sha256(temporary) != entry.sha256:
            raise ValueError(f"Downloaded snapshot size/SHA-256 mismatch: {entry.path}")
        temporary.chmod(0o600)
        temporary.replace(path)
    finally:
        if temporary.exists():
            temporary.unlink()
    return path


def pg_timestamp(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, (int, float)) or isinstance(value, str) and re.fullmatch(r"-?\d+(?:\.\d+)?", value):
        numeric = float(value)
        magnitude = abs(numeric)
        if magnitude >= 1e14:
            numeric /= 1_000_000
        elif magnitude >= 1e11:
            numeric /= 1_000
        parsed = datetime.fromtimestamp(numeric, timezone.utc)
    elif isinstance(value, str):
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    else:
        raise ValueError("Unsupported SQLite timestamp type.")
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def pg_value(column, value, data_type):
    if value is None:
        return None
    if data_type in ("timestamp without time zone", "timestamp with time zone") or column in DATE_COLUMNS:
        parsed = pg_timestamp(value)
        return parsed.replace(tzinfo=None) if data_type == "timestamp without time zone" else parsed
    if data_type == "jsonb" or column in JSON_COLUMNS:
        if isinstance(value, (bytes, bytearray)):
            value = value.decode("utf-8")
        if isinstance(value, str):
            value = json.loads(value)
        return Jsonb(value)
    if data_type == "boolean":
        if value in (0, 1, False, True):
            return bool(value)
        raise ValueError(f"Invalid SQLite boolean: {column}")
    return value


def target_columns(cursor, table):
    cursor.execute(
        "SELECT column_name, data_type, is_nullable, column_default "
        "FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=%s",
        (table,),
    )
    result = {row[0]: (row[1], row[2], row[3]) for row in cursor.fetchall()}
    if not result:
        raise ValueError(f"PostgreSQL table missing: {table}; run Prisma migrations first.")
    return result


def source_columns(db, table):
    exists = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
    return [row[1] for row in db.execute(f'PRAGMA table_info("{table}")')] if exists else []


def upsert_sql(table, columns):
    keys = TABLES[table]
    if not all(key in columns for key in keys) or "id" not in columns:
        raise ValueError(f"Source table is missing import keys: {table}")
    assignments = [column for column in columns if column not in keys and column != "id"]
    insert = sql.SQL("INSERT INTO {} ({}) VALUES ({}) ON CONFLICT ({})").format(
        sql.Identifier(table),
        sql.SQL(", ").join(map(sql.Identifier, columns)),
        sql.SQL(", ").join(sql.Placeholder() for _ in columns),
        sql.SQL(", ").join(map(sql.Identifier, keys)),
    )
    if not assignments:
        return insert + sql.SQL(" DO NOTHING")
    return insert + sql.SQL(" DO UPDATE SET {}").format(
        sql.SQL(", ").join(sql.SQL("{} = EXCLUDED.{}").format(sql.Identifier(column), sql.Identifier(column)) for column in assignments)
    )


def validate_source(db, tts):
    if [row[0] for row in db.execute("PRAGMA quick_check")] != ["ok"]:
        raise ValueError("SQLite quick_check failed.")
    if db.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("SQLite snapshot contains foreign-key violations.")
    if "ownerId" in source_columns(db, "Article"):
        if db.execute('SELECT 1 FROM "Article" WHERE "ownerId" IS NOT NULL OR "visibility" != ? LIMIT 1', ("PUBLIC",)).fetchone():
            raise ValueError("Refusing private or user-owned Article rows in a provider import.")
    if "organizationId" in source_columns(db, "Article"):
        if db.execute('SELECT 1 FROM "Article" WHERE "organizationId" IS NOT NULL LIMIT 1').fetchone():
            raise ValueError("Refusing tenant-owned Article rows in a provider import.")
    if "Translation" in {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}:
        if db.execute('SELECT 1 FROM "Translation" t LEFT JOIN "Article" a ON a.id=t.articleId WHERE a.id IS NULL LIMIT 1').fetchone():
            raise ValueError("Translation rows reference missing articles.")
    if tts:
        for table, reference in (("MediaAsset", "articleId"), ("ArticleSpeech", "articleId")):
            if table not in {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}:
                continue
            if db.execute(f'SELECT 1 FROM "{table}" t LEFT JOIN "Article" a ON a.id=t."{reference}" WHERE t."{reference}" IS NOT NULL AND a.id IS NULL LIMIT 1').fetchone():
                raise ValueError(f"{table} rows reference missing articles.")
        if "ArticleSpeech" in {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}:
            if db.execute('SELECT 1 FROM "ArticleSpeech" s LEFT JOIN "MediaAsset" m ON m.id=s.mediaAssetId WHERE s.mediaAssetId IS NOT NULL AND m.id IS NULL LIMIT 1').fetchone():
                raise ValueError("ArticleSpeech rows reference missing media.")


def import_table(db, cursor, table, batch_size):
    source = source_columns(db, table)
    if not source:
        return 0
    target = target_columns(cursor, table)
    columns = [column for column in source if column in target]
    missing = [column for column, (_, nullable, default) in target.items() if nullable == "NO" and default is None and column not in columns]
    if missing:
        raise ValueError(f"Missing required PostgreSQL columns in {table}: {', '.join(sorted(missing))}")
    statement = upsert_sql(table, columns)
    query = 'SELECT ' + ", ".join(f'"{column}"' for column in columns) + f' FROM "{table}"'
    if table == "MediaAsset":
        query += ' WHERE "kind" = \'speech\''
    query += ' ORDER BY "id"'
    batch = []
    count = 0
    for row in db.execute(query):
        batch.append(tuple(pg_value(column, value, target[column][0]) for column, value in zip(columns, row)))
        if len(batch) == batch_size:
            cursor.executemany(statement, batch)
            count += len(batch)
            batch.clear()
    if batch:
        cursor.executemany(statement, batch)
        count += len(batch)
    return count


def import_snapshot(connection, path, tts, batch_size):
    db = sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True)
    try:
        validate_source(db, tts)
        with connection.transaction():
            with connection.cursor() as cursor:
                result = {}
                for table in TABLES:
                    if table in ("MediaAsset", "ArticleSpeech") and not tts:
                        continue
                    result[table] = import_table(db, cursor, table, batch_size)
                return result
    finally:
        db.close()


def database_url():
    url = os.environ.get("DATABASE_URL")
    if not url or not url.startswith(("postgresql://", "postgres://")):
        raise ValueError("Set DATABASE_URL to PostgreSQL; SQLite is not an import target.")
    return url


def postgres_settings(url):
    parsed = urlsplit(url)
    query = parse_qsl(parsed.query, keep_blank_values=True)
    schema = None
    libpq = []
    for key, value in query:
        if key == "schema":
            if not re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]*", value):
                raise ValueError("Invalid PostgreSQL schema name.")
            schema = value
        elif key not in {"uselibpqcompat", "connection_limit", "pool_timeout", "pgbouncer"}:
            libpq.append((key, value))
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(libpq), parsed.fragment)), schema


def connect_postgres(url):
    connection_url, schema = postgres_settings(url)
    connection = psycopg.connect(connection_url)
    try:
        with connection.cursor() as cursor:
            cursor.execute("SET TIME ZONE 'UTC'")
            if schema:
                cursor.execute(sql.SQL("SET search_path TO {}").format(sql.Identifier(schema)))
        connection.commit()
    except BaseException:
        connection.close()
        raise
    return connection


def safe_error(error):
    if isinstance(error, psycopg.Error):
        diagnostic = getattr(error, "diag", None)
        message = getattr(diagnostic, "message_primary", None)
        constraint = getattr(diagnostic, "constraint_name", None)
        return f"{type(error).__name__}: {message or 'PostgreSQL operation failed'}" + (f" (constraint: {constraint})" if constraint else "")
    return str(error)


def main(argv=None):
    args = parse_args(argv)
    if args.local_dir:
        api = None
    else:
        if not get_token():
            raise ValueError("Hugging Face authentication is missing; run hf auth login or set HF_TOKEN.")
        api = HfApi()
    entries = read_manifest(api, args.bucket, args.local_dir)
    selected = select_snapshots(entries, args.db, args.all_dbs)
    if args.dry_run:
        for entry in selected:
            print(f"{entry.path}: bytes={entry.size} rows={json.dumps(entry.counts or {}, sort_keys=True)} tts={args.tts}", flush=True)
        return 0
    url = database_url()
    with connect_postgres(url) as connection:
        for entry in selected:
            path = snapshot_file(api, args.bucket, entry, args.cache_dir, args.local_dir)
            result = import_snapshot(connection, path, args.tts == "full", args.batch_size)
            print(f"{entry.path}: {json.dumps(result, sort_keys=True)}", flush=True)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, sqlite3.Error, psycopg.Error, HfHubHTTPError) as error:
        print(f"import-provider-databases: {safe_error(error)}", file=sys.stderr)
        sys.exit(1)
