# RoadSense | Technical report and viva notes

## Research question

Can a browser-based assistant reduce the effort of organising road observations
while preserving enough evidence for a human reviewer to reject model errors?
This implementation demonstrates the workflow. Measuring labour savings still
requires a timed comparison against manual inspection.

## Method

A Python standard-library server binds to loopback and serves static files. The
browser decodes frames locally. Image aspect ratio is preserved by scaling to the
model square with grey padding. RGB values are divided by 255 and arranged in
channel-first order. ONNX Runtime executes the network on CPU using WebAssembly.
The fast model uses 320 × 320 pixels and 2,100 candidate positions. The experimental
model uses 640 × 640 and 8,400. The highest scoring class per box is retained above
the cutoff. Padding is reversed and coordinates clipped. Same-class boxes with
intersection over union above 0.45 are suppressed in descending confidence order.

For video, a finding can continue a recent same-class track within one second if
overlap exceeds 0.18 or horizontal centre and top-edge shifts are below 7% and
27% of frame dimensions. The first frame is retained. This heuristic may merge
adjacent damage or count one defect twice. It is not persistent object identity.
GPS uses linear interpolation and local equirectangular segment lengths. Locations
represent the recording device. No depth, pothole size or road offset is measured.

## Observed benchmark

Five IMACS test photographs, one annotated pothole each. Pothole-only predictions
at 25% confidence were paired greedily with unused annotations at IoU >= 0.50.
IoU is the area shared by two boxes divided by the area of their union.

| Detector | Matched | Extra | Missed | Precision | Recall |
| --- | ---: | ---: | ---: | ---: | ---: |
| YOLO11n | 3 | 3 | 2 | 50% | 60% |
| YOLOv8n | 0 | 4 | 5 | 0% | 0% |

Precision = matched / (matched + extra). Recall = matched / (matched + missed).
A poorly aligned box may count both as extra and as a miss. Manhole and crack
predictions are excluded because the reference data only labels potholes.
These numbers describe five images. They do not estimate general accuracy.
Overlap with upstream training sets is unknown. No local-road performance claim
is justified. Switching to the synthetic GPS workflow exercises a separate tree.
It produced three grouped events on a 144 m simulated track in headless Chromium.

## Interpreting maintenance results

The heuristic score is round(max(0, 100 - 4 × open damage / kilometres)).
The coefficient is an illustrative design choice. The score requires a moving
track and zero pending findings. Confirmed manholes, dismissed findings and
repaired records are excluded. Three confirmed potholes over 0.144316 km give 17.
Short tracks magnify individual errors. Zero detections can give 100 even when
the model missed damage. Use scores only for exploratory comparison under
similar conditions. They are neither a certified pavement index nor driving advice.
Priority is assigned by the reviewer. Snapshot comparison does not prove a repair.

## Next experiment

Collect consented daytime and wet-weather clips across distinct roads. Log phone
position, time, camera angle and approximate speed. Have two people independently
annotate defects and resolve disagreements. Split by road and day before training
so adjacent frames never cross partitions. Keep a local evaluation set untouched.
Measure per-class precision, recall, false alarms per kilometre, repeated detections,
processing seconds per minute of video and human review time. Include roads with
no defects. Compare both models under identical settings and publish failures.

## Viva prompts

- Why keep manual review? Shadows, texture and framing cause mistakes. The benchmark
  makes these visible and manual additions recover missed candidates.
- Why two thresholds? The confidence cutoff removes weak hypotheses. The overlap
  threshold removes spatial duplicates. The evaluation threshold tests agreement.
- Where is the original work? Demonstrate the integration, tracking, verification
  and evaluation. Credit the pretrained networks and dataset. Identify your own
  changes, tests and field observations, and disclose assistance under college rules.
- Why no cloud database? Local review avoids remote video transfer. The tradeoff
  is single-browser storage with no automatic backup or multi-user synchronisation.
