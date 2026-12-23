from playwright.sync_api import sync_playwright
from pathlib import Path
import os

with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=os.getenv("CHROME") or None,
        args=[
            "--no-sandbox",
            "--disable-gpu",
            "--disable-features=UseDBus,FontationsFontBackend",
            "--disable-dev-shm-usage",
        ],
    )
    p = b.new_page(viewport={"width": 1300, "height": 930})
    p.on("pageerror", lambda e: print("ERROR", e))
    p.on("console", lambda m: print(m.text[:300]))
    p.set_default_timeout(7000)
    p.goto(os.getenv("URL", "http://127.0.0.1:8765/"))

    def done():
        p.locator("body.busy").wait_for(state="detached", timeout=60000)
        print(
            p.inner_text("#notice"),
            p.evaluate("[run.metrics,run.items.length,run.km]"),
            flush=True,
        )

    done()
    assert p.evaluate("at([{t:0,lat:0,lon:0},{t:2,lat:2,lon:2}],1).lat") == 1
    assert p.evaluate("run.metrics") == {"tp": 3, "fp": 3, "fn": 2}
    p.click("#newRun")
    p.select_option("#engine", "YOLOv8n")
    p.click("#demo")
    done()
    assert p.evaluate("run.engine") == "YOLOv8n"
    p.click("#newRun")
    p.click("#sample")
    done()
    assert p.evaluate("run.items.length") == 3
    for i in range(p.evaluate("run.items.length")):
        p.click("#yes")
    print(p.inner_text("#stats"))
    p.click("#save")
    p.wait_for_selector("text=Snapshot saved", state="visible")
    p.click("#compare")
    p.click("#entries button:first-of-type")
    p.click(".close")
    p.click("#export")
    with p.expect_download() as d:
        p.click("#geo")
    import json

    assert len(json.load(open(d.value.path()))["features"]) == 4
    with p.expect_download() as d:
        p.click("#csv")
    assert len(d.value.path().read_text().splitlines()) == 4
    p.evaluate(
        "window.print=()=>window.framesPrinted=document.querySelectorAll('#report canvas').length"
    )
    p.click("#print")
    p.wait_for_timeout(450)
    assert p.evaluate("window.framesPrinted") == 3
    p.click("#newRun")
    p.select_option("#engine", "YOLO11n")
    p.set_input_files("#file", "sample.webm")
    p.set_input_files("#gps", "sample.csv")
    p.click("#start")
    done()
    assert p.evaluate("run.mode") == "Video"
    p.click("#capture")
    p.click("#mark")
    p.click("#scene")
    p.click("#yes")
    p.click("#save")
    p.click("#archive")
    p.wait_for_selector("#entries > div:nth-child(2)")
    p.locator("#entries div").last.locator("button").first.click()
    assert p.evaluate("run.mode") == "Synthetic"
    p.click("#newRun")
    p.set_input_files("#file", str(next(Path("examples").glob("*.jpg"))))
    p.click("#start")
    done()
    assert p.evaluate("run.mode") == "Photo"
    p.set_viewport_size({"width": 375, "height": 812})
    assert p.evaluate("document.documentElement.scrollWidth") <= 375
    print("PASS")
