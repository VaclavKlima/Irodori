# Edited Photo feedback — PR #252, round 2

[Issue #46](https://github.com/VaclavKlima/Irodori/issues/46) ·
[review 6449201391](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6449201391) ·
[first review](edited-preview-review.md) ·
[measured changes: 0bb1fef → 0b264ba](https://github.com/VaclavKlima/Irodori/compare/0bb1fef5794a9fa3f11918e34be7deda0b3b46da...0b264ba728512c363256466ac80c7b4e4ece1c08)

[Paired results](#paired-observations) · [Measurements](#method-and-provenance) ·
[Review fixes](#regression-map) · [Tests and reproduction](#gates-and-reproduction)

Next: [Round 3 — masked RAW response, consecutive Depth edits and native refinement](edited-preview-round-3.md).

## What changed for a photographer

In the original build you could already drag Exposure over a JPEG with
Texture. The problem was the **end** of the drag: if the last movement
reversed the edit, the old, wrong-sign image could remain until the normal
replacement arrived. Now release submits that last value on the same
ordered GL queue. The local sliders can use that path too. The image
doesn't have to disappear while the next ordered result is calculated.
In the RAW Depth Blur tool's Photo view at Fit, the photograph now
changes as you drag focus or background radius. The live image is
for display only. It needs a prepared depth map and enough memory;
it does not replace the full-quality render.

On the M4 Pro, with the corrected observer:

- **Exposure with Texture (C):** the median last-input wait for the
  right value fell from **1,899.5 to 24.6 ms**. Normal quality still took
  **1,689.5 ms**, down 210 ms. The two builds were already close while
  moving (266 vs 267 visible results per 288 inputs). All six final drags
  cleared both C goals and both stretch goals. The worst gap was 44.5 ms;
  the worst per-drag p95 was 28.5 ms. Repeated held frames did not count.
- **Local changes with Texture:** 0 → **966** visible results per 1,170
  inputs, no hidden or stale samples on the new path. All 48 final drags
  displayed the last value before normal. Three Texture roots at 24 MP
  went from no response to **50.4/s**, but full detail still took 6.14 s.
- **Depth Photo:** 0 → **112** results per 129 inputs. The first matching
  focus and radius values took 25.9 and 41.7 ms respectively, instead
  of waiting over seven seconds. Normal focus took 7.18 s; radius took
  **51 ms longer** at 7.28 s, with an 8.09 s maximum. The highest
  sampled working-set sum increased by about 88 MiB in this group.
- **RAW and navigation:** D's release coverage check fell from 61.0 to
  13.6 ms. The photo still moved only about ten times per second, with
  one **185.8 ms** reversal. Unseen toggles improved from 282 to 257 ms.
  The six-photo warm return **worsened from 61.4 to 67.1 ms**, and the
  median blank interval remained six sampled frames. No new wrong-photo
  frame appeared. Opening a saved blur remained slow: [three extra cold
  pairs](#rechecking-saved-blur-on-a-cold-open) showed a 484 ms increase
  in median time to native detail, with mixed results across pairs.
- **Not all controls improved.** On A, median throughput fell 3%. B's
  second drag had a 112.3 ms gap. First activation still exceeded 100 ms
  of silence on nine of twelve neutral Exposure drags, despite much less
  packing. Of 126 measured drags, six fell below 30/s and 41 missed the
  33 ms p95 target. See [every miss](#every-per-drag-miss).

All **120 paired settled image captures** matched their controls. That
is not proof of every pixel on every camera. The two 15% cross-build preview checks
passed, but **HDR continuous Fit Exposure and cold GPU vs legacy still
failed**. This report does not claim complete performance acceptance.

The Mac locked after the baseline and slept repeatedly. The locked-screen
renderer diagnostics and interrupted runs are **not included** in the
foreground results. I kept the native focus check, then repeated the
measurements on the unlocked machine.

## Paired observations

The foreground pairs below use the original branch head and `0b264ba`.
The alternating order under `artifacts/verification/playwright-r2-` was
`base-f1`, `trial-f1`, `base-f2`, `trial-f2`, `base-f3`, `trial-f3`.
Each run selected 13 tests in one worker. The only expected red case
in the old application is the new earlier/later-root assertion on the
last local Saturation value. The observer stores all four drags before
making that assertion.

| Key                       | Recipe                                                                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| A                         | Flamingo JPEG, no local edits                                                                         |
| B                         | Same image with the four-root mask stack, Texture off                                                 |
| C                         | B with Texture +25                                                                                    |
| D                         | Sony RAW with the range-mask stack, reference arithmetic                                              |
| Active / Neutral          | Local Light (Exposure) and Color (Saturation); no Texture; selected root starts with contrast +10 / 0 |
| Texture / earlier / later | Local controls on the Texture root / a root processed before it / a root processed after it           |
| C amount / 24 MP          | Live Texture strength on C / a generated large raster with only Texture roots                         |
| Focus / radius            | Two separate edits in the Depth Blur tool's Photo view                                                |
| Eye                       | Mask visibility toggles grouped by actual source of the first matching presentation                   |

“First final” is time from the last input to the first matching value,
including any result just before release. “Normal” is time from that
same input to the matching full-quality surface. A faster first result
does not imply a faster save, native handoff or export. Times are rounded
independently. The 100 ms goal applies to the **maximum silence of each
drag**, not its median latency.

Medians of **per-drag** results; spread is min–max. Δ is after minus before, in the stated units. A signed percentage uses the before median (N/A for a zero denominator). Better/worse is direction only, not a significance test. A–D have two directions per complete profile pair. Active intervals end at release. All three final pairs have complete measurements. The baseline regression assertion after all four mixed drags is deliberately retained; its readings are complete.

| Workload              | Metric         | Before |  After |       Δ |    Δ % | N per arm | Before → after range          | Verdict |
| --------------------- | -------------- | -----: | -----: | ------: | -----: | --------: | ----------------------------- | ------- |
| A                     | Updates/s      |   58.9 |   57.1 |    -1.8 |    -3% |         6 | 44.1–59.1 → 52.6–59.1         | Worse   |
| A                     | Gap ms         |   28.3 |   32.6 |    +4.4 | +15.6% |         6 | 27.5–45.8 → 27.9–42.2         | Worse   |
| A                     | First final ms |   17.4 |   17.6 |    +0.1 |  +0.6% |         6 | 15.4–18.1 → 17.4–19.2         | Worse   |
| A                     | Normal ms      |  145.2 |  138.1 |    -7.1 |  -4.9% |         6 | 133.3–167.8 → 132.4–150.4     | Better  |
| B                     | Updates/s      |   54.6 |   55.1 |    +0.5 |  +0.9% |         6 | 45.4–58.9 → 37.4–56.3         | Better  |
| B                     | Gap ms         |     77 |   68.8 |    -8.3 | -10.7% |         6 | 27.1–92.6 → 49.6–112.3        | Better  |
| B                     | First final ms |   18.8 |   18.3 |    -0.4 |  -2.4% |         6 | 17.5–24.9 → 17–25.9           | Better  |
| B                     | Normal ms      |  251.1 |  245.2 |    -5.9 |  -2.3% |         6 | 243.7–274.7 → 223.6–259.1     | Better  |
| C                     | Updates/s      |   56.4 |   56.5 |    +0.1 |  +0.1% |         6 | 53.9–56.6 → 53–57.7           | Better  |
| C                     | Gap ms         |   44.2 |   43.4 |    -0.8 |  -1.8% |         6 | 36.5–45.5 → 33.6–44.5         | Better  |
| C                     | First final ms | 1899.5 |   24.6 | -1874.9 | -98.7% |         6 | 1857.7–1990.5 → 24.2–32.1     | Better  |
| C                     | Normal ms      | 1899.5 | 1689.5 |    -210 | -11.1% |         6 | 1857.7–1990.5 → 1657.8–1733.5 | Better  |
| D                     | Updates/s      |     10 |   10.1 |    +0.1 |    +1% |         6 | 10–10.1 → 10–10.1             | Better  |
| D                     | Gap ms         |  110.1 |  107.7 |    -2.4 |  -2.2% |         6 | 102.8–111.9 → 99.1–111.1      | Better  |
| D                     | First final ms |  355.3 |  308.1 |   -47.2 | -13.3% |         6 | 342.7–366.6 → 300.6–322.7     | Better  |
| D                     | Normal ms      |  355.3 |  308.1 |   -47.2 | -13.3% |         6 | 342.7–366.6 → 300.6–322.7     | Better  |
| Active 1 Exposure     | Updates/s      |   57.8 |   52.9 |    -4.8 |  -8.3% |         3 | 55.8–57.9 → 45.6–55.2         | Worse   |
| Active 1 Saturation   | Updates/s      |   52.8 |   55.2 |    +2.4 |  +4.5% |         3 | 52.4–55.2 → 52.5–55.4         | Better  |
| Active 4 Exposure     | Updates/s      |   50.5 |   55.2 |    +4.8 |  +9.4% |         3 | 45.5–55.9 → 52.5–55.6         | Better  |
| Active 4 Saturation   | Updates/s      |     51 |   55.3 |    +4.3 |  +8.3% |         3 | 50–55.1 → 55.1–57.3           | Better  |
| Active 8 Exposure     | Updates/s      |   52.4 |   52.4 |       0 |     0% |         3 | 50–53.6 → 50–52.8             | Flat    |
| Active 8 Saturation   | Updates/s      |   47.5 |     55 |    +7.5 | +15.8% |         3 | 46.1–53.3 → 47.8–57.7         | Better  |
| Active 16 Exposure    | Updates/s      |   39.9 |   37.7 |    -2.1 |  -5.3% |         3 | 37.8–40.3 → 37.7–40.1         | Worse   |
| Active 16 Exposure    | Gap ms         |   32.7 |   43.8 |   +11.1 | +33.9% |         3 | 32.5–33.2 → 33.2–45.5         | Worse   |
| Active 16 Exposure    | First final ms |   76.9 |   82.5 |    +5.6 |  +7.3% |         3 | 76.9–90.8 → 75.7–90.6         | Worse   |
| Active 16 Exposure    | Normal ms      |  244.8 |  241.9 |    -2.9 |  -1.2% |         3 | 235.2–256.8 → 241.6–248.4     | Better  |
| Active 16 Saturation  | Updates/s      |   37.6 |   38.4 |    +0.8 |  +2.1% |         3 | 35.1–37.7 → 35–39.9           | Better  |
| Neutral 1 Exposure    | Updates/s      |   42.6 |   45.1 |    +2.5 |  +5.9% |         3 | 37.7–45.5 → 42.7–47.8         | Better  |
| Neutral 1 Saturation  | Updates/s      |   55.1 |   50.7 |    -4.4 |    -8% |         3 | 54.9–55.4 → 47.7–57.3         | Worse   |
| Neutral 4 Exposure    | Updates/s      |   38.3 |     40 |    +1.7 |  +4.5% |         3 | 30–39.9 → 37.7–40.5           | Better  |
| Neutral 4 Saturation  | Updates/s      |   50.3 |     55 |    +4.7 |  +9.3% |         3 | 50.3–53 → 53–55.1             | Better  |
| Neutral 8 Exposure    | Updates/s      |   37.9 |   42.5 |    +4.6 | +12.1% |         3 | 35.2–40 → 32.6–45.7           | Better  |
| Neutral 8 Saturation  | Updates/s      |   55.3 |   52.5 |    -2.8 |    -5% |         3 | 52.8–55.5 → 50.1–53           | Worse   |
| Neutral 16 Exposure   | Updates/s      |   30.2 |   30.1 |    -0.1 |  -0.3% |         3 | 30.1–30.5 → 30–30.3           | Worse   |
| Neutral 16 Exposure   | Gap ms         |  113.1 |  112.2 |    -0.9 |  -0.8% |         3 | 104–117.6 → 94.9–113.2        | Better  |
| Neutral 16 Exposure   | First final ms |  135.2 |  149.3 |   +14.1 | +10.4% |         3 | 133.5–141.8 → 133.4–150.5     | Worse   |
| Neutral 16 Exposure   | Normal ms      |  251.5 |  251.9 |    +0.4 |  +0.2% |         3 | 242.1–266.7 → 250.4–284.4     | Worse   |
| Neutral 16 Saturation | Updates/s      |   37.3 |   37.5 |    +0.2 |  +0.5% |         3 | 35.4–40 → 32.8–39.8           | Better  |
| Texture 1 Exposure    | Updates/s      |      0 |   55.5 |   +55.5 |    N/A |         3 | 0–0 → 48.8–57.9               | Better  |
| Texture 1 Saturation  | Updates/s      |      0 |   55.3 |   +55.3 |    N/A |         3 | 0–0 → 55.2–58                 | Better  |
| Texture 4 Exposure    | Updates/s      |      0 |   47.7 |   +47.7 |    N/A |         3 | 0–0 → 45.9–55.4               | Better  |
| Texture 4 Saturation  | Updates/s      |      0 |   52.7 |   +52.7 |    N/A |         3 | 0–0 → 42.5–52.7               | Better  |
| Texture 8 Exposure    | Updates/s      |      0 |   50.2 |   +50.2 |    N/A |         3 | 0–0 → 47.5–50.6               | Better  |
| Texture 8 Saturation  | Updates/s      |      0 |   51.1 |   +51.1 |    N/A |         3 | 0–0 → 50.2–53.6               | Better  |
| Texture 16 Exposure   | Updates/s      |      0 |   45.1 |   +45.1 |    N/A |         3 | 0–0 → 37.6–45.3               | Better  |
| Texture 16 Exposure   | Gap ms         |  398.9 |     34 |  -364.9 | -91.5% |         3 | 398.1–399.2 → 32.4–44.4       | Better  |
| Texture 16 Exposure   | First final ms | 1819.7 |   30.5 | -1789.2 | -98.3% |         3 | 1817.2–1825.8 → 24.9–35.5     | Better  |
| Texture 16 Exposure   | Normal ms      | 1819.7 | 1547.6 |  -272.1 |   -15% |         3 | 1817.2–1825.8 → 1536.7–1554.2 | Better  |
| Texture 16 Saturation | Updates/s      |      0 |   40.1 |   +40.1 |    N/A |         3 | 0–0 → 40–40.2                 | Better  |
| C amount              | Updates/s      |      0 |   54.1 |   +54.1 |    N/A |         3 | 0–0 → 52.7–54.4               | Better  |
| C amount              | Gap ms         |  397.2 |   34.2 |    -363 | -91.4% |         3 | 396.4–397.5 → 25.4–47         | Better  |
| C amount              | First final ms |   1818 |   25.3 | -1792.7 | -98.6% |         3 | 1791–1851.1 → 24.2–25.8       | Better  |
| C amount              | Normal ms      |   1818 | 1596.2 |  -221.8 | -12.2% |         3 | 1791–1851.1 → 1571.1–1619.2   | Better  |
| earlier Exposure      | Updates/s      |      0 |   49.4 |   +49.4 |    N/A |         3 | 0–0 → 49.3–54.1               | Better  |
| earlier Saturation    | Updates/s      |      0 |     48 |     +48 |    N/A |         3 | 0–0 → 47.8–55.6               | Better  |
| later Exposure        | Updates/s      |      0 |   50.1 |   +50.1 |    N/A |         3 | 0–0 → 47.7–51                 | Better  |
| later Saturation      | Updates/s      |      0 |   55.2 |   +55.2 |    N/A |         3 | 0–0 → 55–55.3                 | Better  |
| 24 MP ×1              | Updates/s      |      0 |   51.8 |   +51.8 |    N/A |         3 | 0–0 → 40.4–52                 | Better  |
| 24 MP ×2              | Updates/s      |      0 |   55.3 |   +55.3 |    N/A |         3 | 0–0 → 54.3–55.4               | Better  |
| 24 MP ×3              | Updates/s      |      0 |   50.4 |   +50.4 |    N/A |         3 | 0–0 → 50.4–55.5               | Better  |
| 24 MP ×3              | Gap ms         |  397.1 |   35.9 |  -361.2 |   -91% |         3 | 396.8–398.2 → 28.3–37.6       | Better  |
| 24 MP ×3              | First final ms | 6542.7 |   26.9 | -6515.8 | -99.6% |         3 | 6487–6609.7 → 16.7–27.6       | Better  |
| 24 MP ×3              | Normal ms      | 6542.7 | 6135.6 |  -407.1 |  -6.2% |         3 | 6487–6609.7 → 6084.1–6276.6   | Better  |
| focus                 | Updates/s      |      0 |   48.4 |   +48.4 |    N/A |         3 | 0–0 → 48–50.6                 | Better  |
| focus                 | Gap ms         |  391.1 |   44.5 |  -346.6 | -88.6% |         3 | 389.8–399.6 → 33.7–48.8       | Better  |
| focus                 | First final ms | 7318.3 |   25.9 | -7292.4 | -99.6% |         3 | 7124.4–7337.8 → 25.4–32.4     | Better  |
| focus                 | Normal ms      | 7318.3 | 7177.8 |  -140.5 |  -1.9% |         3 | 7124.4–7337.8 → 7122.7–7250   | Better  |
| radius                | Updates/s      |      0 |   44.8 |   +44.8 |    N/A |         3 | 0–0 → 44.8–44.8               | Better  |
| radius                | Gap ms         |  391.8 |   36.1 |  -355.7 | -90.8% |         3 | 390.6–396 → 34.1–40.4         | Better  |
| radius                | First final ms | 7226.9 |   41.7 | -7185.2 | -99.4% |         3 | 7016.6–7535.5 → 40.8–49.2     | Better  |
| radius                | Normal ms      | 7226.9 | 7277.5 |   +50.6 |  +0.7% |         3 | 7016.6–7535.5 → 7227.3–8089.7 | Worse   |

| Workload               | Metric           | Before |  After |     Δ |   Δ % | N per arm | Before → after range          | Verdict |
| ---------------------- | ---------------- | -----: | -----: | ----: | ----: | --------: | ----------------------------- | ------- |
| Six first              | First display ms |    820 |  810.7 |  -9.3 | -1.1% |        18 | 743.3–866.6 → 716.8–856.1     | Better  |
| Six first              | Hidden frames    |   96.5 |   95.5 |    -1 |   -1% |        18 | 88–103 → 84–101               | Better  |
| Six display-transition | First display ms |   66.3 |   66.7 |  +0.4 | +0.6% |        18 | 59.3–870.3 → 58–855.5         | Worse   |
| Six display-transition | Hidden frames    |      6 |      6 |     0 |    0% |        18 | 5–103 → 5–101                 | Flat    |
| Six return             | First display ms |   61.4 |   67.1 |  +5.7 | +9.3% |        18 | 59.1–68.8 → 58.9–68.5         | Worse   |
| Six return             | Hidden frames    |      6 |      6 |     0 |    0% |        18 | 5–7 → 5–7                     | Flat    |
| Six restore-fence      | Restore fence ms |  240.9 |  233.4 |  -7.5 | -3.1% |         3 | 239.7–241.6 → 232.9–234.6     | Better  |
| Six restart            | First display ms |   65.7 |   67.7 |    +2 |   +3% |        18 | 59.1–70.3 → 58.4–71.5         | Worse   |
| Six restart            | Hidden frames    |      6 |      6 |     0 |    0% |        18 | 5–7 → 5–7                     | Flat    |
| Saved blur + Exposure  | Edited Fit ms    |    215 |  233.3 | +18.3 | +8.5% |         3 | 208.3–235.6 → 224.5–236.1     | Worse   |
| Saved blur + Exposure  | Native ms        |   2244 | 2304.7 | +60.7 | +2.7% |         3 | 2201.9–2363.8 → 2252.8–2342.9 | Worse   |
| Eye interactive-fit    | First display ms |  281.7 |  257.4 | -24.3 | -8.6% |        12 | 238.6–312.6 → 221.7–304.1     | Better  |
| Eye interactive-fit    | Native ms        | 4061.7 | 4028.6 | -33.1 | -0.8% |         6 | 3671.6–4803.1 → 3676.8–4461.7 | Better  |
| Eye gpu                | First display ms |   25.1 |     25 |  -0.1 | -0.2% |        12 | 23.5–67.9 → 23.2–76.3         | Better  |
| Eye gpu                | Native ms        | 1429.1 | 1404.8 | -24.3 | -1.7% |         9 | 1371.8–1485.1 → 1353.8–1528.6 | Better  |
| Eye fit-cache          | First display ms |     67 |   65.7 |  -1.3 | -1.9% |         6 | 61.1–74 → 65–77.8             | Better  |

### Control detail and tails

Values in each cell are before → after. Times are milliseconds. Latencies and gaps are medians of per-drag statistics. Hidden/stale are totals across drags and release; held frames are not responses. A dash means not observed. Memory is the highest sampled sum of Electron working sets, in MiB.

| Workload              | Matches / inputs  | p50         | p95           | Max gap       | Reversal      | First final   | Normal          | Hidden / stale | Peak MiB    |
| --------------------- | ----------------- | ----------- | ------------- | ------------- | ------------- | ------------- | --------------- | -------------- | ----------- |
| A                     | 264/288 → 271/288 | 17.6 → 17.6 | 19.2 → 19.3   | 28.3 → 32.6   | 8.9 → 12.8    | 17.4 → 17.6   | 145.2 → 138.1   | 0/0 → 0/0      | 1254 → 1262 |
| B                     | 257/288 → 248/288 | 18.8 → 18.8 | 20.3 → 20.1   | 77 → 68.8     | 18.8 → 18.7   | 18.8 → 18.3   | 251.1 → 245.2   | 0/0 → 0/0      | 1369 → 1389 |
| C                     | 266/288 → 267/288 | 24.3 → 24.1 | 25.7 → 25.9   | 44.2 → 43.4   | 23.8 → 22.4   | 1899.5 → 24.6 | 1899.5 → 1689.5 | 0/0 → 0/0      | 2135 → 2126 |
| D                     | 48/288 → 48/288   | 104 → 104.1 | 112.8 → 111.4 | 110.1 → 107.7 | 106.8 → 109.2 | 355.3 → 308.1 | 355.3 → 308.1   | 0/0 → 0/0      | 1295 → 1292 |
| Active 1 Exposure     | 68/72 → 61/72     | 19.2 → 19.1 | 25.2 → 24.3   | 27.9 → 40.2   | 19 → 19.7     | 75.5 → 75.4   | 233.2 → 233.4   | 3/0 → 3/0      | 1361 → 1376 |
| Active 1 Saturation   | 64/72 → 65/72     | 19.2 → 19.1 | 20.7 → 20.4   | 33.2 → 44.8   | 19 → 19       | 68.3 → 67.3   | 235.3 → 216.6   | 3/0 → 3/0      | 1380 → 1394 |
| Active 4 Exposure     | 60/72 → 65/72     | 19.3 → 23.8 | 29.1 → 26.3   | 32.5 → 28.9   | 19.1 → 25.6   | 67.8 → 75.4   | 234.8 → 225     | 3/0 → 3/0      | 1483 → 1494 |
| Active 4 Saturation   | 62/72 → 67/72     | 19.1 → 19.2 | 28.4 → 26.7   | 30.2 → 29     | 24.9 → 18.9   | 67.4 → 75.4   | 225.4 → 233.6   | 3/0 → 3/0      | 1495 → 1517 |
| Active 8 Exposure     | 62/72 → 62/72     | 20.9 → 23.7 | 28.7 → 27.4   | 32.1 → 32.5   | 29 → 24.2     | 75.7 → 75.5   | 233.7 → 231.8   | 3/0 → 3/0      | 1539 → 1559 |
| Active 8 Saturation   | 58/72 → 64/72     | 23.9 → 25   | 32.3 → 27.5   | 40.8 → 29     | 27.6 → 25     | 75.3 → 74.8   | 226 → 231.9     | 2/0 → 3/0      | 1666 → 1645 |
| Active 16 Exposure    | 47/72 → 46/72     | 25.7 → 25.2 | 36.5 → 36.2   | 32.7 → 43.8   | 34.6 → 35.6   | 76.9 → 82.5   | 244.8 → 241.9   | 3/0 → 3/0      | 1727 → 1699 |
| Active 16 Saturation  | 44/72 → 45/72     | 26.6 → 25.7 | 44.6 → 37.1   | 47.5 → 33.1   | 41.5 → 36.8   | 83.6 → 82.1   | 233.9 → 248.3   | 3/0 → 3/0      | 1703 → 1676 |
| Neutral 1 Exposure    | 50/72 → 54/72     | 19.2 → 19.1 | 25.8 → 25.1   | 100.7 → 100.1 | 18.9 → 19.3   | 33.5 → 35.1   | 233.4 → 242.1   | 25/0 → 3/0     | 1366 → 1362 |
| Neutral 1 Saturation  | 66/72 → 62/72     | 19 → 19     | 27 → 23.5     | 32.8 → 30.5   | 19.9 → 17.9   | 68.6 → 67.2   | 226.3 → 241.7   | 3/0 → 3/0      | 1391 → 1375 |
| Neutral 4 Exposure    | 43/72 → 47/72     | 19.4 → 19.2 | 36.3 → 36.3   | 97.1 → 112    | 26.7 → 20.9   | 133.9 → 134.3 | 250.3 → 251.9   | 38/0 → 21/0    | 1446 → 1455 |
| Neutral 4 Saturation  | 61/72 → 65/72     | 19.4 → 20.4 | 26.4 → 26.7   | 43.5 → 31.3   | 19.1 → 19     | 68.6 → 73.5   | 223.7 → 215.9   | 3/0 → 3/0      | 1490 → 1476 |
| Neutral 8 Exposure    | 45/72 → 48/72     | 23.5 → 19.2 | 34.4 → 35.7   | 101.5 → 112.1 | 17.9 → 26.6   | 131.4 → 132.7 | 250.8 → 243.7   | 41/0 → 22/0    | 1543 → 1539 |
| Neutral 8 Saturation  | 65/72 → 62/72     | 24.4 → 25.2 | 27 → 27.1     | 33.7 → 32.3   | 24.9 → 25.7   | 75.1 → 67.5   | 235 → 233.7     | 3/0 → 3/0      | 1621 → 1641 |
| Neutral 16 Exposure   | 36/72 → 36/72     | 27.3 → 26.2 | 37.7 → 37.1   | 113.1 → 112.2 | 42.1 → 26.9   | 135.2 → 149.3 | 251.5 → 251.9   | 45/0 → 22/0    | 1687 → 1690 |
| Neutral 16 Saturation | 45/72 → 44/72     | 26.9 → 25.2 | 43.7 → 45     | 44.8 → 39.8   | 40.2 → 40.7   | 82.5 → 74.9   | 234.7 → 251     | 3/0 → 3/0      | 1651 → 1659 |
| Texture 1 Exposure    | 0/72 → 64/72      | — → 19.5    | — → 25.6      | 397.9 → 29.1  | — → 23.5      | 1650.2 → 26.5 | 1650.2 → 1404.5 | 339/0 → 0/0    | 2030 → 1983 |
| Texture 1 Saturation  | 0/72 → 67/72      | — → 19.5    | — → 26.1      | 400.1 → 29.5  | — → 19.6      | 1614.4 → 26.4 | 1614.4 → 1496   | 314/0 → 0/0    | 2071 → 2042 |
| Texture 4 Exposure    | 0/72 → 59/72      | — → 24.2    | — → 27.7      | 398.1 → 42.2  | — → 27.6      | 1676 → 28.2   | 1676 → 1475.7   | 335/0 → 0/0    | 2185 → 2124 |
| Texture 4 Saturation  | 0/72 → 59/72      | — → 23.8    | — → 25.1      | 390.5 → 46.2  | — → 23.7      | 1668.2 → 29.4 | 1668.2 → 1483   | 331/0 → 0/0    | 2213 → 2168 |
| Texture 8 Exposure    | 0/72 → 59/72      | — → 24.2    | — → 25.6      | 398 → 44.6    | — → 23.6      | 1684.1 → 31.3 | 1684.1 → 1478   | 340/0 → 0/0    | 2217 → 2154 |
| Texture 8 Saturation  | 0/72 → 61/72      | — → 24.4    | — → 29.1      | 400.6 → 41.4  | — → 24.4      | 1716.9 → 27.7 | 1716.9 → 1481.1 | 341/0 → 0/0    | 2194 → 2185 |
| Texture 16 Exposure   | 0/72 → 51/72      | — → 25      | — → 37.3      | 398.9 → 34    | — → 41.8      | 1819.7 → 30.5 | 1819.7 → 1547.6 | 374/0 → 0/0    | 2189 → 2182 |
| Texture 16 Saturation | 0/72 → 48/72      | — → 24.9    | — → 36.4      | 400 → 50.2    | — → 27.3      | 1802.7 → 28.8 | 1802.7 → 1541.6 | 369/0 → 0/0    | 2228 → 2179 |
| C amount              | 0/75 → 65/75      | — → 23.6    | — → 27.1      | 397.2 → 34.2  | — → 24.2      | 1818 → 25.3   | 1818 → 1596.2   | 356/0 → 0/0    | 1981 → 2006 |
| earlier Exposure      | 0/75 → 62/75      | — → 24.5    | — → 26.4      | 396.2 → 36.7  | — → 23.4      | 1917 → 24.7   | 1917 → 1829.6   | 398/0 → 0/0    | 2058 → 2040 |
| earlier Saturation    | 0/72 → 60/72      | — → 24.3    | — → 33.5      | 399.5 → 37.7  | — → 24.7      | 1900.5 → 25.3 | 1900.5 → 1703   | 394/0 → 0/0    | 2159 → 2134 |
| later Exposure        | 0/72 → 59/72      | — → 24.5    | — → 28.4      | 399.7 → 36.1  | — → 19.3      | 1915.3 → 24.6 | 1915.3 → 1737.1 | 401/0 → 0/0    | 2200 → 2210 |
| later Saturation      | 0/75 → 66/75      | — → 19.5    | — → 26.2      | 398.2 → 32.1  | — → 19.3      | 1932.5 → 24.9 | 1932.5 → 1718.3 | 401/0 → 0/0    | 2260 → 2246 |
| 24 MP ×1              | 0/75 → 58/75      | — → 19      | — → 27.5      | 404 → 44.4    | — → 19.5      | 5180.8 → 16.4 | 5180.8 → 4751   | 1065/0 → 0/0   | 3407 → 3628 |
| 24 MP ×2              | 0/75 → 66/75      | — → 19      | — → 23.9      | 399.3 → 33.2  | — → 18.6      | 5874.4 → 16.8 | 5874.4 → 5478.1 | 1327/0 → 0/0   | 3975 → 3996 |
| 24 MP ×3              | 0/75 → 62/75      | — → 19      | — → 25.6      | 397.1 → 35.9  | — → 19.1      | 6542.7 → 26.9 | 6542.7 → 6135.6 | 1564/0 → 0/0   | 3959 → 3955 |
| focus                 | 0/66 → 58/66      | — → 25.1    | — → 41.7      | 391.1 → 44.5  | — → 24.8      | 7318.3 → 25.9 | 7318.3 → 7177.8 | 2600/0 → 0/0   | 1281 → 1369 |
| radius                | 0/63 → 54/63      | — → 24.8    | — → 32.7      | 391.8 → 36.1  | — → 22        | 7226.9 → 41.7 | 7226.9 → 7277.5 | 2594/0 → 0/0   | 1263 → 1347 |

120 matching and 0 differing paired settled pixel witnesses. These are hashes of WebGL PNG captures or, for D, a central compositor sample, not all underlying floating-point words. Depth has a separate test.

### Every per-drag miss

Consecutive numbers are chronological drags within a workload, one-based. A dash means no misses. 20/s and 100 ms are the C goals; 30/s and 33 ms p95 are separate stretch goals. A missing p95 cannot satisfy 33 ms.

| Workload              | Before <20/s     | After <20/s      | Before >100 ms   | After >100 ms | Before <30/s     | After <30/s      | Before p95 >33 ms or absent | After p95 >33 ms or absent |
| --------------------- | ---------------- | ---------------- | ---------------- | ------------- | ---------------- | ---------------- | --------------------------- | -------------------------- |
| A                     | —                | —                | —                | —             | —                | —                | —                           | —                          |
| B                     | —                | —                | —                | 2             | —                | —                | —                           | —                          |
| C                     | —                | —                | —                | —             | —                | —                | —                           | —                          |
| D                     | 1, 2, 3, 4, 5, 6 | 1, 2, 3, 4, 5, 6 | 1, 2, 3, 4, 5, 6 | 1, 3, 4, 5, 6 | 1, 2, 3, 4, 5, 6 | 1, 2, 3, 4, 5, 6 | 1, 2, 3, 4, 5, 6            | 1, 2, 3, 4, 5, 6           |
| Active 1 Exposure     | —                | —                | —                | —             | —                | —                | —                           | —                          |
| Active 1 Saturation   | —                | —                | —                | —             | —                | —                | —                           | —                          |
| Active 4 Exposure     | —                | —                | —                | —             | —                | —                | 2                           | —                          |
| Active 4 Saturation   | —                | —                | —                | —             | —                | —                | —                           | —                          |
| Active 8 Exposure     | —                | —                | —                | —             | —                | —                | —                           | —                          |
| Active 8 Saturation   | —                | —                | —                | —             | —                | —                | 3                           | 2                          |
| Active 16 Exposure    | —                | —                | —                | —             | —                | —                | 1, 2, 3                     | 1, 2, 3                    |
| Active 16 Saturation  | —                | —                | —                | —             | —                | —                | 1, 2, 3                     | 1, 2, 3                    |
| Neutral 1 Exposure    | —                | —                | 1, 2, 3          | 2, 3          | —                | —                | —                           | —                          |
| Neutral 1 Saturation  | —                | —                | —                | —             | —                | —                | —                           | —                          |
| Neutral 4 Exposure    | —                | —                | 1                | 1, 2, 3       | —                | —                | 1, 2, 3                     | 1, 2, 3                    |
| Neutral 4 Saturation  | —                | —                | —                | —             | —                | —                | —                           | —                          |
| Neutral 8 Exposure    | —                | —                | 2, 3             | 1, 2          | —                | —                | 1, 2                        | 1, 2, 3                    |
| Neutral 8 Saturation  | —                | —                | —                | —             | —                | —                | —                           | —                          |
| Neutral 16 Exposure   | —                | —                | 1, 2, 3          | 2, 3          | —                | —                | 1, 2, 3                     | 1, 2, 3                    |
| Neutral 16 Saturation | —                | —                | —                | —             | —                | —                | 1, 2, 3                     | 1, 2, 3                    |
| Texture 1 Exposure    | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | —                          |
| Texture 1 Saturation  | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | —                          |
| Texture 4 Exposure    | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | 3                          |
| Texture 4 Saturation  | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | —                          |
| Texture 8 Exposure    | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | 3                          |
| Texture 8 Saturation  | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | 2                          |
| Texture 16 Exposure   | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | 1, 2, 3                    |
| Texture 16 Saturation | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | 1, 3                       |
| C amount              | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | 1                          |
| earlier Exposure      | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | —                          |
| earlier Saturation    | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | 1, 3                       |
| later Exposure        | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | 3                          |
| later Saturation      | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | —                          |
| 24 MP ×1              | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | —                          |
| 24 MP ×2              | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | —                          |
| 24 MP ×3              | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | —                          |
| focus                 | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | 1, 2, 3                    |
| radius                | 1, 2, 3          | —                | 1, 2, 3          | —             | 1, 2, 3          | —                | 1, 2, 3                     | 2                          |

Before C, in order: 53.9, 56.5, 53.9, 56.4, 56.4, 56.6 updates/s; gaps 36.5, 44.3, 45.5, 44.1, 44.5, 42.7 ms; p95 26.1, 25.4, 25.2, 25.7, 25.7, 26.2 ms.

After C, in order: 57.7, 56.4, 56.5, 53, 56.5, 55.3 updates/s; gaps 33.6, 44.2, 43.2, 43.6, 44.5, 43.1 ms; p95 25.4, 26, 25.2, 28.5, 25.9, 25.8 ms.

### RAW reference timings and handoff costs

Host timing in milliseconds. There is no GPU timestamp query or profiling build in this comparison. The tile fence includes all queued work, not just color math. Coverage is the main-process request on release. The other clocks can overlap; do not sum them.

| Workload | Metric                 | Before | After |     Δ |     Δ % | N per arm | Before → after range      | Verdict |
| -------- | ---------------------- | -----: | ----: | ----: | ------: | --------: | ------------------------- | ------- |
| D        | Completed frame ms     |  89.55 |  90.9 | +1.35 |  +1.51% |        48 | 85.6–94.4 → 86.9–95       | Slower  |
| D        | Queue age ms           |   8.65 |   4.6 | -4.05 | -46.82% |        48 | 0–19.7 → 0–16.1           | Faster  |
| D        | Intermediate fences ms |   62.6 | 62.75 | +0.15 |  +0.24% |        48 | 59.4–68 → 59.7–65.8       | Slower  |
| D        | Offscreen fence ms     |    0.1 |   0.1 |     0 |      0% |        48 | 0–4.5 → 0–5.2             | Flat    |
| D        | Recovery map ms        |    0.9 |   0.9 |     0 |      0% |        48 | 0.7–5.7 → 0.7–6           | Flat    |
| D        | Blit fence ms          |    0.9 |   0.9 |     0 |      0% |        48 | 0.4–5.7 → 0.7–6.1         | Flat    |
| D        | Unattributed ms        |   23.5 |  23.6 |  +0.1 |  +0.43% |        48 | 22.8–28.7 → 22.6–28.3     | Slower  |
| D        | Coverage check ms      |  60.98 | 13.58 | -47.4 | -77.73% |         6 | 59.89–62.16 → 11.88–15.36 | Faster  |
| D        | Reversal ms            | 106.75 | 109.2 | +2.45 |   +2.3% |         6 | 103.3–111.4 → 103–185.8   | Slower  |

### Release and navigation checks

History is measured from pointer-up to the revision event. A hidden sample is an animation frame without a visible checked surface, not a millisecond. Full detail is intentionally not awaited on every eye change. The partial-parent control suppresses the early offer. These samples are separate from the direct restore and profile-cold results.

| Workload               | Metric                   | Before |  After |      Δ |    Δ % | N per arm | Before → after range          | Verdict |
| ---------------------- | ------------------------ | -----: | -----: | -----: | -----: | --------: | ----------------------------- | ------- |
| A                      | History event ms         |   4.65 |   4.45 |   -0.2 |  -4.3% |         6 | 3.5–6.6 → 4–6.1               | Faster  |
| B                      | History event ms         |      8 |   8.75 |  +0.75 | +9.38% |         6 | 5–8.9 → 7.6–10.1              | Slower  |
| C                      | History event ms         |    7.1 |   6.75 |  -0.35 | -4.93% |         6 | 6.4–8.2 → 5.4–7.6             | Faster  |
| D                      | History event ms         |    5.4 |   5.25 |  -0.15 | -2.78% |         6 | 4.6–5.8 → 3.7–5.5             | Faster  |
| eye-interactive-fit    | Save event ms            |  20.85 |  19.95 |   -0.9 | -4.32% |        12 | 13.3–35.3 → 13.6–33           | Faster  |
| eye-interactive-fit    | After save to visible ms |  259.8 | 233.55 | -26.25 | -10.1% |        12 | 223.6–279.4 → 208–271.1       | Faster  |
| eye-gpu                | Save event ms            |  15.85 |  15.75 |   -0.1 | -0.63% |        12 | 14.2–42.9 → 14.6–28.6         | Faster  |
| eye-gpu                | After save to visible ms |   9.55 |   9.35 |   -0.2 | -2.09% |        12 | 8.2–26.1 → 8.6–47.7           | Faster  |
| eye-fit-cache          | Save event ms            |  25.05 |  26.55 |   +1.5 | +5.99% |         6 | 21.1–46.2 → 21.8–29.6         | Slower  |
| eye-fit-cache          | After save to visible ms |   38.7 |   41.4 |   +2.7 | +6.98% |         6 | 27.8–45.7 → 36.1–55.7         | Slower  |
| Partial parent         | fitMs                    |  726.5 |  710.1 |  -16.4 | -2.26% |         3 | 715.9–741.6 → 707.4–711.8     | Faster  |
| Partial parent         | nativeMs                 | 7096.9 | 7087.9 |     -9 | -0.13% |         3 | 6941.4–8243.1 → 6919–7117.9   | Faster  |
| Partial parent, no Fit | nativeMs                 |   7304 | 7158.7 | -145.3 | -1.99% |         3 | 6397.9–7595.8 → 7065.3–7166.4 | Faster  |

| Six-photo lap      | Hidden frames before → after | Prior frames | Stale frames |
| ------------------ | ---------------------------: | -----------: | -----------: |
| first              |                  1736 → 1702 |        3 → 0 |        0 → 0 |
| display-transition |                    394 → 385 |        6 → 6 |        0 → 0 |
| return             |                    108 → 109 |        5 → 9 |        0 → 0 |
| restart            |                    105 → 110 |        6 → 8 |        0 → 0 |

| Control group                 | Matches / inputs before → after | Peak sampled working-set sum, bytes |
| ----------------------------- | ------------------------------- | ----------------------------------: |
| Global A–D                    | 835/1152 → 834/1152             |             2238398464 → 2229387264 |
| Point only                    | 876/1152 → 893/1152             |             1810890752 → 1781334016 |
| Ordered local including 24 MP | 0/1170 → 966/1170               |             4168417280 → 4190552064 |
| Depth Photo                   | 0/129 → 112/129                 |             1343733760 → 1435828224 |

### Observer upload counters

Per drag during input, not including the replacement, in bytes. Typed arrays and ImageBitmaps are separate. These are GL API arguments, not resident memory or bus counters.

| Workload          | Metric   |   Before |    After |       Δ |     Δ % | N per arm | Before → after range                  | Verdict |
| ----------------- | -------- | -------: | -------: | ------: | ------: | --------: | ------------------------------------- | ------- |
| active16Exposure  | Typed B  |      256 |      272 |     +16 |  +6.25% |         3 | 256–272 → 272–272                     | More    |
| active16Exposure  | Bitmap B |        0 |        0 |       0 |     N/A |         3 | 0–0 → 0–0                             | Flat    |
| neutral16Exposure | Typed B  |   425984 |    32960 | -393024 | -92.26% |         3 | 393216–425984 → 32960–32976           | Less    |
| neutral16Exposure | Bitmap B | 25390208 | 25390208 |       0 |      0% |         3 | 25390208–25390208 → 25390208–25390208 | Flat    |
| ordered16Exposure | Typed B  |        0 |      304 |    +304 |     N/A |         3 | 0–0 → 304–336                         | More    |
| ordered16Exposure | Bitmap B |        0 |        0 |       0 |     N/A |         3 | 0–0 → 0–0                             | Flat    |
| amount4Texture    | Typed B  |        0 |        0 |       0 |     N/A |         3 | 0–0 → 0–0                             | Flat    |
| amount4Texture    | Bitmap B |        0 |        0 |       0 |     N/A |         3 | 0–0 → 0–0                             | Flat    |
| 24mp3             | Typed B  |        0 |    20480 |  +20480 |     N/A |         3 | 0–0 → 20480–20480                     | More    |
| 24mp3             | Bitmap B |        0 |        0 |       0 |     N/A |         3 | 0–0 → 0–0                             | Flat    |

### Settled witnesses

Representative SHA-256 values from the paired observations (direction order for Exposure). Each was checked against its counterpart; the hash list is not a new acceptance threshold.

- A: `1dbe192ad49af60ad704552e49c4b2a3bce82f8d85135b653a803ea341dab00a`, `47fc94dadba74176a2fbef95fddedac0107afb4d81c6d154689019e5a766efab`.
- B: `75b7020f38813cd39ba3b95e8c360b3d8c7057ad396095ec8bebdb254019034d`, `95e5ec6877116c506807d61334e037b38d5c1c73d84cb7c079db21ed2fd37505`.
- C: `20863291f37bb60c491f6911a3c190b0196e68528bb3066ab61baf329c7f38a3`, `4b95b980f8b80695773657308d6065975c0c94f663719f3656e4f11872af7e74`.
- D: `f377d732d1ff7938f95841bbb93e0d6cf5e5c025eafcada0a324580533b71579`, `fa9f6ed52535bf2e43fc709b7e7c97bc28edf8158824e3736614ab4c17aec7ff`.
- amount4Texture: `7b2d60b76dbdd05938c47a3c26c5defe59aa2f1f894b440f702ea19cad5e80d5`.
- 24mp3: `04a5bd9db0dee5f2da4d6b5098050d4dc520dfcc80af6c4d34e7ff4c05de38ed`.

### Additional registered navigation controls

One profile per build. The seven-root case deliberately repeats a known pair, then returns from the lake JPEG. These are warm GPU hits, not the unseen eight-root configurations in the paired runs. The first unpredicted Texture toggle is a separate case.

| Workload             | Metric           | Before |  After |      Δ |    Δ % | N per arm | Before → after range          | Verdict |
| -------------------- | ---------------- | -----: | -----: | -----: | -----: | --------: | ----------------------------- | ------- |
| First Texture toggle | fenceMs          |    230 |  229.7 |   -0.3 | -0.13% |         1 | 230–230 → 229.7–229.7         | Faster  |
| First Texture toggle | readyMs          | 1911.8 | 1922.2 |  +10.4 | +0.54% |         1 | 1911.8–1911.8 → 1922.2–1922.2 | Slower  |
| First Texture toggle | controlMs        | 1922.5 | 1802.2 | -120.3 | -6.26% |         1 | 1922.5–1922.5 → 1802.2–1802.2 | Faster  |
| Seven roots, eye     | Save event ms    |   17.3 |   16.2 |   -1.1 | -6.36% |        21 | 12.1–30.7 → 13.5–29.1         | Faster  |
| Seven roots, eye     | GPU fence ms     |   14.5 |   12.6 |   -1.9 | -13.1% |        21 | 9.5–39.6 → 11.6–44.2          | Faster  |
| Seven roots, eye     | First display ms |   27.7 |   27.3 |   -0.4 | -1.44% |        21 | 21–52.7 → 22.7–61.4           | Faster  |
| Seven roots, revisit | First display ms |     24 |   23.6 |   -0.4 | -1.67% |        20 | 20.1–27.7 → 20.1–29.1         | Faster  |

### One registered cold RAW pair

Profile cache cleared, not OS or driver caches. These registered selections contain one observation per recipe, not reliable percentiles. Times in ms, error in 8-bit RGB codes. The direct restore fence is not a new selection-to-display sample.

| Workload           | Metric                      |  Before |   After |       Δ |     Δ % | N per arm | Before → after range              | Verdict |
| ------------------ | --------------------------- | ------: | ------: | ------: | ------: | --------: | --------------------------------- | ------- |
| Eight masks        | requestMs                   |    30.9 |    30.6 |    -0.3 |  -0.97% |         1 | 30.9–30.9 → 30.6–30.6             | Faster  |
| Eight masks        | fenceMs                     |   848.9 |   828.4 |   -20.5 |  -2.41% |         1 | 848.9–848.9 → 828.4–828.4         | Faster  |
| Eight masks        | firstMs                     |   870.4 |   846.3 |   -24.1 |  -2.77% |         1 | 870.4–870.4 → 846.3–846.3         | Faster  |
| Eight masks        | nativeMs                    | 12401.6 | 10840.8 | -1560.8 | -12.59% |         1 | 12401.6–12401.6 → 10840.8–10840.8 | Faster  |
| Eight masks        | controlMs                   | 10610.9 | 10276.8 |  -334.1 |  -3.15% |         1 | 10610.9–10610.9 → 10276.8–10276.8 | Faster  |
| Eight masks        | Mean absolute error (codes) |    1.25 |    1.25 |       0 |      0% |         1 | 1.25–1.25 → 1.25–1.25             | Flat    |
| Eight masks        | workerFitSampleMs           |    7.46 |    7.68 |   +0.22 |  +2.95% |         1 | 7.46–7.46 → 7.68–7.68             | Slower  |
| Eight masks        | workerFitDetailMs           |  105.02 |  107.64 |   +2.62 |  +2.49% |         1 | 105.02–105.02 → 107.64–107.64     | Slower  |
| Eight masks        | workerFitMasksMs            |  211.98 |  181.29 |  -30.69 | -14.48% |         1 | 211.98–211.98 → 181.29–181.29     | Faster  |
| Eight masks        | workerFitDisplayMs          |  141.77 |  138.19 |   -3.58 |  -2.53% |         1 | 141.77–141.77 → 138.19–138.19     | Faster  |
| Eight masks        | workerInteractiveFitMs      |  472.72 |  450.48 |  -22.24 |   -4.7% |         1 | 472.72–472.72 → 450.48–450.48     | Faster  |
| Eight + saved blur | requestMs                   |    30.2 |    31.4 |    +1.2 |  +3.97% |         1 | 30.2–30.2 → 31.4–31.4             | Slower  |
| Eight + saved blur | fenceMs                     |   999.3 |  1000.8 |    +1.5 |  +0.15% |         1 | 999.3–999.3 → 1000.8–1000.8       | Slower  |
| Eight + saved blur | firstMs                     |  1019.6 |    1018 |    -1.6 |  -0.16% |         1 | 1019.6–1019.6 → 1018–1018         | Faster  |
| Eight + saved blur | nativeMs                    |  7465.7 |  8480.8 | +1015.1 |  +13.6% |         1 | 7465.7–7465.7 → 8480.8–8480.8     | Slower  |
| Eight + saved blur | controlMs                   |  7457.9 |  7166.3 |  -291.6 |  -3.91% |         1 | 7457.9–7457.9 → 7166.3–7166.3     | Faster  |
| Eight + saved blur | restoredRequestToFenceMs    |  1102.6 |  1108.7 |    +6.1 |  +0.55% |         1 | 1102.6–1102.6 → 1108.7–1108.7     | Slower  |
| Eight + saved blur | Mean absolute error (codes) |    2.99 |    2.99 |       0 |      0% |         1 | 2.99–2.99 → 2.99–2.99             | Flat    |
| Eight + saved blur | workerFitSampleMs           |   36.23 |   37.83 |    +1.6 |  +4.42% |         1 | 36.23–36.23 → 37.83–37.83         | Slower  |
| Eight + saved blur | workerFitDetailMs           |   81.09 |   77.14 |   -3.95 |  -4.87% |         1 | 81.09–81.09 → 77.14–77.14         | Faster  |
| Eight + saved blur | workerFitMasksMs            |  128.16 |  115.42 |  -12.74 |  -9.94% |         1 | 128.16–128.16 → 115.42–115.42     | Faster  |
| Eight + saved blur | workerFitDisplayMs          |  106.04 |  109.79 |   +3.75 |  +3.54% |         1 | 106.04–106.04 → 109.79–109.79     | Slower  |
| Eight + saved blur | workerInteractiveFitMs      |  358.11 |  352.31 |    -5.8 |  -1.62% |         1 | 358.11–358.11 → 352.31–352.31     | Faster  |

### Rechecking saved blur on a cold open

The single registered comparison showed **1,015 ms longer** to native with saved blur. To see whether that repeated, run only `cold Fit includes saved Depth Blur` with the same paired command and both verified builds, in order `base-cold1`, `trial-cold1`, `base-cold2`, `trial-cold2`, `base-cold3`, `trial-cold3`. The no-Fit control suppresses only the viewport hint, and the final restore starts directly on the RAW. The test checks the linear, parent, stack, candidate and union hashes against the no-Fit control, compares the native capture and checks the original edit history. This series is separate, not a replacement for the first observation.

| Workload   | Metric                   | Before |  After |      Δ |      Δ % | N per arm | Before → after range          | Verdict |
| ---------- | ------------------------ | -----: | -----: | -----: | -------: | --------: | ----------------------------- | ------- |
| Saved blur | requestMs                |   29.1 |   29.8 |   +0.7 |   +2.41% |         3 | 28.7–29.7 → 29.6–30.8         | Slower  |
| Saved blur | fenceMs                  | 1012.9 | 1013.6 |   +0.7 |   +0.07% |         3 | 1004.3–1020 → 1006.3–1014.5   | Slower  |
| Saved blur | firstMs                  |   1030 | 1031.8 |   +1.8 |   +0.17% |         3 | 1025.7–1039.5 → 1024.8–1033.2 | Slower  |
| Saved blur | nativeMs                 | 8018.8 | 8502.8 |   +484 |   +6.04% |         3 | 7978.8–8518.7 → 7490.8–8511.3 | Slower  |
| Saved blur | controlMs                | 7532.5 |   7549 |  +16.5 |   +0.22% |         3 | 6879.9–7576.8 → 7513.7–7639.1 | Slower  |
| Saved blur | restoredRequestToFenceMs | 1120.5 | 1109.3 |  -11.2 |      -1% |         3 | 1118.5–1122.1 → 1105.5–1112.9 | Faster  |
| Saved blur | Native minus no-Fit ms   |  446.3 |  953.8 | +507.5 | +113.71% |         3 | 442–1638.8 → -148.3–997.6     | Slower  |

All six checks passed. The mean image error was 2.9917 codes in each,
but the timing result was mixed. The three native deltas in pair order
were **+532.5, −528.0 and −15.9 ms**. The difference of the two medians
is +484.0 ms; it is not the median paired difference. The extra second
from the original run was not consistent. Native work with the early
offer still cost up to 998 ms more than without it on the final build.
The first edited image took about 1.03 s on both builds. This test
reopens a saved edit, not an active focus gesture. Treat the native
wait as an open cost, not a proven speedup or a proven cause.

### Uncorrected-preview gates

Separate Sony RAW pipeline and 800 × 600 presentation; medians in ms. The two 15% checks compare uncorrected CPU and GPU totals across builds, **not** to the legacy pipeline or a slider. The cached GPU gate compares to 1.15 × cached legacy **within** the build. No legacy, CPU, display or upload timing boundary changed.

| Workload      | Metric         |   Before |    After |       Δ |    Δ % | N per arm | Before → after range               | Verdict  |
| ------------- | -------------- | -------: | -------: | ------: | -----: | --------: | ---------------------------------- | -------- |
| gpu           | totalMs        |  2844.87 |  2642.16 | -202.71 | -7.13% |         4 | 2572.07–3015.67 → 2569.32–2684.55  | Pass 15% |
| gpu           | generationMs   |  2693.52 |  2495.36 | -198.16 | -7.36% |         4 | 2415.67–2867.37 → 2422.12–2539.65  | Faster   |
| gpu           | presentationMs |   151.35 |   146.05 |    -5.3 |  -3.5% |         4 | 148.3–156.4 → 144.8–148.8          | Faster   |
| gpu-cached    | totalMs        |     13.3 |     12.8 |    -0.5 | -3.76% |        32 | 8.8–16.9 → 8.6–17                  | Faster   |
| legacy        | totalMs        |   2312.7 |  2354.67 |  +41.97 | +1.81% |         4 | 2286.5–2346.6 → 2333.13–2373.54    | Slower   |
| legacy        | generationMs   |  2020.85 |  2065.02 |  +44.17 | +2.19% |         4 | 1991.9–2053.6 → 2049.43–2092.24    | Slower   |
| legacy        | presentationMs |   292.95 |   285.55 |    -7.4 | -2.53% |         4 | 290.8–294.6 → 281.3–291.9          | Faster   |
| legacy-cached | totalMs        |     16.8 |     16.8 |       0 |     0% |        32 | 12.8–27.9 → 15.8–18.4              | Flat     |
| cpu           | totalMs        | 43775.62 |  44439.6 | +663.98 | +1.52% |         4 | 43483–44130.21 → 44207.19–44646.92 | Pass 15% |
| gpu-corrected | totalMs        |  2532.14 |  2450.19 |  -81.95 | -3.24% |         4 | 2388.48–2730.45 → 2402.91–2494.23  | Faster   |
| cpu-corrected | totalMs        | 43653.61 | 44029.57 | +375.96 | +0.86% |         4 | 43534–44062.57 → 43684.74–44287.22 | Slower   |

- Before: cold GPU 2844.87 vs legacy 2312.7 ms (fail), vs CPU 43775.62 ms (pass). Corrected GPU vs corrected CPU: pass. Cached GPU 13.3 vs 19.32 ms limit: pass by calculation.
- After: cold GPU 2642.16 vs legacy 2354.67 ms (fail), vs CPU 44439.6 ms (pass). Corrected GPU vs corrected CPU: pass. Cached GPU 12.8 vs 19.32 ms limit: pass by calculation.

The cold deficit is in generation. The old worker produces an 8-bit camera-WB PNG via LibRaw + Sharp. The current pipeline includes the full color transform and writes the verified RGBA frame. The faster presentation of the current path does not offset its generation cost. Medians of the two stages need not sum to the median total. Assertions stop at the first failing comparison; passing arithmetic below that line does not make the suite green.

### Continuous HDR Fit Exposure

Partial benchmark records, one burst per run. Of 45 input frames, the first five are warm-up. Each frame issues four input events. The minimum is **30 matching images and 30 matching histograms**; image and histogram p95 must each be ≤33 ms. The final-frame breakdown is one host observation, not GPU timestamps.

| Build  | Input interval median ms | Paced frame / histogram p95 ms | Burst matches | Last frame ms | Intermediate fences ms | Offscreen fence ms | Blit fence ms |
| ------ | -----------------------: | -----------------------------: | ------------: | ------------: | ---------------------: | -----------------: | ------------: |
| Before |                      8.3 |                   100.4 / 95.4 |         5 / 5 |          86.7 |                     61 |               22.9 |           1.4 |
| After  |                      8.3 |                   100.8 / 96.8 |         4 / 4 |          85.7 |                   60.8 |               22.4 |           1.2 |

## Method and provenance

The starting point was the verified open PR branch `perf/edited-preview-reuse` at
`0bb1fef5794a9fa3f11918e34be7deda0b3b46da` (not `45328e9`). Frozen input:
`src` tree `26fc0556db710533e42b62971a2f0d0bdb51d243`, `tests` tree
`c72bc106ee1824a5d49eef5c62c1021e06d06fa9`. First measurement-only commit
`8bad8bae3d48058a89cd08ac335f462feaffa179`, `tests` tree
`8f63704cce7ad4c64b7ed6c4a51759b52ad4e030`, same `src`. The frozen production
renderer SHA-256 was `afe41690a5cbffb11f6e4405751f49beae11076f24e055517c19c552a1d85c1f`,
main `46335006aed3960662026b557e4f84b5a26ce4f8e3577e176b2e02f804508912`,
preview worker `c932571072cf9fe0e6537759dec2113047ad1daae582a352e5e87d2b5963cca3`.
Lockfile SHA-256 `7baf88c058ff5043f650eac6051aa0b28effedf30c0cf081db0e73a8d594cb1c`.

Initial candidate [a8c9ad3](https://github.com/VaclavKlima/Irodori/commit/a8c9ad320f7a47d2f8f1aeef2696ddf03a64b95f),
`src` tree `f6cf143a522b536a09c2aa645ec31c396682dcb8`, `tests` tree
`9de598303ab3e8738036c4443c901d34a294b41d`. Renderer SHA-256
`8cf7556e9127e9dec6e11c244819ea29cd0eed4e847a32ab48d4637c90f64dae`,
main `4fd6390ccb466bb82a1ca04c3fb3bf267e85fbad24d2d4e07f8ad0a74c11372a`,
preview worker `4148e134a5b41e3e78d4619b5f4ebe876461cba6cbd2322b7daba508a6ad0290`.
The first candidate showed another local reversal failure (below).
Reversal fix and RAW experiment [9132958](https://github.com/VaclavKlima/Irodori/commit/91329587e6fcd217504b17524ea9813d8ede0b49),
`src` tree `8d2e838b4565cfc15090eb3168d400191e308d32`, `tests` tree
`b122ebf0ea95003e981e267768bba5632e6f229f`. Renderer SHA-256
`7d9e3c4b94528a0e8c5d186784241d93d49bf81d2e836bc7f1a81f56eaea6bd2`;
main and preview worker unchanged from the initial candidate.
**Final measured code** [0b264ba](https://github.com/VaclavKlima/Irodori/commit/0b264ba728512c363256466ac80c7b4e4ece1c08),
`src` tree `a2acaf81ddf373b1d2b9a63591006ce570913091`, `tests` tree
`379cfe96628ed47b36da0e117e5d8bac9493da06`. This removes the partial-tile
experiment and speculative pipeline/key setup. The only test removed
was a source-string check specific to that experiment; all original
thresholds and GPU reference tests remain.
Final build SHA-256: renderer
`23332d14cebf3e96ba991015d22df788369c47c6f882dba24c8317d2dd0d364e`,
main `bc0bc0a572674fb8a498ed44e6babb20a5ab8a87b8beaa8a7844214f8d2951f5`,
preview worker `922300d13dd4bfcc4f7711d466d9a72eff959d223f1622565a82f55bc89e0958`.

Final observer sources at the measured commit (SHA-256):

| `tests/`                                 | Digest                                                             |
| ---------------------------------------- | ------------------------------------------------------------------ |
| `masked-controls.helpers.ts`             | `c6f84ffffebb5c8d5af660d13d3a7e09998c568c1d2135c7b8f8d1bd9c19b190` |
| `masked-exposure.helpers.ts`             | `9fae065d019fa49fe259f74e9616a47224d8b9eae28fcd5fb6e13bb201aebb50` |
| `masked-navigation-native.helpers.ts`    | `e7014ed0c827200baf28d52b7404573f4b8df8bb059544a1ab5a6890da602e9e` |
| `photo-feedback.helpers.ts`              | `def54202466557f33fd31b8e9318460971555bec1780c47e48603cd5a9f1ce82` |
| `masked-navigation-native.spec.ts`       | `7a102126375f59c5a4a4d8ba893805134fb4b49b2924bbf3ce735ef52644e4fd` |
| `masked-preview-confirmation-ui.spec.ts` | `fdf33041ff2f144ff6d11561d4a990dfadb379f4770962babbac5a0e8ef0f815` |

Apple M4 Pro, 24 GiB unified memory, macOS 27.2.1 (26B131), AC power,
power mode 0, Node 24.8.0 and Electron 44.12.1. Foreground real Electron
workflows, not hidden-window tests or physical scanout. Separate temporary
profiles. The controls use 1440 × 900 content, DPR 2, SDR, Console closed;
the six-photo and visibility series have their own display and memory setup
described in the [prior measurement](edited-preview-review.md#reading-the-controls).
The 6000 × 4000 input is generated at run time with the pinned Sharp dependency
from the tracked flamingo JPEG, cover resize and JPEG quality 95, SHA-256
`e0ae37c12c32d7a4ab232bfa90555bf6653c26bf6e4a72eca48bf00972da74f3`.
This is a scale test, not a 24 MP camera detail reference.
Tracked originals `tests/fixtures/sony-zv1.ARW` and
`assets/tests/images/raster/wikimedia/flamingo-reflection/originals/Flamant_rose_Salines_de_Thyna.jpg`
have hashes `14c9d2912584a3ccc5cf10f554fbe495fc960c36758a14d7d858b36ac5ca88e2`
and `3b87780172e91a6986610d6632babda98bf6ab24ab6e03cdff50bd70e33db5c6`.
The six additional Sony inputs, their ordering, and the precise recipes
are in `checkNavigation` and `prepareEightMasks` in the measured test tree.

The input clocks are in the renderer. Global drags have 48 unique EVs,
mirrored after Undo. Local drags have 24 scheduled moves including reversal;
the initial click may itself change the value. Focus boundaries round to
percent steps. Count distinct changed inputs, not pointermove events.
The local observer reads the uploaded descriptor for point edits, or the
ordered draft receipt. The GPU must complete and the same eligible serial
must remain visible at the following animation frame. A stationary surface,
slider label, repeated frame or held bitmap contributes no active feedback.
Silence includes both ends of a gesture. An empty set has zero throughput,
no latency and a full-duration gap. Last input to the first final-value
preview includes post-release frames; last input to normal requires the
matching canonical replacement. These are different from edit acceptance.
The separate peak is sampled at 100 ms from Electron working sets, not
physical VRAM, total system memory or a reservation. It can count shared
pages twice, miss spikes and omit native or isolated Node workers.

## Regression map

Each item refers to [the review](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6449201391).
The following `playwright-r2-*` names are run IDs under `artifacts/verification/`.

1. [Canvas ownership](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5008418967).
   `useEditedView.ts` retires the effect once. An inactive completion releases
   its upload and cache lease, never the canvas. A current Fit losing its
   token detaches separately. Device loss and React cleanup use the same
   retirement. The actual hook is mounted in an isolated frame in
   `hdr-presentation-cache-ui`, not just a test of the inbox. `red-canvas`
   published B against a null configuration; `fix1-canvas` and `change-gpu`
   passed reuse, loss and revocation. No change to the early subscription,
   120 ms deadline, offer expiry, one-plane limit or exact-hit precedence.
2. [Release](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5008418978).
   `useEdits.ts` recognizes a point-only global gesture even though Texture
   makes the source key depend on it. `useMasks.ts` retains the pending
   numeric values, not an extra edit. `PhotoPreview.tsx` checks the same
   Fit, target, upstream recipe, successor revision and exact point values.
   `PreviewPresenter` can submit one outstanding draw and one last immutable
   value in GL order without waiting on the old fence. It keeps only the
   already painted canvas after retirement. No timer can draw after native
   replacement, Escape, another photo or device loss. The real pointer test
   in `masked-navigation-native` holds a GL fence, reverses direction and
   inspects the actual handoff canvas, settings, cursor and Undo.
   `red-release` had no receipt. `diagnostic1` caught an intermediate
   missing handoff; `diagnostic3` passed the reversal, both C drags, the
   interruption sequence (shared API, Escape, Undo during refinement and
   switching photos), and the ordered local sweeps using renderer input.
   The initial candidate still lost the last local Saturation value when
   reversing through **+5** on the later root (1,648.6 ms to both preview
   and normal in `2026-12-22T07-34-10.196Z-check-dnxqhX`). The temporary
   packet matched the original and replaced the presenter's base. Now
   `confirmed-adjustments.ts` keeps an in-progress raster gesture separate
   even at exact equality. `confirmed-adjustments` tests this boundary;
   the real sequence asserts a final preview before normal after saving
   the measurements. The original build cannot pass that new assertion.
   One cancellation sequence per registered selection covers Escape,
   an external revision, Undo before normal and a photo switch before
   normal. The external write uses the same revision-bound application
   API as Console, not a live model or a network session. The release
   regression uses a strongly positive then a strongly negative trusted
   pointer position, not a synthetic assignment; it checks the actual
   slider's final EV rather than assuming a track-to-EV mapping.
3. [Native admission](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5008418988).
   `mask-stack-preparation.ts` budgets the mandatory native owner, canonical
   edge estimate, conservative point workspace (including encoded planes,
   atlas decode and upload), then optional scratch. `prepared-mask-reader.ts`
   shares its real strip and mask allocation estimate with `preview-worker.ts`;
   a new raster proof has its own reservation. No reduction of native
   dimensions or retry. `masked-texture-production-gpu` uses a 1024² crop of
   a 6000 × 4000 grid with a feathered root. `red-native` failed at 480 MiB
   with scratch and passed without. `fix3-native` matched candidate and union
   SHA-256 with the cache-off control and matched the GPU proof after priming
   a field under a larger budget. The narrow proof has less than one MiB
   spare; one MiB less refuses. First test design incorrectly expected a
   refusal at 470 MiB even after reclaiming 128 MiB of **optional** edge
   scratch. The independent 340 MiB refusal exercises required work.
4. [Optional GL](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5008418999).
   `presenter.ts` prepares optional feedback after the real canvas, mask
   packet and analysis reservations. It can discard the draft on a later
   shortfall. Compile or storage failure retires partial resources without
   making Photo or histogram depend on that shader. Loss remains a GPU
   error. `masked-texture-raster-webgl` injects invalid GLSL and storage
   failure, and reduces headroom after a normal draw. `interactive-fit.ts`
   tolerates ENOENT on partial-write cleanup, checks the owned inode, and
   preserves cancellation and foreign bytes. The real FileHandle injection
   in `red-native` failed on lstat; the four paths passed in `fix3-native`.
5. [Numeric mask layouts](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5008419008).
   `preview-mask-plan.ts` separates the confirmed base from the latest
   compatible layout. `useMaskEdgeCoverage.ts` keeps required planes through
   a numeric zero crossing. `hdr-presenter.ts` shares an already detached
   request instead of cloning all coverage at every handoff stage.
   `hdr-navigation-snapshot` compares fresh packed bytes and independently
   skipped display and histogram uploads over **96** calls for each case.
   After the initial pack: active 0, neutral activation 1, crossing at
   input 48 and leaving zero 2, creative on/off 2. Reorder and corrupted
   same-key planes retain their validation tests. `red-node` failed the
   neutral case and 24 MP planning; `fix4-node` and `change-node` passed.
   These are isolated planner counts, not assumed live process counts.
6. [Local Light, Color and amount](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5008419013).
   `preview-adjustments.ts`, `useMasks.ts`, `PhotoPreview.tsx` and
   `raster-texture-draft.ts` keep geometry immutable. A band is unscaled;
   each enabled root has a signed amount. A change at root j preserves
   the field entering j and earlier roots, not affected later roots. A
   different global, geometry or base forces full reconstruction. The
   accelerated route requires an existing prepared Texture; first enabling
   Texture on a root still needs preparation. No live claim for authored
   HDR Texture, Before, Split or manual zoom.
7. [Scale](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5008419022)
   and [fidelity](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5008419049).
   An all-neutral point parent keeps its normal renderer. The ordered
   descriptor packet is available to the draft even without active point
   edits. Within the native 24 MP ceiling, choose the first fitting mip
   2–4, using the same level for texel
   fetch, native coordinates and frequency scaling. At 24 MP: one band
   at 1500 × 1000 = 30,000,000 bytes; two and three at 750 × 500 =
   9,000,000 and 10,500,000 bytes. This is the prefix plus scalar fields,
   **not** total GPU use. No change to 32 MiB or native quality.
   `masked-texture-raster-webgl` checks the union of both radial masks,
   exact outside/alpha/hidden channels, signed amounts −100, 0, +100 and
   reversal with both root orders, and the unchanged confirmed serial.
   The independent scalar reduced-band reference allows two output codes.
   The initial fence injection stranded cleanup on failure; it is now
   released in `finally`. `fix6-raster` and `change-raster` passed.
8. [Visible observations](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5008419034).
   `photo-feedback.helpers.ts` separates input, submit, observed draw and
   normal replacement. `playwright-r2-timeline` covers a stationary
   control, known live input, repeated paints and post-release replacement.
   `masked-controls.helpers.ts` and `masked-exposure.helpers.ts` follow
   the actual canvases. `base1` exposed a race in the original five-second
   wait for a post-release fence on a slow 24 MP proof. Waiting for the
   observation within the same 60 s readiness deadline changes no start
   or finish timestamp. The paired runs use the same corrected observer.

The local sequence is Exposure then Saturation, resetting the two
controls before each stack size. In the neutral variant Exposure is
the first activation; Saturation then has the prior Exposure. The
ordered variant has Texture +25 and contrast +10 on the selected root.
The extra four-root positions use the real generated selection and
other edited roots from case C. Only the diagnostic stack tests, not
all mask tools, have been measured.

For the eight-root visibility sequence, toggle layers 4, 4, 4, 4,
8, 6, 6, 8, 2, 2. Wait for native at positions 4, 6, 8, 9 and 10
only. This intentionally supersedes five requests per profile without
waiting for full detail. That is a count of superseding user actions,
not five proven worker aborts. The test compares all ten saved states,
the final stack, revision and history length. For the six-photo laps,
a prior frame means the pre-click fence is still visible; a stale frame
is a different wrong-photo/revision draw. A blank sample means no checked
photo or placeholder was visible. The direct restore measures the Fit
request to fence separately from click to painted result. Physical
scanout, skipped compositor frames and OS-wide peaks are not inferred.

### Layout and validation counts

These are not time estimates. In an isolated Node 24 bundle, increment
a counter on entry to `packLocalMasks`, `maskBaseAtlasPlan` and
`validateMaskBaseContent` in the respective source trees. Warm the plan
once and reset the counters. Use four 8 × 6 generated grayscale bases,
constant values 1…4. Change only the second root with `withPreviewValues`
96 times, as in `hdr-navigation-snapshot`. For crossing, EV is
`(48 - i) / 100`; for creative, activate red saturation i until input
72, then deactivate it. Do not count the independent control packing.

| 96 preparations          | Full packs before → after | Atlas plans | PNG validation calls |
| ------------------------ | ------------------------: | ----------: | -------------------: |
| Already active           |                     0 → 0 |       0 → 0 |                0 → 0 |
| First numeric activation |                    96 → 1 |     192 → 2 |              768 → 8 |
| Zero at input 48         |                    49 → 2 |      98 → 4 |             392 → 16 |
| Creative on/off          |                    96 → 2 |     192 → 4 |             768 → 16 |

The two atlas plans at a transition include the one internal to a
fresh full pack. These counts do not measure display submission or
promise zero work in the histogram.

### Depth Blur

`DepthBlur.tsx`, `DepthFocusRange.tsx` and `useDepthBlur.ts` publish
transient controls separately from the one real action. The verified draft
in `depth-blur/service.ts` supplies a separately leased, corrected, uncropped
linear parent. This is **not** the blurred frame or the SDR overlay. The
original and base verification and the source/revision/grid checks still
apply. `useDepthMapSurface.ts` authenticates depth words. `useDepthPhotoDraft.ts`
and `depth-photo-draft.ts` own a separate Fit-only WebGPU surface with
bounded latest input. Neither the current frame nor a completed draft goes
to analysis, histogram, Console, history, export or either confirmed cache.

The common `depth-photo-wgsl.ts` shader uses the same depth corrections,
occlusion, premultiplied gathering and aperture. The transient pass uses
32 taps, native still uses 192. Downsample the **uncropped** pixels and
evaluate the corrected map in that coordinate system before gathering.
Then run the shared Detail kernels, crop, WB/global controls, the ordered
local controls including the Fit Texture band, and the reference display
transform. The projection is not a full native sharpness or bokeh proof.
The current route covers registered non-authored linear RAW Photo at Fit
in After, without scaling or HDR range visualization. A raster Photo,
map or overlay, unsupported grid or insufficient headroom has no such
guarantee. The extra source loan and projection preparation are real costs.

At most 524,288 projected texels; four RGBA32F work buffers, one corrected
depth plane and two RGBA16F surfaces, plus parameters, atlas, upload
and transient unscaled source texture. Admission includes existing live
owners. The full source texture is destroyed after the setup fence.
The whole projection owner drains on retirement. `depth-blur-gpu` compares
the shorter kernel with canonical pixels including an outside-crop emitter
and foreground exclusion. `masked-preview-confirmation-ui` follows an
actual RAW with three corrections, an off-center crop, Detail, eight masks
and three Texture layers. `blur2`–`blur4` diagnosed a missing uniform
binding; `blur5` and `blur6` passed after fixing it. `blur6` measured
**2.5733/255** mean absolute channel error on a 90 × 60 center witness
from the window vs normal Photo (gate <8), distinct responses at two
amounts, no change to the photo history and retirement on the native win.
This is one witness, not full-scene or physical HDR validation.

### RAW and native refinement

`9132958` avoided shading unreachable right and bottom padding on
partial masked tiles. I rejected this shortcut after three alternating
foreground pairs, before final measurement. It improved D from 48 to
54 visible results out of 288 (10.1 → 11.3/s) and reduced median time
per completed frame from 90.35 to 82.60 ms. Intermediate tile fences
were 62.55 → 62.90 ms, final blit fence 0.9 → 0.9 ms, and the remaining
unattributed interval 23.95 → 16.30 ms. But **every** direction change
was slower: 99.4–111.2 ms before vs 141.1–163.3 ms after (medians
109.5 → 159.0 ms). More throughput did not justify the longer wait
for an opposite-direction result. No change to 32 tiles, resolution
or the canonical transform. I also removed eager blit compilation and
key calculation alongside the resource query. Cached returns went from
60.4 to 61.55 ms, median hidden frames from 5.5 to 6, and the
unseen-eye median from 259.25 to 272.65 ms. No evidence the extra
speculation helped. These are whole-build comparisons, not causal isolates.

For these earlier pairs (prefix `playwright-r2-`) run `trial-u1`,
`base-u1`, `trial-u2`, `base-u2`, `trial-u3`, `base-u3` in that order.
The trial arm passed all 39 cases. Each baseline failed only the new
mixed-root final-value check after the measurements were captured.
All 120 paired settled witnesses matched. These are **not** pooled
with the final comparison.

Cache reads in `mask-edges/service.ts` and
`mask-ranges/service.ts` authenticate bytes and length against the
already validated immutable PNG instead of decoding and scanning it
again. Same-length tampering is rejected (`change-service`).
`masked-texture-point.mjs` avoids an extra emptiness dispatch and CPU
readback only where Fit already tests coverage before computing a band.
`change-gpu` includes warm/fresh SDR/HDR eyes and an empty Texture.
There is no use of another photo to conceal a miss.

The final D runs completed 48 frames per arm. All six drags in each
build had 40/48 inputs coalesced or pending at release, not 40 proven
cancellations. The per-frame cost is still concentrated in the tile
work. The coverage improvement is on **release**, not a change to the
reference shader. Untimed next work would need to distinguish shader
cost from waiting on earlier queue submissions. Simply changing fence
placement or batching does not establish that the pixels are cheaper.

Across the 48 point-only drags, typed GL upload arguments during movement
fell from 2,793,344 to 199,808 bytes. ImageBitmap arguments stayed at
304,682,496 bytes. First activation can still require the real atlas.
Release remains expensive: at three roots and 24 MP the median replacement
submitted 864,000,000 typed bytes on **both** builds. For the C amount
change it was 228,524,160 typed plus 50,780,416 bitmap bytes in each.
These are not reservations or a measurement of bus traffic.

I rejected enabling the existing Linux interactive Float32 ACES policy
on this Mac. `qual-dawn` and isolated `qual-retry` both failed the
unchanged `interactive-preview-gpu` sRGB gate at sample 407, R:
reference 0.279499789, exact 0.279499799, candidate 0; encoded difference
0.56494140625 vs 0.0009765625 allowed. That run stopped before qualifying
other targets. Neither a faster inaccurate color path nor fewer cancellation
points are a valid fix. This failure is **not** a measurement of the
ordinary Mac arithmetic or an accepted change to Linux.

`useWorkingPreview.ts` removes the second 100 ms delay for a finished
ordered proof. `preview-frame.ts` still checks every Float32 channel
including hidden RGB, but without 25,390,208 per-element callbacks in
the JPEG case. Four alternating Node 24 scans of the same filled
2344 × 2708 RGBA buffer: `every(Number.isFinite)` 120.4–124.0 ms,
indexed validation 22.9–25.5 ms. `change-node` tests NaN and both
infinities at every position in a subview. This microbenchmark is not
an end-to-end rendering speedup.

### Isolated first-use, proof and upload profile

`playwright-r2-base-shaders` and `playwright-r2-trial-shaders` (one
separate C session each on `0bb1fef` and `9132958`, same raster code as
the final build). Wrap the main preview child IPC send through terminal
reply, and WebGL methods on the renderer prototype around fixture
preparation, two drags and both Undos. Read proof time from the worker
diagnostic, not by subtracting other IPC times. No hooks in the timed
pairs. No driver cache reset. Pipeline status calls may wait for other
GPU work, and submission time isn't GPU elapsed time.

| Stage                  | Unit     |                Before |                 After | Count / scope                                   |
| ---------------------- | -------- | --------------------: | --------------------: | ----------------------------------------------- |
| Ordered native worker  | ms       | 603.1 / 562.1 / 588.8 | 613.2 / 555.5 / 571.9 | First preparation / two subsequent preparations |
| GPU proof worker total | ms       | 440.5 / 448.2 / 452.8 | 444.9 / 447.9 / 438.9 | Same order, including files and placeholder     |
| GL shader status       | ms total |                 158.9 |                 158.6 | 72 calls each                                   |
| GL program status      | ms total |                  61.1 |                  42.5 | 50 / 51 calls                                   |
| `texImage2D`           | ms total |                  35.6 |                  34.7 | 71 calls, 609,426,432 typed bytes per arm       |
| `texSubImage2D`        | ms total |                  84.8 |                  84.0 | 500 calls, 634,755,200 typed bytes per arm      |

Largest shader status call: 20.4 → 20.6 ms. These are first-application
observations with potentially warm system caches. They **do not** disprove
the previous 2.26 s cold-driver stall. The first-use cost remains open.
Native preparation reported at most 1,046,827,406 RAM and 531,698,480
GPU bytes on either side, including reservations, not physical peaks.
No field hit on global Exposure: the entering pixels really did change.

## Gates and reproduction

Use the [native prerequisites](../install.md#native-prerequisites) and
[foreground test instructions](../background-testing.md), with the exact
tracked inputs and hashes in the [prior report](edited-preview-review.md).
The comparison uses production outputs, not the development server. Keep
separate clean copies of `out`, exchange them only between invocations,
and use the same test files on both sides. No profiling during paired timings.

```sh
export TMPDIR="$(realpath "$TMPDIR")"
npm ci --include=optional --prefer-offline --no-audit --no-fund --no-progress
npm run setup:electron
npm run build:cpu-native
(cd vendor/ultrahdr/native/darwin-arm64 && shasum -a 256 -c SHA256SUMS)
npm run build
npm run verify -- --plan --foreground --target masked-navigation-native --target masked-preview-confirmation-ui
npm run verify -- --foreground --target masked-navigation-native --target masked-preview-confirmation-ui
npm run verify -- --foreground --target hdr-slider-benchmark
# Baseline only:
npm run benchmark:preview -- --foreground
# Set BEFORE_JSON to an absolute, checksum-verified copy of the preceding
# benchmarks/preview/results/*/benchmark.json, not a previous round's JSON.
IRODORI_PREVIEW_BASELINE="${BEFORE_JSON:?Set BEFORE_JSON to the saved preview benchmark.json}" npm run benchmark:preview -- --foreground
npm run check
```

Baseline foreground selection `2026-12-21T21-58-42.628Z-check-u6cIrc`:
1,202 passed, 36 Linux-only skips, no functional failures, 562.21 s,
exit 2 (incomplete). `2026-12-21T22-08-05.057Z-benchmark-09RUTd`
was **not** a slider measurement: the type check saw the new red Depth
test before its implementation and blocked execution. Isolated the new
tests, reran the failed type check and repeated the baseline HDR selection.

The corrected baseline HDR invocation
`2026-12-21T22-15-02.386Z-benchmark-pmK0m0` passed 1,176 cases, skipped
36 and failed one (exit 1, 66.78 s). Continuous Fit Exposure had **5/5**
matching frames/histograms against **30/30** required, then **4/4**
in isolated `playwright-r2-retrybase-hdr-repeat`. The baseline preview
`2026-12-21T22-08-31.316Z-benchmark-xgtFcO` took 390.80 s, exit 1.
No earlier comparison file was supplied. Before cleanup the absolute
path was recorded under the checkout's `artifacts/r2/baseline-sha`.
Reconstruct that saved path with `realpath artifacts/r2/control/benchmark.json`
in the measurement checkout. SHA-256:
`566ef8d414998907d0237be9da3156d5a38e61b08d4a7b747036846ace096998`.
These transient files are not distribution artifacts. The baseline was
copied unchanged from `benchmarks/preview/results/*/benchmark.json`.
The baseline had no earlier 15% control, and failed on the GPU vs
legacy comparison, not on a missing threshold. The preview family
consists of just this isolated case. The baseline build is the unchanged
production source; the runner marked its tree dirty because of pending
test-only changes. Its `src` tree matches the starting SHA.

On the measured build the preview runner's `baseline.json` had exactly
that digest; the new `benchmark.json` digest was
`67f5c06182cbcf9872455a0bc5e7cf2d3e77fd478ab91c6d0805472b165fc00d`.
The 15% checks were reached and passed before the cold GPU assertion
failed. `hdr-slider-benchmark` stopped during the first continuous
Exposure sweep. The isolated `playwright-r2-candidate-hdr-repeat`
also failed at **4 frames / 4 histograms**. No pass for the remaining
sliders, 100% view or refinement is inferred from this partial run.

All 28 foreground cases in the final navigation selection passed. The
separate registered C confirmation had 46 and 45 responses, 57.8 and
56.8/s, p95 19.6 ms both ways, maximum gaps 43.4 and 41.0 ms and first
final values at 25.2 and 26.1 ms. The Depth witness was again 2.5733
codes. `playwright-r2-release-guard` also passed the two-fence canvas
regression on the build used for the final paired timings. These samples
do not enter the three-pair medians.

Both partial HDR records show one source upload, monotonically increasing
reference serials, no policy failures and a final draw of 88 tiles
(1,487,200 computed texels) in three batches. At the observed 8.3 ms input
spacing, the measured last draw alone occupied about ten input intervals.
The first input value to reach the final-build canvas after warm-up was
−0.55 EV, followed by +0.15, +0.75 and +1.10 EV. The histogram kept up
with those completions, not the incoming events. This is not a case of
fast display with only the curve lagging. There is no new Mac precision
policy or weakened threshold.

### Registered results on the measured build

Read each runner summary before its diagnostics. Counts are per invocation; the shared checks overlap and are **not** additive. A nonzero exit is not a pass. These are local run IDs under `artifacts/verification/`, not links to GitHub attachments.

| Selection                                | Run ID                                      | Seconds | Pass / fail / skip / interrupted | Exit |
| ---------------------------------------- | ------------------------------------------- | ------: | -------------------------------- | ---: |
| `npm run check`                          | `2026-12-22T08-43-57.666Z-check-7CzwgO`     |   52.98 | 1178 / 0 / 36 / 0                |    2 |
| Masked navigation + confirmation         | `2026-12-22T09-13-40.473Z-check-eg1Q1v`     |  590.13 | 1206 / 0 / 36 / 0                |    2 |
| HDR sliders                              | `2026-12-22T09-23-31.031Z-benchmark-Wo6k20` |   65.57 | 1178 / 1 / 36 / 0                |    1 |
| Preview benchmark, saved baseline        | `2026-12-22T09-24-46.167Z-benchmark-eabKVv` |  394.21 | 0 / 1 / 0 / 0                    |    1 |
| Affected features + current GPU recovery | `2026-12-22T09-32-41.651Z-check-2fsa3w`     |  428.72 | 1335 / 1 / 42 / 0                |    1 |
| Presentation cache + blocked GPU targets | `2026-12-22T09-41-02.040Z-check-1UilAA`     |  148.61 | 1223 / 0 / 37 / 0                |    2 |

Across the final navigation, affected and resumed selections, **1,399
distinct functional cases passed at least once** (deduplicated by
target and test title). One of those failed before passing twice; **43
distinct cases were skipped**. This count excludes benchmark failures
and the separately reproduced historical recovery failures. See the
[affected targets](#affected-functional-targets) for details.

### Paired run outcomes

| Run suffix | Seconds | Pass / fail / skip | First failure                                |
| ---------- | ------: | ------------------ | -------------------------------------------- |
| `base-f1`  |  295.88 | 12 / 1 / 0         | Final preview arrived only at normal quality |
| `trial-f1` |  287.17 | 13 / 0 / 0         | —                                            |
| `base-f2`  |  289.08 | 12 / 1 / 0         | Final preview arrived only at normal quality |
| `trial-f2` |  278.39 | 13 / 0 / 0         | —                                            |
| `base-f3`  |  285.36 | 12 / 1 / 0         | Final preview arrived only at normal quality |
| `trial-f3` |  281.69 | 13 / 0 / 0         | —                                            |

### Repeating the paired selections

On an unlocked desktop, with automatic display settings unchanged, repeat
the following with separate run directories. Exchange only the production
`out` tree between the two builds, not the observers, configuration or
fixture files. Use `--workers=1`, fresh profiles and no tracing. A new
Electron process and empty profile does not mean an empty OS shader cache.

```sh
export IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0
export IRODORI_VERIFICATION_DIR="$PWD/artifacts/verification/playwright-r2-$RUN"
npx playwright test --project=raw-gpu --workers=1 \
  tests/masked-navigation-native.spec.ts tests/masked-preview-confirmation-ui.spec.ts \
  --grep 'masked Exposure [ABCD]|local controls at warm|local Texture amount|ordered local controls|24 MP raster Fit|live Depth Blur|six edited RAWs reuse Fit|eight masks: unpredicted'
```

In the locked-screen diagnostics, disposable copies in the ignored study
directory imported the same `electron.fixture`, drivers and observers.
Instead of calling the native focus helper these recorded the actual
BrowserWindow and webContents focus, renderer visibility and DPR and
refused a hidden renderer. The native window could not focus even though
Chromium reported `document.hidden === false` and delivered trusted CDP
input. This distinction matters: window occlusion, OS scheduling, physical
display and native focus are **not verified** by these comparisons. The
registered tests still require real focus. For the eye-only series use
the same `hdrDisplay: true` fixture option as the six-photo lap on both
arms, with the original SDR output request and generation, history,
visibility and histogram checks. This is a separate real-monitor profile
series; do not compare it to forced-sRGB samples. Timed sections have
no instrumentation marks or profiler. The exact-pixel and interruption
tests run outside the gesture timing.

`npm run check` at `a8c9ad3` (`2026-12-22T01-39-28.033Z-check-458JpS`)
passed type checking, lint, formatting
and 1,179 tests, with 36 Linux-only skips and no failed tests. It took
54.77 s and exited **2 (incomplete)**. `fix7-release` and `fix7-mixed`
could not acquire native window + contents focus. `diagnostic4` experienced
system sleep (three cases took 52 minutes, not useful timing); `diagnostic5`
recovered the 24 MP, Depth and six-RAW cases but not the forced-sRGB
eye precondition. `base1` also missed that precondition. `base24retry`
passed the isolated long-proof check after fixing observer lifetime.
The discarded runs are not pooled with the final series.

The locked-screen `base-p1`…`base-p3` and `trial-p1`…`trial-p3`
diagnostics lost entire cases to sleep, including some **15–17 minute**
timeouts. They also exposed that later-root +5 crossing. The separately
forced monitor profile runs `base-eye1`…`base-eye3` vs `trial-eye1`…`trial-eye3`
all completed but gave **296.6 → 1270.8 ms** median unseen latency on the
initial candidate. Even the unrelated save event often moved from ~20 ms
to ~120 ms. These are adverse observations, not proof of why the machine
slowed. Do not mix them with the standard foreground recipe.
The first registered candidate navigation group began while locked:
1,205 passes, A failed native focus, B timed out during fixture setup,
36 Linux skips; 1,649.96 s, exit 1. The first candidate HDR burst
`2026-12-22T08-01-40.559Z-benchmark-FqMYgV` failed 4/4, then 5/5 isolated.
`2026-12-22T08-02-55.291Z-benchmark-7ccman` took 395.48 s and failed
GPU vs legacy (2,943.72 vs 2,318.73 ms); both 15% comparisons passed
(+1.26% CPU, +3.47% GPU). It used the same saved baseline digest.
Both interrupted cases passed in isolation after unlock
(`trial-nav-retry-masked-navigation-native-230-1` and `-2`); the
post-fix `final-reversal` and `final-confirmation` also passed.

### Affected functional targets

The first 35-target invocation `2026-12-22T08-39-02.086Z-check-5TEQET`
started from `9132958` (254.28 s, exit 1). Its node, service, ordinary
Electron and static checks passed. The two failures in exclusive Electron
left both RAW/GPU stages **unrun**. The aggregate was 1,298 passes,
two failures and 36 Linux-only skips. Both failures repeated in the
suggested single-test runs `trial-affected-retry-raw-half-recovery-ui-221-1`
and `-2`. The old SDR P3 experiment expects a visible retained surface
and then `canvas2d-hdr-sdr` after destroying the device. Today's
[strict GPU contract](../gpu-processing.md#strict-hdr-presentation-and-retry--2026-11-01)
requires hiding the failed surfaces and exposing Retry GPU instead.
HDR P3 changed target while the monitor's headroom was rising (generation
4 → 5, 1.20 → 1.35) before reaching that assertion. Neither an automatic
CPU fallback nor a weaker identity check was introduced to turn these green.
The experimental target is separate from the previous report's required
selection.

Both failures reproduced with the same observer on **both** frozen
applications: `playwright-r2-base-loss-SDR`, `base-loss-HDR`,
`candidate-loss-SDR`, `candidate-loss-HDR` (same prefix). SDR kept the
materialized retained canvas hidden. HDR changed from generation 4 at
1.20 to generation 5 at 1.342 on each arm. These red results are not
counted as passing device-loss checks. To repeat each separately, use
`IRODORI_TEST_UI_MODE=foreground npx playwright test --project=electron tests/raw-half-recovery-ui.spec.ts --workers=1 --grep 'SDR P3 real-photo raw-half recovery'`
and then change `SDR` to `HDR`. For the first batch below, replace
`hdr-content-ui`, `interactive-preview-lifecycle`, `raster-presentation-lifecycle`
and `preview-pixels-ui` with `raw-half-recovery-ui`. For the final batch,
use the current recovery paths as shown, after the isolated reruns.

The 38-target invocation passed typecheck, lint, formatting, build,
service and both Electron stages. These included the authored HDR source
and Retry GPU checks, raster context loss, mask editing, Depth and
Sunflower UI. In RAW/GPU, `hdr-presentation-cache-ui.spec.ts:642` timed
out waiting for `data-cached-display-ready=true` after edit confirmation
while upload was deliberately held. The main canvas reported a cache
miss, not an unauthorized hit. The exact isolated rerun
`playwright-r2-candidate-recovery-retry-hdr-presentation-cache-ui-622-1`
passed in 11.1 s. The first failure remains in the totals; its cause is
not established. The runner did not start its final exclusive GPU group.

```sh
npm run verify -- --foreground \
  --target hdr-presentation-cache --target hdr-presentation-cache-ui \
  --target hdr-source-cache --target hdr-first-surface-service \
  --target full-previews --target full-previews-raw \
  --target preview-process-lifecycle --target masked-texture-production-gpu \
  --target masked-texture-preview-gpu --target masked-texture-raster-webgl \
  --target mask-texture-ui --target masks-webgl --target mask-compound-webgl \
  --target mask-edge-gpu --target mask-ranges-gpu --target hdr-navigation-snapshot \
  --target hdr-histogram-lifecycle --target hdr-gesture-handoff \
  --target edit-gesture-commit --target depth-blur-gpu --target depth-focus-range \
  --target depth-blur-editor --target export-rendering --target export-resources-gpu \
  --target hdr-jpeg-ui --target hdr-content-gpu --target sunflower-fidelity \
  --target detail-preview-cache-gpu --target hdr-content-ui \
  --target interactive-preview-lifecycle --target raster-presentation-lifecycle \
  --target preview-pixels-ui \
  --target hdr-source-cache-admission-ui --target hdr-first-surface-orientation-gpu \
  --target hdr-render-cache-gpu --target mask-edge-service --target mask-ranges-service \
  --target detail-comparison-ui
```

After the isolated cache rerun, resume just the cache suite and the
eight blocked targets:

```sh
npm run verify -- --foreground --target hdr-presentation-cache-ui \
  --target depth-blur-gpu --target hdr-first-surface-orientation-gpu \
  --target hdr-source-cache-admission-ui --target mask-compound-webgl \
  --target mask-edge-gpu --target mask-ranges-gpu \
  --target masked-texture-preview-gpu --target masked-texture-production-gpu
```

All ten presentation cache cases passed on resumption, including the
one that timed out. The final exclusive GPU stage had 35 passes and one
`hdr-source-cache-admission-ui` skip requiring native Linux RAW preparation.
`native-raw-executable` accounts for 36 other Linux-only skips. The
six `interactive-preview-lifecycle` cases require the Linux Float32
policy; a Darwin reference surface cannot validate them. Exit 2 means
incomplete even when every executable case passed. The fast check exceeded
15 s, and the focused foreground groups exceeded the 60 s routine budget.
No tests or timing limits were removed to meet those budgets.

### Device and effort boundaries

Follow [#46](https://github.com/VaclavKlima/Irodori/issues/46) and the
[Bazzite verification issue #253](https://github.com/VaclavKlima/Irodori/issues/253).
On the RX 7900 XTX and Radeon 610M separately, install the pinned Linux
native dependencies in `docs/install.md`, run the commands above, then
`npm run verify -- --foreground --target interactive-preview-gpu --target interactive-preview-quality --target interactive-preview-ui --target interactive-preview-lifecycle --target hdr-first-surface-ui`.
Use an on-device baseline, not this Mac's. Confirm real hardware and
compositor, target changes, precision and refinement handoff, CPU/GPU
memory limits, no unauthorized Photo, exact settled witnesses, recovery
and first-use behavior. No Windows, physical HDR luminance, installed
package or private-image claim. No expansion into 120 Hz, comprehensive
tests, or a timed comparison with Lightroom.
