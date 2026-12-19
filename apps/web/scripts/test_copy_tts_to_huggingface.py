import hashlib
import contextlib
import io
import sqlite3
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from copy_tts_to_huggingface import (
    SourceBlob,
    State,
    ensure_bucket,
    is_pending,
    parse_args,
    read_env_file,
    transfer_batch,
)


class FakeBucket:
    def __init__(self):
        self.files = {}
        self.fail_once = False
        self.calls = []

    def batch_bucket_files(self, bucket, *, add):
        self.calls.append([name for _, name in add])
        if self.fail_once:
            self.fail_once = False
            self.files[add[0][1]] = Path(add[0][0]).stat().st_size
            raise RuntimeError("partial batch")
        for path, name in add:
            self.files[name] = Path(path).stat().st_size

    def get_bucket_paths_info(self, bucket, names):
        return [SimpleNamespace(path=name, size=self.files[name]) for name in names if name in self.files]

    def bucket_info(self, bucket):
        return SimpleNamespace(private=True)

    def create_bucket(self, bucket, **kwargs):
        raise AssertionError("bucket already exists")

    def update_bucket_settings(self, bucket, **kwargs):
        self.visibility = kwargs


class CopyTtsTests(unittest.TestCase):
    def test_env_parser_ignores_comments_and_unrelated_keys(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / ".env"
            path.write_text("AZURE_STORAGE_ACCOUNT=readwise\nAZURE_STORAGE_KEY='abc=='\nDATABASE_URL=ignored\n# comment\n")
            self.assertEqual(read_env_file(path), {
                "AZURE_STORAGE_ACCOUNT": "readwise",
                "AZURE_STORAGE_KEY": "abc==",
            })

    def test_pending_checks_remote_size_and_force(self):
        source = SourceBlob("speech/one.mp3", 3)
        self.assertTrue(is_pending(source, {}))
        self.assertTrue(is_pending(source, {"speech/one.mp3": 2}))
        self.assertFalse(is_pending(source, {"speech/one.mp3": 3}))
        self.assertTrue(is_pending(source, {"speech/one.mp3": 3}, force=True))

    def test_transfer_retries_partial_batch_and_records_sha256(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = State(Path(tmp) / "state.sqlite")
            api = FakeBucket()
            api.fail_once = True
            sources = [SourceBlob("speech/one.mp3", 3), SourceBlob("speech/two.mp3", 3)]

            def download(container, source, path):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"abc")
                return hashlib.sha256(b"abc").hexdigest()

            result = transfer_batch(api, None, "user/bucket", sources, tmp, 2, 2, state, download)
            self.assertEqual(result, (2, 2, 0))
            self.assertEqual(api.calls, [["speech/one.mp3", "speech/two.mp3"], ["speech/two.mp3"]])
            with contextlib.closing(sqlite3.connect(state.path)) as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM files").fetchone()[0], 2)
                self.assertEqual(db.execute("SELECT sha256 FROM files WHERE name=?", ("speech/one.mp3",)).fetchone()[0],
                                 hashlib.sha256(b"abc").hexdigest())
            state.close()

    def test_download_failure_does_not_mark_uploaded(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = State(Path(tmp) / "state.sqlite")
            api = FakeBucket()
            source = SourceBlob("speech/bad.mp3", 3)

            def download(container, source, path):
                raise OSError("download failed")

            result = transfer_batch(api, None, "user/bucket", [source], tmp, 1, 0, state, download)
            self.assertEqual(result, (1, 0, 1))
            with contextlib.closing(sqlite3.connect(state.path)) as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM files").fetchone()[0], 0)
                self.assertEqual(db.execute("SELECT attempts FROM failures").fetchone()[0], 1)
            state.close()

    def test_public_visibility_is_explicit(self):
        api = FakeBucket()
        ensure_bucket(api, "user/bucket", public=False, dry_run=False)
        self.assertFalse(hasattr(api, "visibility"))
        ensure_bucket(api, "user/bucket", public=True, dry_run=False)
        self.assertEqual(api.visibility, {"private": False})

    def test_default_is_private_and_rejects_invalid_prefix(self):
        self.assertFalse(parse_args([]).public)
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            parse_args(["--prefix", "../speech"])


if __name__ == "__main__":
    unittest.main()
