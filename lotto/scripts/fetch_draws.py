#!/usr/bin/env python3
"""동행복권 로또 6/45 당첨번호를 받아 site/data/draws.json 에 저장한다.

- 이미 받은 회차는 건너뛰고 빠진 회차만 받는다 (매주 실행하면 요청 1~2번).
- 받은 번호는 동행복권 통계 페이지의 번호별 출현 횟수와 대조해서 검증한다.
- 표준 라이브러리만 쓴다.

사용법: python3 scripts/fetch_draws.py [--out site/data/draws.json] [--no-verify]
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BASE = "https://www.dhlottery.co.kr"
RESULT_PAGE = f"{BASE}/lt645/result"
FIELDS = ["no", "date", "n1", "n2", "n3", "n4", "n5", "n6", "bonus", "winners1", "prize1"]
HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; lotto-stats-site/1.0)",
    "Accept": "application/json",
    "X-Requested-With": "XMLHttpRequest",
    "Referer": RESULT_PAGE,
}
DELAY_SECONDS = 1.2  # 서버가 연속 요청을 끊어서 간격을 둔다.


def get_json(path: str, params: dict, retries: int = 6) -> dict:
    url = f"{BASE}{path}?{urllib.parse.urlencode(params)}"
    wait = 2.0
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=30) as resp:
                body = resp.read().decode("utf-8")
            time.sleep(DELAY_SECONDS)
            return json.loads(body)
        except (urllib.error.URLError, ConnectionError, TimeoutError, json.JSONDecodeError) as err:
            if attempt == retries:
                raise RuntimeError(f"{url} 요청 실패: {err}") from err
            print(f"  재시도 {attempt}/{retries - 1} ({err}), {wait:.0f}초 대기", file=sys.stderr, flush=True)
            time.sleep(wait)
            wait = min(wait * 2, 60)
    raise AssertionError("unreachable")


def latest_episode() -> int:
    data = get_json("/lt645/selectLt645History.do", {})["data"]
    return int(data["lastLtEpsd"])


def parse_item(item: dict) -> list:
    """API 한 건을 FIELDS 순서의 행으로 바꾸고 형식을 검증한다."""
    no = int(item["ltEpsd"])
    nums = [int(item[f"tm{i}WnNo"]) for i in range(1, 7)]
    bonus = int(item["bnsWnNo"])
    ymd = str(item["ltRflYmd"])
    date = dt.date(int(ymd[:4]), int(ymd[4:6]), int(ymd[6:8]))
    if sorted(nums) != nums:
        nums.sort()
    if len(set(nums)) != 6 or not all(1 <= n <= 45 for n in nums):
        raise ValueError(f"{no}회 번호가 이상함: {nums}")
    if not 1 <= bonus <= 45 or bonus in nums:
        raise ValueError(f"{no}회 보너스 번호가 이상함: {bonus} / {nums}")
    if date.weekday() != 5:  # 추첨은 토요일
        raise ValueError(f"{no}회 추첨일이 토요일이 아님: {date}")
    return [no, date.isoformat(), *nums, bonus, int(item["rnk1WnNope"]), int(item["rnk1WnAmt"])]


def fetch_window(center: int) -> list[list]:
    items = get_json("/lt645/selectPstLt645InfoNew.do", {"srchDir": "center", "srchLtEpsd": center})["data"]["list"]
    return [parse_item(it) for it in items]


def official_counts(last: int) -> dict[int, int]:
    rows = get_json(
        "/lt645/selectLt645NoStats.do",
        {"srchStrLtEpsd": 1, "srchEndLtEpsd": last, "srchBnsYn": "N"},
    )["data"]["result"]
    return {int(r["wnNo"]): int(r["cnt"]) for r in rows}


def our_counts(rows: list[list]) -> dict[int, int]:
    counts = {n: 0 for n in range(1, 46)}
    for row in rows:
        for n in row[2:8]:
            counts[n] += 1
    return counts


def load(path: Path) -> dict[int, list]:
    if not path.exists():
        return {}
    doc = json.loads(path.read_text(encoding="utf-8"))
    if doc.get("fields") != FIELDS:
        raise ValueError(f"{path} 형식이 다름: {doc.get('fields')}")
    return {row[0]: row for row in doc["draws"]}


def save(path: Path, rows: dict[int, list], latest: int) -> None:
    ordered = [rows[k] for k in sorted(rows)]
    doc = {
        "source": RESULT_PAGE,
        "fields": FIELDS,
        "latest": latest,
        "latestDate": ordered[-1][1],
        "draws": ordered,
    }
    # 한 회차를 한 줄로 써서 diff 가 읽기 쉽게 한다.
    lines = ",\n".join("    " + json.dumps(r, ensure_ascii=False) for r in ordered)
    head = json.dumps({k: v for k, v in doc.items() if k != "draws"}, ensure_ascii=False, indent=2)[:-2]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f'{head},\n  "draws": [\n{lines}\n  ]\n}}\n', encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", default=str(Path(__file__).resolve().parent.parent / "site" / "data" / "draws.json"))
    ap.add_argument("--no-verify", action="store_true", help="공식 통계와 대조하지 않는다")
    args = ap.parse_args(argv)
    out = Path(args.out)

    rows = load(out)
    latest = latest_episode()
    missing = sorted(set(range(1, latest + 1)) - set(rows))
    print(f"최신 {latest}회, 저장된 회차 {len(rows)}개, 받을 회차 {len(missing)}개", flush=True)

    while missing:
        target = missing[-1]
        # center=c 는 c-5 ~ c+4 회를 돌려준다. target 을 맨 위에 두어 새 회차를 10개씩 받는다.
        got = fetch_window(max(1, target - 4))
        if not any(r[0] == target for r in got):
            raise RuntimeError(f"{target}회를 받지 못함 (응답 회차: {[r[0] for r in got]})")
        for r in got:
            rows[r[0]] = r
        missing = sorted(set(range(1, latest + 1)) - set(rows))
        print(f"  {min(r[0] for r in got)}~{max(r[0] for r in got)}회 받음, 남은 회차 {len(missing)}개", flush=True)
        if missing and len(rows) % 100 < 10:
            save(out, rows, latest)  # 중간에 끊겨도 다음 실행이 이어서 받도록 가끔 저장한다

    if not args.no_verify:
        official = official_counts(latest)
        ours = our_counts(list(rows.values()))
        diff = {n: (ours[n], official.get(n)) for n in ours if ours[n] != official.get(n)}
        if diff:
            raise RuntimeError(f"공식 통계와 출현 횟수가 다름 (우리, 공식): {diff}")
        print(f"공식 통계와 번호별 출현 횟수 45개 모두 일치 (합계 {sum(ours.values())})")

    save(out, rows, latest)
    print(f"저장: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
