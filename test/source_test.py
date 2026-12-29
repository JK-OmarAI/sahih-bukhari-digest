import io
import sqlite3
import sys
import unittest
import zipfile
from pathlib import Path
from unittest.mock import Mock
from urllib.error import HTTPError, URLError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from refresh import OfficialOnly, SOURCE, download, official, build

URL = SOURCE + "csv"


def reply(data=b"abc"):
    obj = Mock()
    obj.__enter__ = Mock(return_value=obj)
    obj.__exit__ = Mock(return_value=False)
    obj.headers = {}
    obj.read.return_value = data
    obj.status = 200
    obj.url = URL
    return obj


def http(code):
    return HTTPError(URL, code, "fixture", {"Retry-After": "3"}, None)


class Sources(unittest.TestCase):
    def test_transient(self):
        for error in [http(429), http(503), TimeoutError(), ConnectionResetError(), URLError("DNS")]:
            client, wait = Mock(), Mock()
            client.open.side_effect = [error, reply()]
            self.assertEqual(download(URL, client, wait), (b"abc", URL))
            self.assertEqual(client.open.call_count, 2)
            if getattr(error, "code", None) == 429:
                self.assertGreaterEqual(wait.call_args.args[0], 3)

    def test_permanent(self):
        for code in (401, 403, 404, 409):
            client = Mock()
            client.open.side_effect = http(code)
            self.assertRaises(HTTPError, download, URL, client, Mock())
            self.assertEqual(client.open.call_count, 1)

    def test_outage(self):
        client = Mock()
        client.open.side_effect = TimeoutError()
        self.assertRaises(TimeoutError, download, URL, client, Mock())
        self.assertEqual(client.open.call_count, 3)

    def test_redirect(self):
        self.assertRaises(ValueError, OfficialOnly().redirect_request, Mock(full_url=URL),
                          None, 302, "", {}, "https://example.invalid/download")

    def test_truncated(self):
        client = Mock()
        client.open.return_value = reply()
        client.open.return_value.headers["Content-Length"] = "10"
        self.assertRaises(ValueError, download, URL, client, Mock())
        self.assertRaises(ValueError, build, b"", b"", b"untrusted edition")

    def test_dual_export_gate(self):
        header = ('"# Source: https://hadeethenc.com/ar\n# Last update: fixture (v1.0.0)"\n'
                  'id,title,hadith_text,explanation,word_meanings,benefits,grade,takhrij,link\n')
        line = "1,title,عينة,اختبار,,,grade,citation,https://hadeethenc.com/ar/browse/hadith/1\n"
        db = sqlite3.connect(":memory:")
        db.execute("create table hadeeths(id,hadeeth,explanation,grade,attribution,reference,current)")
        db.execute("insert into hadeeths values(1,'عينة','اختبار','grade','citation','ref',1)")
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("ar.sqlite", db.serialize())
        db.close()
        raw = buf.getvalue()
        self.assertEqual(official((header+line).encode(), raw)[1], "v1.0.0")
        for bad in (line+line, line.replace("اختبار", "اختبار "), line.replace("عينة", "عِينـة"),
                    line.replace("citation", "none"), line.replace("/1", "/2"), ""):
            self.assertRaises(ValueError, official, (header+bad).encode(), raw)


if __name__ == "__main__":
    unittest.main(verbosity=2)
