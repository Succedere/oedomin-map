"""서울시 외국인관광도시민박업 인허가 정보와 지하철역 위치를 받아 site/data에 저장한다.

실행: SEOUL_API_KEY=인증키 python scripts/fetch.py
문제가 있으면 기존 파일을 건드리지 않고 이유를 출력한 뒤 멈춘다.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from pyproj import Transformer

SERVICE = "LOCALDATA_031104"  # 외국인관광도시민박업 인허가 정보
STATIONS = "subwayStationMaster"  # 역사마스터 정보 (역 이름, 호선, 위경도)
BASE = os.environ.get("SEOUL_API_BASE", "http://openapi.seoul.go.kr:8088")
PAGE = 1000  # 한 번에 받을 수 있는 최대 건수
# 좌표계. 지도에서 동서로 약 250m 어긋나면 "EPSG:2097"로 바꾼다.
SOURCE_CRS = os.environ.get("SOURCE_CRS", "EPSG:5174")
OUT = Path(__file__).resolve().parent.parent / "site" / "data" / "places.json"
KST = timezone(timedelta(hours=9))

# API 칸 이름 → 우리가 쓰는 뜻. API 칸 이름이 바뀌면 여기만 고친다.
COL = {
    "org": "OPNSFTEAMCODE",  # 구청 코드
    "id": "MGTNO",  # 관리번호
    "name": "BPLCNM",  # 사업장명
    "status": "TRDSTATEGBN",  # 01 영업, 02 휴업, 03 폐업, 04 취소·말소, 05 제외
    "open": "APVPERMYMD",  # 인허가일
    "close": "DCBYMD",  # 폐업일
    "cancel": "APVCANCELYMD",  # 인허가취소일
    "jibun": "SITEWHLADDR",  # 지번주소
    "road": "RDNWHLADDR",  # 도로명주소
    "x": "X",
    "y": "Y",
}


class Stop(Exception):
    """사용자가 읽고 고칠 수 있는 오류"""


def request_page(key, start, end, service=SERVICE):
    path = "/".join([urllib.parse.quote(key, safe=""), "json", service, str(start), str(end), ""])
    last = ""
    for attempt in range(4):
        if attempt:
            time.sleep(3 * attempt)
        try:
            with urllib.request.urlopen(f"{BASE}/{path}", timeout=60) as res:
                body = res.read().decode("utf-8")
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            # 주소에 인증키가 들어 있으므로 주소는 출력하지 않는다.
            last = f"서울시 서버에 연결하지 못했습니다 ({type(e).__name__} {getattr(e, 'code', '')})"
            continue
        try:
            data = json.loads(body)
        except json.JSONDecodeError:
            code = re.search(r"<CODE>(.*?)</CODE>", body, re.S)
            text = re.search(r"<MESSAGE>(.*?)</MESSAGE>", body, re.S)
            data = {"RESULT": {"CODE": code.group(1).strip() if code else "형식 오류",
                               "MESSAGE": re.sub(r"<!\[CDATA\[|\]\]>", "", text.group(1)).strip() if text else "JSON이 아닌 응답"}}
        box = data.get(service)
        result = (box or data).get("RESULT", {})
        code = result.get("CODE", "")
        if box and code == "INFO-000":
            return box
        if code == "INFO-100":
            raise Stop("인증키가 올바르지 않습니다. GitHub의 Settings > Secrets and variables > Actions에서 SEOUL_API_KEY 값을 다시 넣어 주세요.")
        last = f"서울시 응답 {code}: {result.get('MESSAGE', '')}"
        if not code.startswith(("ERROR-5", "ERROR-6", "형식")):
            break
    raise Stop(last)


def fetch_all(key):
    first = request_page(key, 1, PAGE)
    total = int(first["list_total_count"])
    raw = list(first["row"])
    for start in range(PAGE + 1, total + 1, PAGE):
        raw += request_page(key, start, min(start + PAGE - 1, total))["row"]
    print(f"서울시가 알려준 건수 {total:,}건, 받은 건수 {len(raw):,}건")
    missing = [f"{k}({v})" for k, v in COL.items() if v not in raw[0]]
    if missing:
        raise Stop(f"API 칸 이름이 달라졌습니다. 없는 칸: {', '.join(missing)} / 실제 칸: {', '.join(raw[0])}")
    if len(raw) < total * 0.99:
        raise Stop(f"자료를 다 받지 못했습니다 ({len(raw):,}/{total:,}). 잠시 뒤 다시 실행해 주세요.")
    return raw


def ymd(value, max_day):
    """'2019-01-13', '20190113' → 20190113. 비었거나 말이 안 되는 날짜는 0."""
    n = re.sub(r"\D", "", str(value or ""))[:8]
    try:
        datetime.strptime(n, "%Y%m%d")
    except ValueError:
        return 0
    return int(n) if 20110101 <= int(n) <= max_day else 0


def split_address(jibun, road):
    """구, 동, 화면에 보일 주소(층·호는 뺀다)"""
    j = re.sub(r"\s+", " ", jibun or "").strip()
    r = re.sub(r"\s+", " ", road or "").strip()
    gu = next((m.group(1) for a in (j, r) if (m := re.search(r"서울특별시 (\S+구)(?=\s|$)", a))), "")
    m = re.search(r"구 (\S+(?:동|가|로))(?=\s|$)", j) or re.search(r"\(([^,)\s]+(?:동|가|로))[,)]", r)
    dong = m.group(1) if m else ""
    show = re.split(r"[,(]", r)[0] if r else " ".join(j.split()[:4])
    return gu, dong, show.replace("서울특별시 ", "").strip()


def number(v):
    try:
        return float(str(v).strip())
    except ValueError:
        return None


def convert(raw, today):
    to_wgs = Transformer.from_crs(SOURCE_CRS, "EPSG:4326", always_xy=True)
    max_day = int(today.strftime("%Y%m%d"))
    rows, skip = {}, {"구를 모름": 0, "좌표 없음": 0, "등록일 없음": 0}
    for d in raw:
        g = lambda k: str(d.get(COL[k]) or "").strip()  # noqa: E731
        gu, dong, addr = split_address(g("jibun"), g("road"))
        if not gu:
            skip["구를 모름"] += 1
            continue
        lat = lng = None
        x, y = number(g("x")), number(g("y"))
        if x and y:
            lng, lat = to_wgs.transform(x, y)
            if not (37.40 < lat < 37.72 and 126.70 < lng < 127.25):
                lat = lng = None
        skip["좌표 없음"] += lat is None
        opened = ymd(g("open"), max_day)
        skip["등록일 없음"] += not opened
        code = g("status")
        status = 0 if code == "01" else 1 if code == "02" else 2
        closed = (ymd(g("close"), max_day) or ymd(g("cancel"), max_day)) if status == 2 else 0
        key = f"{g('org')}-{g('id')}"
        rows[key] = [key, g("name") or "이름 없음", gu, dong, addr,
                     lat and round(lat, 6), lng and round(lng, 6), opened, closed, status]
    return [rows[k] for k in sorted(rows)], skip


def check_against_previous(rows):
    if not OUT.exists():
        return
    before = json.loads(OUT.read_text("utf-8")).get("count", 0)
    if before and len(rows) < before * 0.9:
        raise Stop(f"건수가 갑자기 줄었습니다 ({before:,} → {len(rows):,}). 기존 자료를 그대로 두고 멈춥니다.")


def save_stations(key):
    """역 위치. 실패해도 숙소 자료 갱신은 계속하고, 전에 받은 파일을 그대로 쓴다."""
    try:
        raw = request_page(key, 1, PAGE, STATIONS)["row"]
        missing = {"BLDN_NM", "ROUTE", "LAT", "LOT"} - set(raw[0])
        if missing:
            raise Stop(f"역 자료의 칸 이름이 달라졌습니다. 실제 칸: {', '.join(raw[0])}")
        found = {}
        for d in raw:
            lat, lng = number(d["LAT"]), number(d["LOT"])
            name = re.sub(r"\(.*?\)", "", str(d["BLDN_NM"])).strip()
            if name and lat and lng and 37.40 < lat < 37.72 and 126.70 < lng < 127.25:
                found[(name, str(d["ROUTE"]).strip())] = [name, str(d["ROUTE"]).strip(), round(lat, 6), round(lng, 6)]
        if len(found) < 200:
            raise Stop(f"역이 {len(found)}개뿐입니다")
    except (Stop, KeyError, IndexError) as e:
        print(f"::warning title=역 위치는 갱신하지 못함::{e}")
        return
    rows = ",\n".join(json.dumps(found[k], ensure_ascii=False, separators=(",", ":")) for k in sorted(found))
    OUT.with_name("stations.json").write_text("[\n" + rows + "\n]\n", "utf-8")
    print(f"역 {len(found)}개 저장")


def main():
    key = os.environ.get("SEOUL_API_KEY", "").strip()
    if not key:
        raise Stop("인증키가 없습니다. GitHub의 Settings > Secrets and variables > Actions에 SEOUL_API_KEY를 등록해 주세요.")
    today = datetime.now(KST)
    rows, skip = convert(fetch_all(key), today)
    check_against_previous(rows)
    head = {"generated": today.strftime("%Y-%m-%d %H:%M"), "crs": SOURCE_CRS, "count": len(rows),
            "columns": ["id", "name", "gu", "dong", "addr", "lat", "lng", "open", "close", "status"]}
    # 한 줄에 한 곳씩 적어 두면 깃허브에서 날마다 바뀐 줄만 볼 수 있다.
    lines = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows)
    text = json.dumps(head, ensure_ascii=False)[:-1] + ', "rows": [\n' + lines + "\n]}\n"
    json.loads(text)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(text, "utf-8")
    tmp.replace(OUT)
    alive = sum(r[9] == 0 for r in rows)
    print(f"저장 {len(rows):,}곳 (영업 {alive:,}, 휴업 {sum(r[9] == 1 for r in rows):,}, 폐업·취소 {sum(r[9] == 2 for r in rows):,})")
    print("참고: " + ", ".join(f"{k} {v:,}곳" for k, v in skip.items()))
    save_stations(key)


if __name__ == "__main__":
    try:
        main()
    except Stop as e:
        print(f"::error title=자료 갱신 실패::{e}")
        sys.exit(1)
