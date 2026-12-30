#!/usr/bin/env python3
"""Visual/material regression checks against an optional frozen baseline artifact.

Uses only synthetic workspace fixtures and local files. Screenshots remain QA
artifacts; no user records or remote network connections are needed.
"""

import argparse
import contextlib
import functools
import io
import json
import os
import re
import shutil
import statistics
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image
from playwright.sync_api import sync_playwright, expect
from browser import ROOT, route

SURFACES = {
    "overview": ".ar-metrics button, .ar-overview-grid [data-sand-surface]",
    "tasks": ".ar-register[data-sand-surface]",
    "projects": ".ar-project[data-sand-surface]",
}


@contextlib.contextmanager
def serve_dist(source):
    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *_):
            pass

    with tempfile.TemporaryDirectory() as t:
        shutil.copytree(source, Path(t) / "AURELIUS")
        with ThreadingHTTPServer(
            ("127.0.0.1", 0), functools.partial(Quiet, directory=t)
        ) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                yield f"http://127.0.0.1:{server.server_port}/AURELIUS/"
            finally:
                server.shutdown()
                thread.join(5)


def surfaces(pg, section):
    return pg.locator(SURFACES[section]).evaluate_all("""els=>els.map(el=>{
       const b=el.getBoundingClientRect(),s=getComputedStyle(el);
       const pseudo={};for(const p of ['::before','::after']){const c=getComputedStyle(el,p);pseudo[p]={content:c.content,bg:c.backgroundImage,pe:c.pointerEvents,anim:c.animationName}};
       return {rect:[b.x+scrollX,b.y+scrollY,b.width,b.height],background:s.backgroundImage,color:s.color,filter:s.filter,border:s.borderTopColor,shadow:s.boxShadow,wrap:s.overflow,animations:el.getAnimations().filter(a=>a.playState==='running').length,pseudo}
    })""")


def foreground_rgb(value):
    n = re.search(r"rgba?\((\d+),\s*(\d+),\s*(\d+)", value)
    assert n, value
    return tuple(int(k) for k in n.groups())


def luminance(rgb):
    def linear(c):
        u = c / 255
        return u / 12.92 if u <= 0.04045 else ((u + 0.055) / 1.055) ** 2.4

    return sum(a * linear(v) for a, v in zip((0.2126, 0.7152, 0.0722), rgb))


def contrast(a, b):
    u, v = sorted((luminance(a), luminance(b)))
    return (v + 0.05) / (u + 0.05)


def metric_card_probe(pg, shot_path):
    card = pg.locator(".ar-metrics button").first
    card.scroll_into_view_if_needed()
    box = card.bounding_box()
    # Viewport screenshot, not DOM extraction, so actual compositing/colour is sampled.
    png = pg.screenshot(path=str(shot_path), timeout=30000)
    img = Image.open(io.BytesIO(png)).convert("RGB")
    rgb = foreground_rgb(
        card.locator(".ar-counter-visual").evaluate("el=>getComputedStyle(el).color")
    )
    label_rgb = foreground_rgb(
        card.locator("span").first.evaluate("el=>getComputedStyle(el).color")
    )
    # Empty interior patches alongside the text. This is a conservative visual
    # probe, not a WCAG audit of every letter or every position of animated dust.
    ink = card.evaluate(
        """el=>{const out=[];const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);while(walk.nextNode()){const n=walk.currentNode;if(!n.textContent.trim()||n.parentElement.closest('.ar-sr'))continue;const range=document.createRange();range.selectNodeContents(n);for(const r of range.getClientRects())if(r.width&&r.height)out.push([r.left-3,r.top-3,r.right+3,r.bottom+3])}for(const svg of el.querySelectorAll('svg')){const r=svg.getBoundingClientRect();out.push([r.left-3,r.top-3,r.right+3,r.bottom+3])}return out}"""
    )
    candidates = [
        (0.70, 0.40),
        (0.76, 0.52),
        (0.46, 0.79),
        (0.62, 0.27),
        (0.84, 0.80),
        (0.52, 0.61),
        (0.89, 0.38),
        (0.26, 0.55),
        (0.41, 0.44),
        (0.82, 0.24),
    ]

    def clear(pt):
        x = box["x"] + box["width"] * pt[0]
        y = box["y"] + box["height"] * pt[1]
        return all(not (a <= x <= c and b <= y <= d) for a, b, c, d in ink)

    points = [pt for pt in candidates if clear(pt)]
    assert len(points) >= 4, {"ink": ink, "card": box, "points": points}
    traces = []
    for px, py in points:
        x = round(box["x"] + box["width"] * px)
        y = round(box["y"] + box["height"] * py)
        patch = img.crop((x - 2, y - 2, x + 3, y + 3))
        pix = list(
            patch.get_flattened_data()
            if hasattr(patch, "get_flattened_data")
            else patch.getdata()
        )
        channels = list(zip(*pix))
        bg = tuple(round(statistics.median(ch)) for ch in channels)
        traces.append(
            {
                "corner_fraction": [px, py],
                "bg": bg,
                "large_contrast": round(contrast(rgb, bg), 2),
                "label_contrast": round(contrast(label_rgb, bg), 2),
            }
        )
    assert min(t["large_contrast"] for t in traces) >= 3, traces
    assert min(t["label_contrast"] for t in traces) >= 3, traces
    pg.locator(".ar-metrics").screenshot(
        path=str(shot_path.with_name(shot_path.stem + "-detail.png")), timeout=30000
    )
    # Check hit targeting of the actual tile, then operate it normally.
    assert card.evaluate(
        """el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}"""
    )
    card.focus()
    pg.keyboard.press("Enter")
    expect(pg.locator('nav a[href="#/tasks"]')).to_have_attribute(
        "aria-current", "page"
    )
    expect(pg.locator(".arb-dashboard")).to_be_focused()
    return traces


def stable_visual(pg):
    expect(pg.locator(".arb-dashboard[data-route-transition]")).to_have_count(0)
    pg.wait_for_timeout(120)


def run(browser, url, profile, on, out, baseline=False):
    w, h = (1152, 768) if profile == "desktop" else (393, 852)
    p = browser.new_page(
        viewport={"width": w, "height": h},
        device_scale_factor=1,
        locale="ru-RU",
        has_touch=profile == "mobile",
        is_mobile=profile == "mobile",
        reduced_motion="reduce",
    )
    errors = []
    bad = []
    external = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on(
        "response", lambda r: bad.append([r.status, r.url]) if r.status >= 400 else None
    )
    p.on(
        "request",
        lambda r: (
            external.append(r.url)
            if r.url.startswith(("http://", "https://"))
            and urlsplit(r.url).netloc != urlsplit(url).netloc
            else None
        ),
    )
    p.on(
        "console",
        lambda m: (
            errors.append(m.text[:550])
            if m.type == "error"
            and re.search(
                r"content.security.policy|shader error|THREE.WebGLProgram", m.text, re.I
            )
            else None
        ),
    )
    mode = "on" if on else "off"
    report = {
        "profile": profile,
        "viewport": [w, h],
        "mode": mode,
        "surfaces": {},
        "contrast_patches": [],
    }
    try:
        p.goto(url, wait_until="networkidle")
        sw = p.get_by_role("switch", name="Кинорежим")
        expect(sw).to_have_attribute("aria-checked", "false")
        if on:
            sw.click()
            expect(sw).to_have_attribute("aria-checked", "true")
            expect(p.locator(".arb-desert-backdrop")).to_be_visible(timeout=20000)
        for section in SURFACES:
            route(p, section)
            stable_visual(p)
            p.evaluate("scrollTo(0,0)")
            result = surfaces(p, section)
            assert result, (profile, mode, section)
            for x in result:
                assert x["animations"] == 0, (profile, mode, section, x)
                for ps in x["pseudo"].values():
                    if ps["content"] not in ("none", "normal"):
                        assert ps["pe"] == "none", (profile, mode, section, ps)
            report["surfaces"][section] = result
            if not baseline:
                # Verify a real loaded fracture asset reaches representative
                # card surfaces as CSS background rather than covering DOM.
                assert all(
                    "url(" in x["background"]
                    and (
                        "fracture" in x["background"].lower()
                        or "obsidian" in x["background"].lower()
                    )
                    for x in result
                ), (profile, mode, section, "fracture texture not applied")
            if section == "overview":
                report["contrast_patches"] = metric_card_probe(
                    p, out / f"{profile}-{mode}-tiles.png"
                )
            else:
                p.locator(SURFACES[section]).first.scroll_into_view_if_needed()
                p.screenshot(
                    path=str(out / f"{profile}-{mode}-{section}.png"), timeout=30000
                )
        route(p, "tasks")
        primary = p.get_by_role("button", name="Добавить задачу", exact=True)
        primary.scroll_into_view_if_needed()
        assert primary.evaluate(
            """el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}"""
        )
        primary.click()
        inp = p.get_by_label("Название задачи", exact=True)
        expect(inp).to_be_focused()
        inp.fill("QA образец")
        p.get_by_role("button", name="Отмена", exact=True).click()
        assert not p.get_by_text("QA образец", exact=True).count()
        assert not errors and not bad and not external, (errors, bad, external)
        # Forced-colors mode deliberately suppresses decorative glass, texture,
        # haze and glint: the operating controls should remain legible/focusable.
        p.emulate_media(forced_colors="active")
        route(p, "overview")
        stable_visual(p)
        card = p.locator(".ar-metrics button").first
        p.keyboard.press("Tab")
        card.focus()
        forced = card.evaluate(
            """el=>{const s=getComputedStyle(el);return {background:s.backgroundImage,before:getComputedStyle(el,'::before').backgroundImage,after:getComputedStyle(el,'::after').backgroundImage,outline:s.outlineStyle}}"""
        )
        assert (
            forced["background"] == "none"
            and forced["before"] == "none"
            and forced["after"] == "none"
        ), forced
        assert forced["outline"] != "none", forced
        report["forced_colors"] = forced
        return report
    finally:
        p.close()


def compare_geometry(baseline, final):
    assert len(baseline) == len(final)
    changes = []
    for b, a in zip(baseline, final):
        assert (a["profile"], a["mode"]) == (b["profile"], b["mode"])
        for section, old in b["surfaces"].items():
            new = a["surfaces"][section]
            assert len(old) == len(new), (
                a["profile"],
                a["mode"],
                section,
                len(old),
                len(new),
            )
            for i, (p, q) in enumerate(zip(old, new)):
                delta = max(abs(x - y) for x, y in zip(p["rect"], q["rect"]))
                changes.append(delta)
                assert delta <= 1.5, (
                    a["profile"],
                    a["mode"],
                    section,
                    i,
                    p["rect"],
                    q["rect"],
                )
    return {
        "measured_surfaces": len(changes),
        "maximum_absolute_geometry_delta_css_px": round(max(changes), 3),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dist", type=Path, default=ROOT / "dist")
    ap.add_argument("--output", type=Path, required=True)
    ap.add_argument("--compare", type=Path)
    ap.add_argument("--baseline", action="store_true")
    args = ap.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with serve_dist(args.dist) as url, sync_playwright() as pw:
        b = pw.chromium.launch(
            executable_path=os.getenv("QA_CHROMIUM") or None, headless=True
        )
        result = {"browser": b.version, "profiles": []}
        for profile in ("desktop", "mobile"):
            for on in (False, True):
                report = run(b, url, profile, on, args.output, args.baseline)
                result["profiles"].append(report)
                print(profile, report["mode"], "PASS", flush=True)
                (args.output / "material-report.json").write_text(
                    json.dumps(result, ensure_ascii=False, indent=2)
                )
        b.close()
    if args.compare:
        old = json.loads(args.compare.read_text())
        result["geometry_comparison"] = compare_geometry(
            old["profiles"], result["profiles"]
        )
        print(result["geometry_comparison"])
    (args.output / "material-report.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2)
    )


if __name__ == "__main__":
    main()
