import json
import unittest
from pathlib import Path

from analyze import summarize
from economics import compare, threshold
from suite import tasks, turns, escalate


class BenchmarkTests(unittest.TestCase):
    def test_replay(self):
        self.assertEqual(len({x["question"] for x in tasks()}), 64)
        self.assertEqual(tasks(), tasks())
        for i in range(4):
            chain = list(turns(i))
            self.assertEqual(len(chain), 4)
            for (prev, answer), (current, _) in zip(chain, chain[1:]):
                self.assertEqual(current[:-2], prev)
                self.assertEqual(current[-2]["content"], answer)

    def test_schema(self):
        self.assertFalse(escalate("lookup", "22"))
        self.assertFalse(escalate("dispatch", "trace"))
        self.assertTrue(escalate("lookup", "22 units"))
        self.assertTrue(escalate("dispatch", "unknown"))
        self.assertTrue(escalate("filter", "22"))
        self.assertTrue(escalate("inventory", "22"))

    def test_boundary(self):
        self.assertEqual(threshold(20, 1, 3, 100, 1), (.1, 11))
        self.assertEqual(threshold(20, 1, 3, 100, .1), (.1, None))
        self.assertEqual(threshold(20, 3, 3, 100, 1), (None, None))
        self.assertEqual(threshold(20, 3, 2, 100, 1), (None, None))
        self.assertEqual(threshold(0, 1, 3, 100, 1), (0, 1))

    def test_published_run(self):
        stats = summarize(Path("evidence/20261222T020257Z"))
        self.assertEqual(stats, json.loads(Path("evidence/metrics.json").read_text()))
        self.assertEqual(stats["cold"]["cached"], 0)
        self.assertGreater(stats["reuse"]["cached"], 0)
        self.assertEqual(stats["route"]["n"], stats["base"]["n"])
        for key in ("base", "fp8", "small", "route"):
            self.assertEqual(stats[key]["unique"], 64)
        self.assertTrue(all(m["truncated"] == 0 for m in stats.values()))
        cases = compare(stats, json.loads(Path("pricing.json").read_text()))
        self.assertEqual(len(cases), 24)
        for c in cases:
            if c["first"] is not None:
                self.assertLessEqual(c["first"]-1, c["capacity"]*c["equality"])
                self.assertGreater(c["first"], c["capacity"]*c["equality"])
                self.assertLessEqual(c["first"], c["capacity"]*c["limit"])


if __name__ == "__main__":
    unittest.main()
