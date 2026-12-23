"""배포할 때 브이월드 키를 site/config.js에 넣는다. 키가 없으면 빈 값으로 둔다."""
import json
import os
from pathlib import Path

key = os.environ.get("VWORLD_KEY", "").strip()
out = Path(__file__).resolve().parent.parent / "site" / "config.js"
out.write_text(f"window.CONFIG = {json.dumps({'vworld': key})};\n", "utf-8")
print("브이월드 키를 넣었습니다" if key else "브이월드 키가 없어 용도지역 기능을 숨깁니다")
