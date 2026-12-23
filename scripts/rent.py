"""국토교통부 전월세 실거래가를 받아 동네별 월세 시세를 site/data/rent.json에 저장한다.

실행: DATA_GO_KR_KEY=인증키 python scripts/rent.py
6일이 지나지 않았으면 다시 받지 않는다. 바로 받으려면 RENT_FORCE=true.
실패해도 숙소 자료와 사이트는 그대로 두고 경고만 남긴다.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = os.environ.get("DATA_GO_KR_BASE", "https://apis.data.go.kr/1613000")
KINDS = {  # 우리 표시 → (서비스 이름, 면적 칸)
    "v": ("RTMSDataSvcRHRent", "excluUseAr"),  # 연립·다세대(빌라), 전용면적
    "h": ("RTMSDataSvcSHRent", "totalFloorAr"),  # 단독·다가구, 계약면적
}
GU = {"11110": "종로구", "11140": "중구", "11170": "용산구", "11200": "성동구", "11215": "광진구",
      "11230": "동대문구", "11260": "중랑구", "11290": "성북구", "11305": "강북구", "11320": "도봉구",
      "11350": "노원구", "11380": "은평구", "11410": "서대문구", "11440": "마포구", "11470": "양천구",
      "11500": "강서구", "11530": "구로구", "11545": "금천구", "11560": "영등포구", "11590": "동작구",
      "11620": "관악구", "11650": "서초구", "11680": "강남구", "11710": "송파구", "11740": "강동구"}
BANDS = (30, 50)  # 30㎡ 미만, 30~50㎡, 50㎡ 이상
MONTHS = 12
PAGE = 1000
OUT = Path(__file__).resolve().parent.parent / "site" / "data" / "rent.json"
KST = timezone(timedelta(hours=9))


class Stop(Exception):
    """사용자가 읽고 고칠 수 있는 오류"""


def explain(text):
    """공공데이터포털 오류 응답 → 사람이 읽을 이유"""
    code = re.search(r"<returnReasonCode>\s*(\d+)", text)
    name = re.search(r"([A-Z][A-Z_]{8,}(?:ERROR|DENIED|NULL|EXPIRED|LIMIT\w*))", text)
    code, name = code.group(1) if code else "", name.group(1) if name else ""
    if code == "30" or "NOT_REGISTERED" in name or "Unauthorized" in text:
        return "인증키를 아직 알아보지 못합니다. 방금 신청했다면 한두 시간 뒤에 다시 실행하고, 계속되면 DATA_GO_KR_KEY 값(Decoding)을 확인해 주세요"
    if code == "22" or "LIMITED_NUMBER" in name:
        return "오늘 쓸 수 있는 조회 횟수를 넘었습니다. 내일 다시 실행됩니다"
    if code == "20" or "DENIED" in name or "Forbidden" in text:
        return "이 자료의 사용 승인이 없습니다. 공공데이터포털에서 연립다세대와 단독·다가구 전월세를 모두 활용신청했는지 확인해 주세요"
    if code == "31" or "EXPIRED" in name:
        return "인증키 기한이 끝났습니다. 공공데이터포털에서 연장해 주세요"
    return f"알 수 없는 응답 {code} {name}".strip()


def request_page(key, kind, gu, month, page):
    service = KINDS[kind][0]
    q = urllib.parse.urlencode({"serviceKey": key, "LAWD_CD": gu, "DEAL_YMD": month, "numOfRows": PAGE, "pageNo": page})
    last = ""
    for attempt in range(4):
        if attempt:
            time.sleep(4 * attempt)
        try:
            with urllib.request.urlopen(f"{BASE}/{service}/get{service}?{q}", timeout=60) as res:
                body = res.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            last = f"{explain(e.read().decode('utf-8', 'replace'))} (HTTP {e.code})"
            if e.code in (401, 403):
                raise Stop(last) from None
            continue
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            # 주소에 인증키가 들어 있으므로 주소는 출력하지 않는다.
            last = f"국토교통부 서버에 연결하지 못했습니다 ({type(e).__name__})"
            continue
        try:
            root = ET.fromstring(body)
        except ET.ParseError:
            last = explain(body)
            continue
        code = (root.findtext(".//resultCode") or "").strip()
        if code.strip("0") == "" and code:
            return int(root.findtext(".//totalCount") or 0), [{c.tag: (c.text or "").strip() for c in i} for i in root.iter("item")]
        last = explain(body) if not code else f"국토교통부 응답 {code} {root.findtext('.//resultMsg') or ''}"
        if "알 수 없는" not in last and code == "":
            raise Stop(last)
    raise Stop(last)


def fetch(key, kind, gu, month):
    total, rows = request_page(key, kind, gu, month, 1)
    page = 1
    while len(rows) < total:
        page += 1
        more = request_page(key, kind, gu, month, page)[1]
        if not more:
            break
        rows += more
    if len(rows) < total * 0.99:
        raise Stop(f"{GU[gu]} {month} 자료를 다 받지 못했습니다 ({len(rows)}/{total})")
    return rows


def number(v):
    try:
        return float(str(v).replace(",", "").strip())
    except ValueError:
        return None


def pick(kind, row):
    """비교할 만한 월세 계약이면 (동, 면적 구간, 보증금, 월세), 아니면 None. 금액은 만 원"""
    deposit, rent, area = number(row.get("deposit")), number(row.get("monthlyRent")), number(row.get(KINDS[kind][1]))
    dong = re.sub(r"\s+", " ", row.get("umdNm", "")).strip()
    if not dong or deposit is None or not rent or not area:
        return None  # 전세이거나 값이 비어 있음
    if "갱신" in row.get("contractType", ""):
        return None  # 갱신 계약은 오르는 폭이 묶여 있어 새로 구할 때의 시세보다 낮다
    if deposit > rent * 240:
        return None  # 보증금이 아주 큰 '준전세'
    return dong, sum(area >= b for b in BANDS), deposit, rent


def quantile(xs, q):
    i = (len(xs) - 1) * q
    lo = int(i)
    return xs[lo] + (xs[min(lo + 1, len(xs) - 1)] - xs[lo]) * (i - lo)


def summarize(deals):
    """[(보증금, 월세)] → [건수, 보증금 가운데, 월세 가운데, 환산 월세 아래 1/4, 가운데, 위 1/4]"""
    dep, rent = sorted(d for d, _ in deals), sorted(r for _, r in deals)
    even = sorted(r + d / 200 for d, r in deals)  # 보증금 1,000만 원 = 월세 5만 원으로 바꿔 합침
    return [len(deals), round(quantile(dep, .5)), round(quantile(rent, .5)), *(round(quantile(even, q)) for q in (.25, .5, .75))]


def main():
    now = datetime.now(KST)
    if OUT.exists() and os.environ.get("RENT_FORCE", "").lower() != "true":
        before = datetime.strptime(json.loads(OUT.read_text("utf-8"))["generated"], "%Y-%m-%d").replace(tzinfo=KST)
        if (now - before).days < 6:
            print(f"월세 시세는 {before:%Y-%m-%d}에 받아서 이번에는 건너뜁니다")
            return
    key = os.environ.get("DATA_GO_KR_KEY", "").strip()
    if not key:
        print("DATA_GO_KR_KEY가 없어 월세 시세를 받지 않습니다")
        return
    if "%" in key:
        key = urllib.parse.unquote(key)  # Encoding 키를 넣었어도 쓸 수 있게
    months, y, m = [], now.year, now.month
    for _ in range(MONTHS):
        months.append(f"{y}{m:02d}")
        y, m = (y - 1, 12) if m == 1 else (y, m - 1)
    for kind, (service, area) in KINDS.items():  # 본격적으로 받기 전에 열쇠와 칸 이름 확인
        sample = fetch(key, kind, "11440", months[2])
        missing = {"deposit", "monthlyRent", "umdNm", "contractType", area} - set(sample[0] if sample else {})
        if missing:
            raise Stop(f"{service}의 칸 이름이 다릅니다. 없는 칸: {', '.join(sorted(missing))} / 실제 칸: {', '.join(sample[0]) if sample else '자료 없음'}")
    jobs = [(k, g, mm) for k in KINDS for g in GU for mm in months]
    groups, total, used = {}, 0, 0
    with ThreadPoolExecutor(4) as pool:
        for (kind, gu, _), rows in zip(jobs, pool.map(lambda j: fetch(key, *j), jobs)):
            total += len(rows)
            for row in rows:
                if not (p := pick(kind, row)):
                    continue
                used += 1
                dong, band, deposit, rent = p
                for d in (dong, ""):
                    for t in (kind, "a"):
                        groups.setdefault((GU[gu], d, t, band), []).append((deposit, rent))
    if used < 5000:
        raise Stop(f"쓸 수 있는 월세 계약이 {used:,}건뿐입니다. 기존 파일을 그대로 둡니다")
    rows = [[*k, *summarize(v)] for k, v in sorted(groups.items()) if len(v) >= 3]
    head = {"generated": f"{now:%Y-%m-%d}", "from": months[-1], "to": months[0], "deals": used, "bands": list(BANDS),
            "columns": ["gu", "dong", "type", "band", "n", "deposit", "rent", "low", "mid", "high"]}
    text = json.dumps(head, ensure_ascii=False)[:-1] + ', "rows": [\n' + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n]}\n"
    json.loads(text)
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(text, "utf-8")
    tmp.replace(OUT)
    print(f"::notice title=월세 시세::받은 계약 {total:,}건 중 새 월세 계약 {used:,}건으로 {len({(r[0], r[1]) for r in rows if r[1]})}개 동의 시세를 만들었습니다")


if __name__ == "__main__":
    try:
        main()
    except Stop as e:
        print(f"::warning title=월세 시세는 갱신하지 못함::{e}")
        sys.exit(0)
