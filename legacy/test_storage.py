import tempfile
import unittest
from pathlib import Path
import benten as app


class Storage(unittest.TestCase):
    def test_portable(self):
        with tempfile.TemporaryDirectory() as d:
            app.init(Path(d) / "original")

            with app.db(True) as c:
                cfg = app.settings_data(c)
                cfg["topics"].append("Test")
                app.register_category(cfg, "topics", "Test")
                app.write_settings(c, cfg)

            def add(c):
                return app.save(
                    c,
                    dict(
                        title="",
                        translated="",
                        primary="Test",
                        extra=["Test"],
                        type="SNS",
                        body="<p>中文<strong>Test</strong></p><script>alert(1)</script>",
                        translation="日本語",
                        status="archive",
                    ),
                )

            with app.db(True) as c:
                a = add(c)
                self.assertEqual(a["body"], "<p>中文<strong>Test</strong></p>")
                self.assertEqual(a["extra"], [])
                c.execute("DELETE FROM articles")
                self.assertEqual(add(c)["id"], 2)
            app.root.rename(Path(d) / "moved")
            app.init(Path(d) / "moved")
            with app.db() as c:
                self.assertEqual(app.get(c, 2)["translation"], "日本語")
                self.assertIn(
                    "中文test", c.execute("SELECT body FROM articles").fetchone()[0]
                )

    def test_remember_library(self):
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as d, patch.object(app, "choose_library") as picker:
            base = Path(d).resolve()
            pref = base / "config" / "library.json"
            original = base / "Benten Library"
            picker.return_value = str(original)
            app.open_library(pref)
            app.open_library(pref)
            picker.assert_called_once_with()
            self.assertEqual(app.root, original)

            moved = base / "移動後"
            original.rename(moved)
            picker.return_value = str(moved)
            app.open_library(pref)
            self.assertFalse(original.exists())
            self.assertEqual(app.root, moved)
            saved = pref.read_bytes()

            (moved / "archive.sqlite3").rename(moved / "backup.sqlite3")
            picker.return_value = ""
            with self.assertRaises(SystemExit):
                app.open_library(pref)
            self.assertFalse((moved / "archive.sqlite3").exists())
            self.assertEqual(pref.read_bytes(), saved)

            (moved / "backup.sqlite3").rename(moved / "archive.sqlite3")
            picker.return_value = str(original)
            app.open_library(pref, choose=True)
            self.assertEqual(app.root, original)
            self.assertNotEqual(pref.read_bytes(), saved)

    def test_type_order(self):
        import json
        from unittest.mock import patch
        from django.test import RequestFactory

        with tempfile.TemporaryDirectory() as d, patch.object(app, "host", "testserver", create=True):
            app.init(d)
            def send(op, data):
                request = RequestFactory().post(
                    "/api/" + op, data, content_type="application/json", HTTP_HOST="testserver"
                )
                return app.api(request, op)

            def types():
                return json.loads(send("list", {}).content)["config"]["types"]

            original = types()
            self.assertEqual(original[0], "SNS")
            order = ["SNS", *reversed(original[1:])]
            for invalid in [order[::-1], order[:-1], order + ["News"]]:
                self.assertEqual(send("config", {"kind": "types", "order": invalid}).status_code, 400)
            self.assertEqual(types(), original)
            self.assertEqual(send("config", {"kind": "types", "order": order}).status_code, 200)
            app.init(d, create=False)
            self.assertEqual(types(), order)

    def test_legacy_category_identity(self):
        import json
        import zipfile
        from unittest.mock import patch
        from django.test import RequestFactory

        with tempfile.TemporaryDirectory() as d, patch.object(app, "host", "testserver", create=True):
            folder = Path(d) / "original"
            app.init(folder)
            with app.db(True) as c:
                app.write_settings(c, {"topics": ["Main", "Extra"], "sources": []})
                for i, status in enumerate(["archive", "draft", "trash"], 1):
                    article = dict(id=i, type="News", primary="Main", extra=["Extra"],
                                   title="Example", translated="", date="", revision="same",
                                   body="<p>Original</p>", translation="", status=status)
                    raw = json.dumps(article)
                    c.execute("INSERT INTO articles VALUES (?,?,?,?)", (i, raw, raw, ""))

            def request(op, **params):
                req = RequestFactory().post(
                    "/api/" + op, params, content_type="application/json", HTTP_HOST="testserver"
                )
                return app.api(req, op)

            def call(op, **params):
                response = request(op, **params)
                self.assertEqual(response.status_code, 200, response.content)
                return json.loads(response.content)

            app.init(folder, create=False)
            original = call("get", id=1)
            with app.db() as c:
                before = c.execute("SELECT * FROM articles ORDER BY id").fetchall()
            for kind, old, new in [("types", "News", "Reports"), ("topics", "Main", "主题"),
                                   ("topics", "Extra", "Additional")]:
                call("config", kind=kind, old=old, new=new)
                call("config", kind=kind, old="", new=old)
            with app.db() as c:
                self.assertEqual(before, c.execute("SELECT * FROM articles ORDER BY id").fetchall())
            for status in ("archive", "draft", "trash"):
                data = call("list", status=status, typeId=original["typeId"],
                            topicId=original["extraIds"][0], q="主题")
                self.assertEqual(data["total"], 1)
                row = data["rows"][0]
                self.assertEqual((row["type"], row["primary"], row["extra"]),
                                 ("Reports", "主题", ["Additional"]))
                for key in ("typeId", "primaryId", "extraIds", "revision"):
                    self.assertEqual(row[key], original[key])
            self.assertEqual(call("list", type="News")["total"], 0)
            self.assertEqual(call("save", **original)["primary"], "主题")
            for kind, old in [("types", "Reports"), ("topics", "主题")]:
                self.assertEqual(request("config", kind=kind, old=old, new="").status_code, 400)
            backup = request("backup")
            try:
                with zipfile.ZipFile(backup.file_to_stream) as archive:
                    archive.extractall(Path(d) / "restored")
            finally:
                backup.close()
            app.init(Path(d) / "restored", create=False)
            self.assertEqual(call("get", id=1)["typeId"], original["typeId"])
            call("config", kind="topics", old="Additional", new="")
            self.assertEqual(call("get", id=1)["extra"], [])
