import contextlib
import hashlib
import io
import json
import os
import sqlite3
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import psycopg
from psycopg import sql

from import_provider_databases import (
    DEFAULT_BUCKET,
    Snapshot,
    import_snapshot,
    main,
    parse_args,
    parse_manifest,
    pg_timestamp,
    pg_value,
    postgres_settings,
    select_snapshots,
    snapshot_file,
    validate_source,
)


def snapshot(path, contents):
    return {"path": path, "size": len(contents), "sha256": hashlib.sha256(contents).hexdigest(), "row_counts": {"Article": 1}}


class FakeBucket:
    def __init__(self, manifest, files):
        self.manifest = manifest
        self.files = files
        self.downloads = []

    def bucket_info(self, bucket):
        assert bucket == DEFAULT_BUCKET
        return SimpleNamespace(private=True)

    def download_bucket_files(self, bucket, paths, raise_on_missing_files):
        assert bucket == DEFAULT_BUCKET and raise_on_missing_files
        for remote, local in paths:
            self.downloads.append(remote)
            Path(local).parent.mkdir(parents=True, exist_ok=True)
            Path(local).write_bytes(self.files[remote])

    def get_bucket_paths_info(self, bucket, names):
        return [SimpleNamespace(path=name, size=len(self.files[name]), xet_hash=None) for name in names]


def sqlite_fixture(path):
    with sqlite3.connect(path) as db:
        db.executescript("""
            CREATE TABLE "Article" ("id" TEXT PRIMARY KEY, "title" TEXT NOT NULL, "content" TEXT NOT NULL,
              "visibility" TEXT NOT NULL DEFAULT 'PUBLIC', "ownerId" TEXT, "organizationId" TEXT,
              "createdAt" DATETIME NOT NULL, "updatedAt" DATETIME NOT NULL, "qualityFlags" JSONB NOT NULL DEFAULT '[]');
            CREATE TABLE "Translation" ("id" TEXT PRIMARY KEY, "articleId" TEXT NOT NULL, "targetLang" TEXT NOT NULL,
              "content" TEXT NOT NULL, "createdAt" DATETIME NOT NULL, "updatedAt" DATETIME NOT NULL,
              UNIQUE("articleId","targetLang"), FOREIGN KEY("articleId") REFERENCES "Article"("id"));
            CREATE TABLE "MediaAsset" ("id" TEXT PRIMARY KEY, "storageKey" TEXT NOT NULL UNIQUE, "kind" TEXT NOT NULL,
              "mimeType" TEXT NOT NULL, "articleId" TEXT, "createdAt" DATETIME NOT NULL, "updatedAt" DATETIME NOT NULL,
              FOREIGN KEY("articleId") REFERENCES "Article"("id"));
            CREATE TABLE "ArticleSpeech" ("id" TEXT PRIMARY KEY, "articleId" TEXT NOT NULL UNIQUE, "mediaAssetId" TEXT UNIQUE,
              "words" JSONB NOT NULL, "createdAt" DATETIME NOT NULL, "updatedAt" DATETIME NOT NULL,
              FOREIGN KEY("articleId") REFERENCES "Article"("id"), FOREIGN KEY("mediaAssetId") REFERENCES "MediaAsset"("id"));
            INSERT INTO "Article" VALUES ('article-1','Title','Body','PUBLIC',NULL,NULL,'2026-01-01 00:00:00','2026-01-01 00:00:00','[]');
            INSERT INTO "Translation" VALUES ('translation-1','article-1','zh','Translated',1767225600000,1767225600000);
            INSERT INTO "MediaAsset" VALUES ('media-1','speech/1.mp3','speech','audio/mpeg','article-1','2026-01-01 00:00:00','2026-01-01 00:00:00');
            INSERT INTO "MediaAsset" VALUES ('media-2','other/1.png','image','image/png','article-1','2026-01-01 00:00:00','2026-01-01 00:00:00');
            INSERT INTO "ArticleSpeech" VALUES ('speech-1','article-1','media-1','{"v":2,"words":[]}','2026-01-01 00:00:00','2026-01-01 00:00:00');
        """)


class ImportProviderTests(unittest.TestCase):
    def test_defaults_skip_tts_and_require_database_selection(self):
        self.assertEqual(parse_args(["--db", "atlas"]).tts, "none")
        self.assertEqual(parse_args(["--db", "atlas", "--tts"]).tts, "full")
        self.assertEqual(parse_args(["--db", "atlas", "--tts=none"]).tts, "none")
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            parse_args([])

    def test_manifest_selection_and_path_validation(self):
        manifest = {"private": True, "files": [snapshot("provider-dbs/atlas.db", b"a"), snapshot("local/dev.db", b"b")]}
        entries = parse_manifest(manifest)
        self.assertEqual([x.path for x in select_snapshots(entries, [], True)], ["provider-dbs/atlas.db"])
        self.assertEqual([x.path for x in select_snapshots(entries, ["atlas", "local/dev"], False)],
                         ["provider-dbs/atlas.db", "local/dev.db"])
        with self.assertRaisesRegex(ValueError, "Invalid snapshot path"):
            parse_manifest({"private": True, "files": [snapshot("../escape.db", b"x")]})
        with self.assertRaisesRegex(ValueError, "Encrypted"):
            parse_manifest({"private": True, "files": [{**snapshot("provider-dbs/atlas.db", b"x"), "encrypted": True}]})

    def test_download_verifies_sha256_and_reuses_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = "provider-dbs/atlas.db"
            data = b"verified data"
            api = FakeBucket({}, {path: data})
            entry = Snapshot(path, len(data), hashlib.sha256(data).hexdigest())
            first = snapshot_file(api, DEFAULT_BUCKET, entry, tmp, None)
            second = snapshot_file(api, DEFAULT_BUCKET, entry, tmp, None)
            self.assertEqual(first, second)
            self.assertEqual(api.downloads, [path])
            bad = Snapshot(path, len(data), "0" * 64)
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                snapshot_file(api, DEFAULT_BUCKET, bad, tmp, None)

    def test_timestamp_and_json_conversions(self):
        expected = datetime(2026, 1, 1, tzinfo=timezone.utc)
        self.assertEqual(pg_timestamp("2026-01-01 00:00:00"), expected)
        self.assertEqual(pg_timestamp("2026-01-01T02:00:00+02:00"), expected)
        self.assertEqual(pg_timestamp(1767225600000), expected)
        self.assertEqual(pg_timestamp("1767225600"), expected)
        self.assertEqual(pg_value("qualityFlags", "[]", "jsonb").obj, [])
        self.assertEqual(pg_value("words", '{"v":2}', "jsonb").obj, {"v": 2})
        self.assertEqual(pg_value("enabled", 1, "boolean"), True)

    def test_prisma_query_options_do_not_reach_libpq(self):
        self.assertEqual(postgres_settings("postgresql://u:p@host/db?schema=public&uselibpqcompat=true&sslmode=require&connection_limit=5"),
                         ("postgresql://u:p@host/db?sslmode=require", "public"))

    def test_dry_run_needs_no_database_and_never_downloads_snapshots(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data = b"fixture"
            (root / "provider-dbs").mkdir()
            (root / "provider-dbs/atlas.db").write_bytes(data)
            (root / "manifest.json").write_text(json.dumps({"private": True, "files": [snapshot("provider-dbs/atlas.db", data)]}))
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(main(["--db", "atlas", "--local-dir", tmp, "--dry-run"]), 0)
            self.assertIn("tts=none", output.getvalue())
            self.assertIn("provider-dbs/atlas.db", output.getvalue())

    def test_private_source_and_orphan_tts_fail_explicitly(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture.db"
            sqlite_fixture(path)
            with sqlite3.connect(path) as db:
                db.execute("UPDATE Article SET visibility='PRIVATE'")
            with sqlite3.connect(path) as db, self.assertRaisesRegex(ValueError, "private"):
                validate_source(db, False)
            with sqlite3.connect(path) as db:
                db.execute("UPDATE Article SET visibility='PUBLIC'")
                db.execute("DELETE FROM MediaAsset WHERE id='media-1'")
            with sqlite3.connect(path) as db, self.assertRaisesRegex(ValueError, "foreign-key"):
                validate_source(db, True)

    @unittest.skipUnless(os.environ.get("READWISE_IMPORT_TEST_DATABASE") == "1", "requires disposable PostgreSQL")
    def test_postgres_import_skips_tts_by_default_then_imports_and_retries(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture.db"
            sqlite_fixture(path)
            with psycopg.connect("") as admin:
                admin.execute("CREATE SCHEMA IF NOT EXISTS import_fixture")
                admin.execute("DROP SCHEMA IF EXISTS import_fixture CASCADE")
                admin.execute("CREATE SCHEMA import_fixture")
                admin.execute("SET search_path TO import_fixture")
                admin.execute("""
                    CREATE TABLE "Article" ("id" TEXT PRIMARY KEY, "title" TEXT NOT NULL, "content" TEXT NOT NULL,
                      "visibility" TEXT NOT NULL DEFAULT 'PUBLIC', "ownerId" TEXT, "organizationId" TEXT,
                      "createdAt" TIMESTAMP NOT NULL, "updatedAt" TIMESTAMP NOT NULL, "qualityFlags" JSONB NOT NULL DEFAULT '[]');
                    CREATE TABLE "Translation" ("id" TEXT PRIMARY KEY, "articleId" TEXT NOT NULL REFERENCES "Article"("id"),
                      "targetLang" TEXT NOT NULL, "content" TEXT NOT NULL, "createdAt" TIMESTAMP NOT NULL, "updatedAt" TIMESTAMP NOT NULL,
                      UNIQUE("articleId","targetLang"));
                    CREATE TABLE "MediaAsset" ("id" TEXT PRIMARY KEY, "storageKey" TEXT NOT NULL UNIQUE, "kind" TEXT NOT NULL,
                      "mimeType" TEXT NOT NULL, "articleId" TEXT REFERENCES "Article"("id"), "createdAt" TIMESTAMP NOT NULL, "updatedAt" TIMESTAMP NOT NULL);
                    CREATE TABLE "ArticleSpeech" ("id" TEXT PRIMARY KEY, "articleId" TEXT NOT NULL UNIQUE REFERENCES "Article"("id"),
                      "mediaAssetId" TEXT UNIQUE REFERENCES "MediaAsset"("id"), "words" JSONB NOT NULL,
                      "createdAt" TIMESTAMP NOT NULL, "updatedAt" TIMESTAMP NOT NULL);
                """)
                admin.commit()
                self.assertEqual(import_snapshot(admin, path, False, 2), {"Article": 1, "Translation": 1})
                self.assertEqual(admin.execute('SELECT COUNT(*) FROM "MediaAsset"').fetchone()[0], 0)
                self.assertEqual(import_snapshot(admin, path, True, 2),
                                 {"Article": 1, "Translation": 1, "MediaAsset": 1, "ArticleSpeech": 1})
                self.assertEqual(import_snapshot(admin, path, True, 2),
                                 {"Article": 1, "Translation": 1, "MediaAsset": 1, "ArticleSpeech": 1})
                self.assertEqual(admin.execute('SELECT "words" FROM "ArticleSpeech"').fetchone()[0], {"v": 2, "words": []})
                self.assertEqual(admin.execute('SELECT "kind" FROM "MediaAsset"').fetchone()[0], "speech")
                admin.execute('INSERT INTO "Article" ("id","title","content","createdAt","updatedAt") VALUES (%s,%s,%s,NOW(),NOW())',
                              ("article-2", "Other", "Other"))
                admin.execute('UPDATE "Translation" SET "articleId"=%s WHERE "id"=%s', ("article-2", "translation-1"))
                admin.commit()
                with sqlite3.connect(path) as source:
                    source.execute("UPDATE Article SET title='Changed'")
                with self.assertRaises(psycopg.errors.UniqueViolation):
                    import_snapshot(admin, path, False, 2)
                self.assertEqual(admin.execute('SELECT "title" FROM "Article" WHERE "id"=%s', ("article-1",)).fetchone()[0], "Title")
                admin.execute(sql.SQL("DROP SCHEMA import_fixture CASCADE"))


if __name__ == "__main__":
    unittest.main()
