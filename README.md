# RoadSense 2.0 | Road inspection studio

Extract the whole folder first. Windows with Python 3 installed: double-click START.bat.
Alternatively run python start.py from this folder on Windows, macOS or Linux.
Open http://127.0.0.1:8765/ in Chrome or Edge. Keep the console open while working.
Stop with Ctrl+C. Opening index.html directly will not load the models.
No API key, pip install, internet connection or GPU needed to use the app.
If port 8765 is occupied, close the earlier instance and retry.

## A four-minute demonstration

1. Let the five-photo benchmark finish. Choose a prediction. Select the same numbered
   source photo below it to see the human annotation in blue. Discuss one error.
2. New survey → Synthetic GPS demo. Three candidates represent a simulated survey.
   Change the first priority to High, enter a note and confirm. Review the others.
   Select any track marker to bring up its evidence. Save a snapshot.
3. Select the first open repair and mark it Repaired. Compare with the saved snapshot.
   This simulates an update. Field repairs must be independently verified.
4. Export a GeoJSON track or CSV register. Use Print / PDF and the browser's Save as PDF.
5. New survey → select your own road photo. Use the fast detector first.
   Try the experimental option for cracks. Dismiss false positives and mark misses.

## Field use

Choose a browser-compatible video (WebM or supported MP4), 5 minutes maximum.
Prefer short clips. At 2 fps a minute requires 120 model calls. CPU speed matters.
Use 1 fps to reduce processing or 4 fps to sample more frequently. Confidence filters
candidate scores, not physical severity. Start with 25%. A higher cutoff may miss more.
The scan stops above 250 automatic video findings. Split dense clips.
For location, supply a UTF-8 CSV with the exact header seconds,lat,lon and decimal degrees.
Time must begin at zero, increase strictly with gaps at most 5 seconds, and cover the clip.
Synchronise the start with video time. No GPS means no route or condition score.
Use the playback controls, pause, capture a frame, choose Mark defect, then click the
centre of the defect. Manual rectangles have a fixed relative size. Correct the type
and priority before confirming. Dismiss duplicates. A repaired record stays in history.

Snapshots are independent copies in this browser's IndexedDB on this origin. They
include evidence frames, notes and coordinates, not the full recording. Clearing site
data removes them. Save before changing surveys. A failed replacement scan may require
reopening the original video for playback. Exports are for analysis, not restoration.
Keep sensitive material out of the application folder served by start.py. Obtain
permission for footage and redact faces, plates and private coordinates before sharing.
The local track is a schematic, without street tiles or turn-by-turn navigation.

## Files and verification

app.js handles review, tracking, storage and reports. core.js handles GPS, image
preparation, model inference and suppression. index.html and style.css form the UI.
See REPORT.md for evaluation and design limits. The optional check.py browser test
requires Playwright and Chromium. In a development environment run python -m pip
install playwright, then python -m playwright install chromium. Run python check.py
from this folder while start.py is serving the app. CHROME may point to a browser binary.
The print test checks report assembly using a stand-in print function.

train.py rebuilds only the legacy synthetic classifier, sample.mp4 and CSV. Run in a
separate folder with NumPy, Pillow, scikit-learn and FFmpeg. To create the playback
copy run ffmpeg -i sample.mp4 -c:v libvpx-vp9 -lossless 1 sample.webm.
Both neural networks are pretrained third-party exports. No local YOLO training occurred.

## Attribution and licences

- Application source distributed under GNU AGPL v3 (LICENSE). Preserve third-party terms.
- road.onnx is the unmodified pothole2v_320.onnx by tahaUgan, downloaded from
  https://huggingface.co/tahaUgan/pothole-yolo11n . Model card CC BY 4.0.
- detail.onnx is the unmodified pothole.onnx by SafeVixAI, model card MIT (SAFE_LICENSE).
  https://huggingface.co/SafeVixAI/pothole-detector-yolov8n
- Both use Ultralytics architectures. Consult upstream licensing before redistribution
  or commercial deployment. The YOLO11 export also records AGPL-3.0 in its metadata.
  https://github.com/ultralytics/ultralytics
- Five unchanged images and COCO labels from IMACS Pothole Detection, Pothole Detection
  Dataset v4, Roboflow Universe (2023), test split via keremberke.
  https://huggingface.co/datasets/keremberke/pothole-segmentation
  https://universe.roboflow.com/imacs-pothole-detection-wo8mu/pothole-detection-irkz9
  CC BY 4.0 https://creativecommons.org/licenses/by/4.0/
- Microsoft ONNX Runtime Web 1.22.0 WASM distribution, MIT (vendor/LICENSE).
  https://github.com/microsoft/onnxruntime/tree/v1.22.0
- Original RoadSense sample and decision tree adapted from the supplied V1 archive.
