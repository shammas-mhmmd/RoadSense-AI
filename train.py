"""Rebuild the small patch classifier and synthetic test drive."""

import json
import numpy as np
from PIL import Image, ImageDraw
from sklearn.tree import DecisionTreeClassifier
import subprocess

rng = np.random.default_rng(42)


def surface(w, h):
    return np.clip(rng.normal(130, 5, (h, w)), 0, 255).astype("uint8")


def defect(a, x, y, w, h, kind):
    u, v = np.meshgrid(np.arange(w), np.arange(h))
    d = ((u + 0.5) * 2 / w - 1) ** 2 + ((v + 0.5) * 2 / h - 1) ** 2
    mask = d + rng.normal(0, 0.06, d.shape) < 1 if kind != 2 else d < 2
    patch = a[y : y + h, x : x + w]
    noise = [14, 3, 14][kind]
    shade = rng.uniform(36, 80)
    patch[mask] = np.clip(rng.normal(shade, noise, d.shape)[mask], 10, 95)


def features(a):
    dark = a[a < 96]
    h, w = a.shape
    return [w / h, dark.size / a.size, dark.std(), 130 - dark.mean()]


X, Y = [], []
for i in range(2400):
    k = i % 3  # rough depression, smooth shadow, rectangular repair
    h = int(rng.integers(9, 40))
    w = int(h * rng.uniform(1.3, 4 if k == 0 else 7))
    a = surface(w, h)
    defect(a, 0, 0, w, h, k)
    X.append(features(a))
    Y.append(int(k == 0))
model = DecisionTreeClassifier(max_depth=4, min_samples_leaf=12, random_state=42)
model.fit(X, Y)
t = model.tree_


def export(i):
    if t.children_left[i] < 0:
        return round(float(t.value[i, 0, 1]), 4)
    return [
        int(t.feature[i]),
        float(t.threshold[i]),
        export(t.children_left[i]),
        export(t.children_right[i]),
    ]


open("model.js", "w").write("const tree = " + json.dumps(export(0)) + ";\n")
print(export(0))
proc = subprocess.Popen(
    [
        "ffmpeg",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "-s",
        "480x270",
        "-r",
        "10",
        "-i",
        "-",
        "-c:v",
        "libx264",
        "-crf",
        "16",
        "-pix_fmt",
        "yuv420p",
        "sample.mp4",
    ],
    stdin=subprocess.PIPE,
)
for i in range(120):
    a = surface(480, 270)
    a[:95] = 202
    for start, x, k in [(0, 160, 0), (26, 290, 1), (56, 305, 0), (85, 190, 0)]:
        age = i - start
        if 0 <= age < 22:
            defect(a, x, 122 + 5 * age, 37 + age, 14 + age // 2, k)
    im = Image.fromarray(a)
    draw = ImageDraw.Draw(im)
    for left, right in [(0, 185), (480, 295)]:
        draw.polygon([(left, 95), (right, 95), (left, 270)], 75)
        draw.line((right, 95, left, 270), 235, 5)
    for y in range(104 + i * 5 % 60, 270, 60):
        draw.rectangle((237, y, 243, y + 27), 240)
    proc.stdin.write(im.tobytes())
proc.stdin.close()
assert proc.wait() == 0
with open("sample.csv", "w") as f:
    f.write("seconds,lat,lon\n")
    for i in range(13):
        f.write(f"{i},{11.68+i*.00009:.6f},{75.66+.00025*np.sin(i/3):.6f}\n")
