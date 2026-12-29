"""Build the release dataset from two official Arabic exports."""
import csv
import hashlib
import io
import json
import os
import random
import re
import sqlite3
import sys
from http.client import IncompleteRead
import time
import urllib.error
import urllib.request
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "https://hadeethenc.com/ar/browse/download/ar/"
EDITION = ("https://raw.githubusercontent.com/fawazahmed0/hadith-api/"
           "796b4dee5e50df901bebc7e85002677fa2758e3b/editions/ara-bukhari.json")
PIN = "e34a3402889ca378871da3c5984b7875c680920e93f1c8738ac7afe502179562"
LIMIT = 32 * 1024 * 1024


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(data):
    return hashlib.sha256(data).hexdigest()


class OfficialOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        require(req.full_url.startswith(SOURCE) and re.fullmatch(
            r"https://hadeethenc\.com/downloads/(?:sqlite/ar\.sqlite\.zip|csv/HadeethEnc\.com_ar-v[0-9.]+\.csv)",
            newurl), "Unexpected redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def download(url, opener=None, sleep=time.sleep):
    opener = opener or urllib.request.build_opener(OfficialOnly)
    for attempt in range(3):
        delay = 2**attempt + random.random()
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "Sahih-Bukhari-Digest/2.0"})
            with opener.open(request, timeout=20) as stream:
                length = stream.headers.get("Content-Length")
                data = stream.read(LIMIT + 1)
                require(stream.status == 200 and 0 < len(data) <= LIMIT and
                        (not length or int(length) == len(data)), "Incomplete export")
                return data, stream.url
        except urllib.error.HTTPError as exc:
            if exc.code not in (408, 429, 500, 502, 503, 504) or attempt == 2:
                raise
            retry = exc.headers.get("Retry-After")
            if retry:
                if not retry.isdecimal() or int(retry) > 25:
                    raise
                delay = max(delay, int(retry))
        except (urllib.error.URLError, TimeoutError, ConnectionError, IncompleteRead):
            if attempt == 2:
                raise
        sleep(delay)


def official(csv_bytes, archive):
    reader = csv.reader(io.StringIO(csv_bytes.decode("utf-8-sig"), newline=""), strict=True)
    notice = next(reader)[0]
    match = re.search(r"Last update: (.+?) \((v[0-9.]+)\)", notice)
    require(match and "# Source: https://hadeethenc.com/ar" in notice, "Missing source metadata")
    require(next(reader) == "id title hadith_text explanation word_meanings benefits grade takhrij link".split(),
            "Changed CSV schema")
    rows = {}
    for row in reader:
        require(len(row) == 9 and row[0].isascii() and row[0].isdigit(), "Invalid CSV row")
        key = int(row[0])
        require(key not in rows and row[8] == f"https://hadeethenc.com/ar/browse/hadith/{key}",
                "Invalid or duplicate source ID")
        rows[key] = row
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        require(z.namelist() == ["ar.sqlite"] and z.getinfo("ar.sqlite").file_size <= LIMIT,
                "Unexpected database archive")
        database = z.read("ar.sqlite")
    conn = sqlite3.connect(":memory:")
    try:
        conn.deserialize(database)
        conn.execute("pragma trusted_schema=off")
        conn.execute("pragma query_only=on")
        require(conn.execute("pragma quick_check").fetchall() == [("ok",)], "Damaged export")
        sql = ("select id,hadeeth,explanation,grade,attribution,reference "
               "from hadeeths where current=1 order by id")
        records = conn.execute(sql).fetchall()
    finally:
        conn.close()
    require(len(records) == len(rows) == len({x[0] for x in records}) and len(rows) > 0,
            "Inconsistent source inventories")
    for key, text, explanation, grade, attribution, reference in records:
        row = rows[key]
        require([text, explanation, grade, attribution] == row[2:4] + row[6:8],
                f"Official files differ at {key}")
    return notice, match[2], records


# Never use this representation in an email. It is only an independent identity check.
def windows(text):
    words = re.sub("[^ء-ي ]", "", text.translate(str.maketrans("أإآى", "اااي"))).split()
    return {" ".join(words[i:i+7]) for i in range(len(words)-6)}


def build(csv_bytes, archive, index):
    require(digest(index) == PIN, "Unexpected legacy edition")
    source = json.loads(index)
    require(source["metadata"]["name"] == "Sahih al Bukhari", "Wrong collection")
    lookup = defaultdict(set)
    for item in source["hadiths"]:
        for phrase in windows(item["text"]):
            lookup[phrase].add(item["hadithnumber"])
    notice, version, records = official(csv_bytes, archive)
    frequency = Counter(phrase for _, text, *_ in records for phrase in windows(text))
    accepted, rejected = [], Counter()
    for key, text, explanation, grade, attribution, ref in records:
        if grade != "صحيح" or attribution not in ("رواه البخاري", "متفق عليه"):
            rejected["attribution"] += 1
            continue
        # Only a direct book citation, never a commentary, bibliography or page number.
        citation = re.match(r"^صحيح البخاري \([1-9]/ *[0-9]+\) \(([1-9][0-9]{0,3})\)"
                            r"(?:، \([1-9]/ *[0-9]+\) \(([1-9][0-9]{0,3})\))?(?=\.|، صحيح مسلم )", ref)
        if not citation or ref.count("صحيح البخاري (") != 1:
            rejected["citation"] += 1
            continue
        numbers = [int(n) for n in citation.groups() if n]
        require(all(isinstance(value, str) and re.search("[ء-ي]", value) and not
                    re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]", value)
                    for value in (text, explanation)), f"Missing or unsafe content at {key}")
        # Exclude common chains and greetings as evidence. Record parallel V1 numbers as
        # conservative exclusions only, never present them as source references.
        hits = Counter()
        for phrase in windows(text):
            ids = lookup.get(phrase, ())
            if (len(ids) <= 12 and frequency[phrase] <= 3 and len(phrase) >= 24 and not
                    any(s in phrase for s in ("صلي الله", "رضي الله", "الله عليه وسلم", "عليه الصلاة"))):
                hits.update(ids)
        if not all(hits[n] for n in numbers):
            rejected["no_edition_match"] += 1
            continue
        accepted.append(dict(id=key, numbers=numbers, aliases=sorted(hits),
                             reference=citation[0], attribution=attribution, grade=grade,
                             hadeeth=text, explanation=explanation))
    require(accepted, "No verified references")
    return dict(version=version, notice=notice, officialRows=len(records), excluded=dict(rejected),
                csvSHA256=digest(csv_bytes), sqliteZipSHA256=digest(archive),
                legacySHA256=PIN, legacyURL=EDITION, records=accepted)


def encode(obj):
    return (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode()


def refresh():
    csv_bytes, csv_url = download(SOURCE + "csv")
    archive, db_url = download(SOURCE + "sqlite")
    index, _ = download(EDITION)
    obj = build(csv_bytes, archive, index)
    require(csv_url.endswith("_ar-" + obj["version"] + ".csv"), "Version mismatch")
    obj.update(csvURL=csv_url, sqliteURL=db_url, fetchedUTC=datetime.now(timezone.utc).isoformat())
    target = ROOT / "data" / "approved.json"
    target.parent.mkdir(exist_ok=True)
    if target.exists():
        old = json.loads(target.read_bytes())
        require(len(obj["records"]) >= len(old["records"]) * .9, "Large coverage drop needs review")
        require(tuple(map(int, obj["version"][1:].split("."))) >=
                tuple(map(int, old["version"][1:].split("."))), "Version rollback")
    raw = encode(obj)
    audit = ROOT / ".private" / digest(raw)
    audit.mkdir(parents=True, exist_ok=False)
    for name, data in (("ar.csv", csv_bytes), ("ar.zip", archive), ("edition.json", index)):
        (audit / name).write_bytes(data)
    temp = audit / "candidate.tmp"
    temp.write_bytes(raw)
    os.replace(temp, target)
    print(obj["version"], obj["officialRows"], len(obj["records"]), obj["excluded"], digest(raw))


if __name__ == "__main__":
    if sys.argv[1:] != ["--refresh"]:
        raise SystemExit("Use --refresh to rebuild from HTTPS")
    refresh()
