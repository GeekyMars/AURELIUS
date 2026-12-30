#!/usr/bin/env python3
"""Supplementary real keyboard focus and per-activation glint checks."""

import argparse, json, os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from browser import pages, ensure_on, verify_metric

args = argparse.ArgumentParser()
args.add_argument("--output")
opts = args.parse_args()
with pages() as u, sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=os.getenv("QA_CHROMIUM") or None, headless=True
    )
    p = b.new_page(
        viewport={"width": 1152, "height": 768}, device_scale_factor=1, locale="ru-RU"
    )
    p.goto(u, wait_until="networkidle")
    sw = p.get_by_role("switch", name="Кинорежим")
    results = []
    for cinema in (False, True):
        if cinema:
            ensure_on(p, sw)
        tile = verify_metric(p, "Личные задачи", 2)
        tile.focus()
        p.keyboard.press("Enter")
        expect(p.locator('nav a[href="#/tasks"]')).to_have_attribute(
            "aria-current", "page"
        )
        expect(p.locator(".arb-dashboard")).to_be_focused()
        expect(p.locator(".arb-dashboard[data-route-transition]")).to_have_count(
            0, timeout=5000
        )
        primary = p.get_by_role("button", name="Добавить задачу", exact=True)
        primary.scroll_into_view_if_needed()
        primary.click()
        expect(p.get_by_label("Название задачи", exact=True)).to_be_focused()
        p.get_by_role("button", name="Отмена", exact=True).click()
        nav = p.locator('nav a[href="#/overview"]')
        p.evaluate(
            """()=>{window.__qaGlints=[];const a=document.querySelector('nav a[href="#/overview"]');new MutationObserver(()=>{window.__qaGlints.push({flash:a.hasAttribute('data-aur-flash'),animation:getComputedStyle(a,'::before').animationName,pe:getComputedStyle(a,'::before').pointerEvents})}).observe(a,{attributes:true,attributeFilter:['data-aur-flash']});}"""
        )
        nav.click()
        expect(nav).to_be_focused()
        expect(nav).to_have_attribute("aria-current", "page")
        p.wait_for_timeout(600)
        samples = p.evaluate("window.__qaGlints")
        assert any(
            x["flash"] and x["animation"] != "none" and x["pe"] == "none"
            for x in samples
        ), samples
        assert nav.get_attribute("data-aur-flash") is None
        results.append(
            {
                "cinema": cinema,
                "metric_keyboard_dashboard_focus": True,
                "task_form_focus": True,
                "nav_pointer_glint": samples,
                "glint_cleanup": True,
            }
        )
    p.emulate_media(reduced_motion="reduce")
    p.wait_for_timeout(150)
    p.locator('nav a[href="#/tasks"]').click()
    expect(p.locator('nav a[href="#/tasks"]')).to_have_attribute("aria-current", "page")
    assert not p.locator('nav a[href="#/tasks"]').get_attribute("data-aur-flash")
    assert not p.locator(".arb-dashboard").get_attribute("data-route-transition")
    results.append({"reduced_dynamic_no_click_glint_or_route_transition": True})
    b.close()
if opts.output:
    Path(opts.output).write_text(
        json.dumps(results, ensure_ascii=False, indent=2) + "\n"
    )
print(json.dumps(results, ensure_ascii=False, indent=2))
