#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = [
#   "azure-storage-blob>=12.27,<13",
#   "huggingface_hub>=2.8,<3",
# ]
# ///
"""Copy Azure speech blobs to a Hugging Face bucket without copying databases."""

import argparse
import hashlib
import os
import sqlite3
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path

from azure.core import MatchConditions
from azure.storage.blob import BlobServiceClient
from huggingface_hub import HfApi, get_token
from huggingface_hub.errors import HfHubHTTPError


@dataclass(frozen=True)
class SourceBlob:
    name: str
    size: int
    etag: str = ""


def read_env_file(path):
    if not path:
        return {}
    values = {}
    with open(path, encoding="utf-8") as source:
        for raw in source:
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.removeprefix("export ").split("=", 1)
            key, value = key.strip(), value.strip()
            if not key.startswith(("AZURE_STORAGE_", "HF_TOKEN")):
                continue
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            else:
                value = value.split(" #", 1)[0].rstrip()
            values[key] = value
    return values


def configured_env(path):
    values = read_env_file(path)
    values.update(os.environ)
    return values


def azure_container(env, account, container):
    account = account or env.get("AZURE_STORAGE_ACCOUNT")
    container = container or env.get("AZURE_STORAGE_CONTAINER") or "tts"
    connection = env.get("AZURE_STORAGE_CONNECTION_STRING")
    if connection:
        client = BlobServiceClient.from_connection_string(connection)
    elif account and env.get("AZURE_STORAGE_KEY"):
        client = BlobServiceClient(
            f"https://{account}.blob.core.windows.net",
            credential=env["AZURE_STORAGE_KEY"],
        )
    else:
        raise ValueError("Set AZURE_STORAGE_CONNECTION_STRING or AZURE_STORAGE_ACCOUNT and AZURE_STORAGE_KEY.")
    return client, client.get_container_client(container), container


def status_code(error):
    response = getattr(error, "response", None)
    return getattr(response, "status_code", None)


def ensure_bucket(api, bucket, public, dry_run):
    try:
        info = api.bucket_info(bucket)
    except HfHubHTTPError as error:
        if status_code(error) != 404:
            raise
        if not dry_run:
            api.create_bucket(bucket, private=not public, exist_ok=True)
        return {}
    if public and info.private and not dry_run:
        api.update_bucket_settings(bucket, private=False)
    return {}


def remote_sizes(api, bucket, prefix, dry_run=False):
    try:
        return {
            item.path: item.size
            for item in api.list_bucket_tree(bucket, prefix=prefix, recursive=True)
            if item.type == "file"
        }
    except HfHubHTTPError as error:
        if status_code(error) == 404 and dry_run:
            return {}
        raise


def source_blobs(container, prefix):
    for blob in container.list_blobs(name_starts_with=prefix, results_per_page=1000):
        if blob.name.startswith("/") or "\\" in blob.name or ".." in blob.name.split("/"):
            raise ValueError(f"Unsafe Azure blob key: {blob.name}")
        yield SourceBlob(blob.name, blob.size, str(blob.etag or ""))


def is_pending(source, remote, force=False):
    return force or remote.get(source.name) != source.size


class State:
    def __init__(self, path):
        self.path = Path(path).expanduser()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(self.path)
        os.chmod(self.path, 0o600)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, size INTEGER NOT NULL, "
            "etag TEXT NOT NULL, sha256 TEXT NOT NULL, uploaded_at TEXT NOT NULL)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS failures (name TEXT PRIMARY KEY, attempts INTEGER NOT NULL, "
            "error TEXT NOT NULL, updated_at TEXT NOT NULL)"
        )
        self.db.commit()

    def done(self, source, sha256):
        self.db.execute(
            "INSERT OR REPLACE INTO files VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
            (source.name, source.size, source.etag, sha256),
        )
        self.db.execute("DELETE FROM failures WHERE name = ?", (source.name,))
        self.db.commit()

    def failed(self, name, error):
        self.db.execute(
            "INSERT INTO failures VALUES (?, 1, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now')) "
            "ON CONFLICT(name) DO UPDATE SET attempts=attempts+1, error=excluded.error, updated_at=excluded.updated_at",
            (name, str(error)[:500]),
        )
        self.db.commit()

    def sample(self, count):
        return self.db.execute(
            "SELECT name, sha256 FROM files ORDER BY uploaded_at, name LIMIT ?", (count,)
        ).fetchall()

    def close(self):
        self.db.close()


def download_blob(container, source, path):
    digest = hashlib.sha256()
    size = 0
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as output:
        options = {"max_concurrency": 1}
        if source.etag:
            options.update(etag=source.etag, match_condition=MatchConditions.IfNotModified)
        downloader = container.get_blob_client(source.name).download_blob(**options)
        for chunk in downloader.chunks():
            output.write(chunk)
            digest.update(chunk)
            size += len(chunk)
    if size != source.size:
        raise ValueError(f"Azure size mismatch: expected {source.size}, got {size}")
    return digest.hexdigest()


def verify_remote(api, bucket, names):
    return {item.path: item.size for item in api.get_bucket_paths_info(bucket, names)}


def file_sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(4 * 1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_sample(api, bucket, state, spool, count):
    if count < 1:
        return 0
    rows = state.sample(count)
    if not rows:
        return 0
    with tempfile.TemporaryDirectory(prefix="readwise-tts-verify-", dir=spool) as temp:
        paths = [(name, Path(temp) / str(index)) for index, (name, _) in enumerate(rows)]
        api.download_bucket_files(bucket, paths, raise_on_missing_files=True)
        for (name, checksum), (_, path) in zip(rows, paths):
            actual = file_sha256(path)
            if actual != checksum:
                raise ValueError(f"Hugging Face checksum mismatch for {name}")
    return len(rows)


def transfer_batch(api, container, bucket, sources, spool, workers, retries, state, download=download_blob):
    with tempfile.TemporaryDirectory(prefix="readwise-tts-", dir=spool) as temp:
        root = Path(temp)
        paths = {source.name: root / str(index) for index, source in enumerate(sources)}
        hashes = {}
        errors = {}

        def fetch(source):
            for attempt in range(retries + 1):
                try:
                    return download(container, source, paths[source.name])
                except Exception:
                    if attempt == retries:
                        raise
                    time.sleep(min(2 ** attempt, 10))

        with ThreadPoolExecutor(max_workers=workers) as executor:
            futures = {executor.submit(fetch, source): source for source in sources}
            for future in as_completed(futures):
                source = futures[future]
                try:
                    hashes[source.name] = future.result()
                except Exception as error:
                    errors[source.name] = error

        pending = [source for source in sources if source.name in hashes]
        if not pending:
            for name, error in errors.items():
                state.failed(name, error)
            return len(sources), 0, len(errors)

        succeeded = set()
        for attempt in range(retries + 1):
            if not pending:
                break
            try:
                api.batch_bucket_files(bucket, add=[(paths[source.name], source.name) for source in pending])
            except Exception as error:
                for source in pending:
                    errors[source.name] = error
            try:
                remote = verify_remote(api, bucket, [source.name for source in pending])
            except Exception as error:
                for source in pending:
                    errors[source.name] = error
                if attempt < retries:
                    time.sleep(min(2 ** attempt, 10))
                    continue
                break
            remaining = []
            for source in pending:
                if remote.get(source.name) != source.size:
                    remaining.append(source)
                    errors[source.name] = ValueError(f"Hugging Face size mismatch: expected {source.size}, got {remote.get(source.name)}")
                    continue
                state.done(source, hashes[source.name])
                succeeded.add(source.name)
                errors.pop(source.name, None)
            pending = remaining
            if pending and attempt < retries:
                time.sleep(min(2 ** attempt, 10))

        for source in pending:
            state.failed(source.name, errors[source.name])
        for name, error in errors.items():
            if name not in hashes:
                state.failed(name, error)
        return len(sources), len(succeeded), len(sources) - len(succeeded)


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bucket", default="huangyingting/readwise-tts")
    parser.add_argument("--container")
    parser.add_argument("--account")
    parser.add_argument("--prefix", default="speech/")
    parser.add_argument("--env-file", help="Optional dotenv file for Azure credentials; never logged.")
    parser.add_argument("--state", default="~/.cache/readwise-hf-tts/transfer.sqlite3")
    parser.add_argument("--spool-dir", default=tempfile.gettempdir())
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--retries", type=int, default=3)
    parser.add_argument("--limit", type=int, default=0, help="Upload at most N pending objects; 0 means all.")
    parser.add_argument("--verify-sample", type=int, default=0, help="Download and SHA-256-check N uploaded objects.")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--public", action="store_true", help="Create or switch the bucket to public; default is private.")
    parser.add_argument("--force", action="store_true", help="Reupload even if the remote size matches.")
    args = parser.parse_args(argv)
    if args.workers < 1 or args.batch_size < 1 or args.retries < 0 or args.limit < 0 or args.verify_sample < 0:
        parser.error("workers and batch-size must be positive; retries, limit and verify-sample cannot be negative")
    if args.prefix.startswith("/") or ".." in args.prefix.split("/"):
        parser.error("prefix must be relative and cannot contain '..'")
    return args


def main(argv=None):
    args = parse_args(argv)
    env = configured_env(args.env_file)
    if not get_token() and not args.dry_run:
        raise ValueError("Hugging Face authentication is missing; run hf auth login or set HF_TOKEN.")
    client, container, container_name = azure_container(env, args.account, args.container)
    api = HfApi(token=get_token())
    ensure_bucket(api, args.bucket, args.public, args.dry_run)
    remote = remote_sizes(api, args.bucket, args.prefix, dry_run=args.dry_run)
    state = None if args.dry_run else State(args.state)
    if not args.dry_run:
        Path(args.spool_dir).mkdir(parents=True, exist_ok=True)
    scanned = pending_count = uploaded = failed = 0
    bytes_seen = bytes_pending = 0
    batch = []
    started = time.monotonic()
    try:
        for source in source_blobs(container, args.prefix):
            if args.limit and pending_count >= args.limit:
                break
            scanned += 1
            bytes_seen += source.size
            if not is_pending(source, remote, args.force):
                continue
            pending_count += 1
            bytes_pending += source.size
            if args.dry_run:
                continue
            batch.append(source)
            if len(batch) >= args.batch_size:
                _, ok, bad = transfer_batch(api, container, args.bucket, batch, args.spool_dir, args.workers, args.retries, state)
                uploaded += ok
                failed += bad
                print(f"uploaded={uploaded} failed={failed} scanned={scanned} elapsed={time.monotonic()-started:.1f}s", flush=True)
                batch.clear()
        if batch and not args.dry_run:
            _, ok, bad = transfer_batch(api, container, args.bucket, batch, args.spool_dir, args.workers, args.retries, state)
            uploaded += ok
            failed += bad
        verified = verify_sample(api, args.bucket, state, args.spool_dir, args.verify_sample) if not args.dry_run else 0
        print(f"container={container_name} bucket={args.bucket} scanned={scanned} bytes={bytes_seen} pending={pending_count} pending_bytes={bytes_pending} uploaded={uploaded} failed={failed} verified={verified} dry_run={args.dry_run}", flush=True)
        return 1 if failed else 0
    finally:
        if state:
            state.close()
        client.close()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, HfHubHTTPError) as error:
        print(f"copy-tts: {error}", file=sys.stderr)
        sys.exit(1)
