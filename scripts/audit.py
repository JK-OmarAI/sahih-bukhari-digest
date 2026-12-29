"""Rebuild from the private, exact release downloads, never from preview HTML."""
import json
from refresh import ROOT, build, digest, require

raw = (ROOT / "data/approved.json").read_bytes()
data = json.loads(raw)
audit = ROOT / ".private" / digest(raw)
rebuilt = build(*[(audit / name).read_bytes() for name in ("ar.csv", "ar.zip", "edition.json")])
require(all(data.get(k) == v for k, v in rebuilt.items()), "FAIL: source mismatch")
print("Offline raw replay OK:", len(rebuilt["records"]), "of", rebuilt["officialRows"], digest(raw))
