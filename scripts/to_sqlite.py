"""places.json을 SQL로 조회할 수 있는 SQLite 파일로 바꾼다. 예시 쿼리는 scripts/queries.sql"""
import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "oedomin.sqlite"
data = json.loads((ROOT / "site/data/places.json").read_text("utf-8"))


def day(n):
    s = str(n)
    return f"{s[:4]}-{s[4:6]}-{s[6:]}" if n else None


OUT.unlink(missing_ok=True)
db = sqlite3.connect(OUT)
db.executescript("""
CREATE TABLE places (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, gu TEXT NOT NULL, dong TEXT, addr TEXT,
  lat REAL, lng REAL, open_date TEXT, close_date TEXT,
  status TEXT NOT NULL CHECK (status IN ('영업','휴업','폐업'))
);
""")
db.executemany("INSERT INTO places VALUES (?,?,?,?,?,?,?,?,?,?)",
               [(*r[:7], day(r[7]), day(r[8]), ("영업", "휴업", "폐업")[r[9]]) for r in data["rows"]])
db.executescript("CREATE INDEX ix_places_area ON places (gu, dong, status); CREATE INDEX ix_places_open ON places (open_date);")
db.commit()
print(f"{OUT.name}: {db.execute('SELECT COUNT(*) FROM places').fetchone()[0]:,}행")
db.close()
