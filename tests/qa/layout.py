#!/usr/bin/env python3
"""Ordinary-mode responsive layout checks without loading the scene."""

import json, os, sys
from playwright.sync_api import sync_playwright, expect
from browser import pages

ROUTES = [
    "overview",
    "tasks",
    "dot-tasks",
    "projects",
    "planner",
    "mcp",
    "events",
    "chats",
    "device",
]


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
            )
            pg.goto(url, wait_until="networkidle")
            for key in ROUTES:
                pg.evaluate('(r)=>location.hash="/"+r', key)
                expect(pg.locator(f'nav a[href="#/{key}"]')).to_have_attribute(
                    "aria-current", "page"
                )
                assert pg.evaluate(
                    "document.documentElement.scrollWidth <= innerWidth+1"
                ), (width, key)
                assert pg.locator("canvas").count() == 0, (width, key)
            report.append(
                {
                    "viewport": [width, height],
                    "checked_routes": len(ROUTES),
                    "overflow": False,
                    "canvas_count": 0,
                }
            )
            pg.close()
        browser.close()
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
