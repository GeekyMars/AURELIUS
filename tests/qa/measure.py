#!/usr/bin/env python3
"""Optional rendering diagnostic, not a mobile or hardware FPS certification."""

import argparse
import json
import os
import statistics
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from browser import INSTRUMENT, pages, wait_draws


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--output")
    p.add_argument("--seconds", type=int, default=5, choices=range(3, 31))
    p.add_argument("--width", type=int, default=1024)
    p.add_argument("--height", type=int, default=768)
    args = p.parse_args()
    if not (320 <= args.width <= 2560 and 320 <= args.height <= 1600):
        p.error("viewport dimensions out of range")
    with pages() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("QA_CHROMIUM") or None,
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
            ],
        )
        page = browser.new_page(
            viewport={"width": args.width, "height": args.height}, device_scale_factor=1
        )
        page.add_init_script("(" + INSTRUMENT + ")()")
        page.goto(url, wait_until="networkidle")
        sw = page.get_by_role("switch", name="Кинорежим")
        expect(sw).to_have_attribute("aria-checked", "false")
        sw.click()
        expect(page.locator('.arb-stage[data-ready="true"]')).to_be_visible(
            timeout=60000
        )
        wait_draws(page, 5)
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(2000)
        # Sample only rAF callbacks following actual GL draw calls. Wall-clock
        # between such samples approximates submission cadence; not GPU timer queries.
        values = page.evaluate(
            """seconds => new Promise(resolve=>{let start=performance.now(),previous=null,draws=window.__qaDraws,intervals=[];function sample(t){if(window.__qaDraws>draws){if(previous!==null) intervals.push(t-previous);previous=t;draws=window.__qaDraws;} if(t-start>=seconds*1000){resolve(intervals)}else requestAnimationFrame(sample)}requestAnimationFrame(sample)})""",
            args.seconds,
        )
        browser_version = browser.version
        browser.close()
    values = sorted(x for x in values if x > 0)
    if len(values) < 2:
        raise RuntimeError("Insufficient rendered-frame samples; do not infer FPS")
    result = {
        "method": "visible rAF callbacks with GL draw-call activity; software SwiftShader, new headless desktop context, DPR 1, high setting; no screenshot during sample",
        "browser": browser_version,
        "viewport": [args.width, args.height],
        "window_s": args.seconds,
        "sample_count": len(values),
        "median_frame_ms": round(statistics.median(values), 2),
        "p95_frame_ms": round(values[min(len(values) - 1, int(0.95 * len(values)))], 2),
        "mean_observed_frames_per_s": round(1000 / statistics.mean(values), 2),
        "physical_device": False,
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if args.output:
        Path(args.output).write_text(
            json.dumps(result, ensure_ascii=False, indent=2) + "\n"
        )


if __name__ == "__main__":
    main()
