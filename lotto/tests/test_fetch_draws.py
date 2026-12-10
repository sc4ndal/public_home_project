"""fetch_draws.py 의 응답 해석과 검증, 저장 형식을 확인한다 (네트워크 없이)."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import fetch_draws  # noqa: E402

ITEM = {
    "ltEpsd": 1, "tm1WnNo": 10, "tm2WnNo": 23, "tm3WnNo": 29, "tm4WnNo": 33, "tm5WnNo": 37, "tm6WnNo": 40,
    "bnsWnNo": 16, "ltRflYmd": "20021207", "rnk1WnNope": 0, "rnk1WnAmt": 0,
}


class ParseItemTest(unittest.TestCase):
    def test_parses_api_item(self):
        self.assertEqual(fetch_draws.parse_item(ITEM), [1, "2002-12-07", 10, 23, 29, 33, 37, 40, 16, 0, 0])

    def test_sorts_numbers(self):
        item = dict(ITEM, tm1WnNo=40, tm6WnNo=10)
        self.assertEqual(fetch_draws.parse_item(item)[2:8], [10, 23, 29, 33, 37, 40])

    def test_rejects_duplicate_numbers(self):
        with self.assertRaises(ValueError):
            fetch_draws.parse_item(dict(ITEM, tm2WnNo=10))

    def test_rejects_out_of_range(self):
        with self.assertRaises(ValueError):
            fetch_draws.parse_item(dict(ITEM, tm6WnNo=46))

    def test_rejects_bonus_inside_main_numbers(self):
        with self.assertRaises(ValueError):
            fetch_draws.parse_item(dict(ITEM, bnsWnNo=23))

    def test_rejects_non_saturday(self):
        with self.assertRaises(ValueError):
            fetch_draws.parse_item(dict(ITEM, ltRflYmd="20021208"))


class SaveLoadTest(unittest.TestCase):
    def test_round_trip(self):
        rows = {1: fetch_draws.parse_item(ITEM), 2: [2, "2002-12-14", 9, 13, 21, 25, 32, 42, 2, 1, 2002006800]}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "draws.json"
            fetch_draws.save(path, rows, 2)
            doc = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(doc["fields"], fetch_draws.FIELDS)
            self.assertEqual(doc["latest"], 2)
            self.assertEqual(doc["latestDate"], "2002-12-14")
            self.assertEqual(fetch_draws.load(path), rows)

    def test_counts(self):
        rows = [fetch_draws.parse_item(ITEM)]
        counts = fetch_draws.our_counts(rows)
        self.assertEqual(sum(counts.values()), 6)
        self.assertEqual(counts[10], 1)
        self.assertEqual(counts[16], 0)


class CommittedDataTest(unittest.TestCase):
    def test_committed_file_is_valid(self):
        path = Path(__file__).resolve().parent.parent / "site" / "data" / "draws.json"
        rows = fetch_draws.load(path)
        self.assertEqual(sorted(rows), list(range(1, len(rows) + 1)))
        for row in rows.values():
            item = {"ltEpsd": row[0], "ltRflYmd": row[1].replace("-", ""), "bnsWnNo": row[8], "rnk1WnNope": row[9], "rnk1WnAmt": row[10]}
            item.update({f"tm{i}WnNo": row[1 + i] for i in range(1, 7)})
            self.assertEqual(fetch_draws.parse_item(item), row)


if __name__ == "__main__":
    unittest.main()
