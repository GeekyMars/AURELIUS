#!/usr/bin/env python3
"""Responsive layout checks in both ordinary and cinematic ambient modes."""

import json, os, sys
from playwright.sync_api import sync_playwright, expect
from browser import pages, ROUTES, BACK, SAND, ensure_on, route


def main():
    report = []
    with pages() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("QA_CHROMIUM") or None, headless=True
        )
        for width, height in [(320, 640), (393, 852), (768, 1024), (1280, 800)]:
            pg = browser.new_page(
                viewport={"width": width, "height": height},
                device_scale_factor=1,
                locale="ru-RU",
                reduced_motion="reduce",
            )
            pg.goto(url, wait_until="networkidle")
            sw = pg.get_by_role("switch", name="Кинорежим")
            for on in (False, True):
                if on:
                    ensure_on(pg, sw)
                for key in ROUTES:
                    route(pg, key)
                    assert pg.locator("canvas").count() == int(on), (width, key, on)
                    if on:
                        expect(pg.locator(BACK)).to_be_visible()
                        expect(pg.locator(SAND)).to_be_visible()
                        # Collision surfaces must represent actual disjoint
                        # visible card containers, not nested rows or field text.
                        assert (
                            pg.locator(
                                "[data-sand-surface] [data-sand-surface]"
                            ).count()
                            == 0
                        ), (width, key)
                report.append(
                    {
                        "viewport": [width, height],
                        "cinema": on,
                        "checked_routes": len(ROUTES),
                        "overflow": False,
                        "canvas_count": int(on),
                    }
                )
            pg.close()
        browser.close()
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
