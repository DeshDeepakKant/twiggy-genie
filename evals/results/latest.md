Model `deepseek/deepseek-v4.1-flash`, 2026-12-22.

| Measure | Sample intents | Our multi-turn scenarios |
| --- | --- | --- |
| Tasks passed | 38 of 40 | 10 of 10 |
| Constraint violations | 0 | counted as failures |
| Tool calls per task | 3.5 | 4.6 |
| Reply time, median and 95th percentile | 1.7 s, 3.6 s | 1.9 s, 3.9 s |
| Tokens per task, in and out | 24388, 337 | 27606, 388 |
| Cost per task, at most | $0.0077 | $0.0087 |

Failures:

- 26 (Mumbai) "egg fried rice please": offered "veg fried rice", which nobody sells
- 33 (Delhi) "egg fried rice please": offered "veg fried rice", which nobody sells
