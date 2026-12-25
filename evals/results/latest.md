Model `gemini-3.5-flash-lite`, 2026-12-26.

| Measure | Sample intents | Our multi-turn scenarios |
| --- | --- | --- |
| Tasks passed | 39 of 40 | 11 of 11 |
| Constraint violations | 0 | counted as failures |
| Tool calls per task | 4.2 | 4.8 |
| Reply time, median and 95th percentile | 1.6 s, 4.1 s | 2.1 s, 2.8 s |
| Tokens per task, in and out | 23805, 178 | 26023, 185 |
| Cost per task, at most | $0.0076 | $0.0083 |

Failures:

- 12 (Chennai) "egg fried rice please": ordered 2 of one dish, not 1; did not name the total ₹368: "Nothing is ordered yet because the cart changed. Your cart now has 2 Schezwan Fried Rice (Combo) for a total of ₹388. Shall I place the order?"
