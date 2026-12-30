#!/usr/bin/env python3
"""Playwright smoke of *built* Pages artifact under /AURELIUS/, no server dependency.
Use QA_CHROMIUM=/path/to/chrome optionally. Output is local by default (not published).
"""

import argparse, contextlib, functools, hashlib, io, json, os, re, shutil, tempfile, threading, time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = "Проверить синтетический маяк QA"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@contextlib.contextmanager
def pages():
    with tempfile.TemporaryDirectory() as t:
        shutil.copytree(ROOT / "dist", Path(t) / "AURELIUS")
        assert (
            Path(t) / "AURELIUS" / "index.html"
        ).is_file(), "Finish the production build before QA"
        with ThreadingHTTPServer(
            ("127.0.0.1", 0), functools.partial(Quiet, directory=t)
        ) as server:
            thr = threading.Thread(target=server.serve_forever, daemon=True)
            thr.start()
            try:
                yield f"http://127.0.0.1:{server.server_port}/AURELIUS/"
            finally:
                server.shutdown()
                thr.join(5)


INSTRUMENT = """() => {window.__qaDraws=0;window.__qaContexts=0; const orig=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){const g=orig.call(this,k,...a); if(g && (k==='webgl'||k==='webgl2') && !g.__qaTracked){g.__qaTracked=true;window.__qaContexts++; for(const s of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){const f=g[s];if(f)g[s]=function(...x){window.__qaDraws++;return f.apply(this,x)}}}return g;}; }"""


def metric(im):
    p = Image.open(io.BytesIO(im)).convert("RGB").resize((160, 100))
    return p, round(sum(ImageStat.Stat(p).stddev) / 3, 3)


def changes(a, b):
    d = ImageChops.difference(a, b)
    return round(sum(ImageStat.Stat(d).mean) / 3, 3)


def shot(el, path):
    # Capture the actual composed framebuffer. The browser's locator screenshot
    # waits for stationary frames, which is not appropriate for a moving scene.
    rect = el.evaluate(
        "el=>{el.scrollIntoView({block:'center',behavior:'instant'});const r=el.getBoundingClientRect();return [Math.max(0,Math.ceil(r.left)),Math.max(0,Math.ceil(r.top)),Math.min(innerWidth,Math.floor(r.right)),Math.min(innerHeight,Math.floor(r.bottom))]}"
    )
    captured = Image.open(io.BytesIO(el.page.screenshot(timeout=45000)))
    assert rect[2] > rect[0] + 40 and rect[3] > rect[1] + 40, rect
    captured.crop(tuple(rect)).save(path)
    return metric(path.read_bytes())


def wait_draws(pg, after, timeout=45):
    # wait_for_function compiles a string within the page; the production CSP
    # deliberately rejects unsafe-eval. Poll a single scalar via CDP instead.
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        count = pg.evaluate("window.__qaDraws")
        if count > after:
            return
        pg.wait_for_timeout(100)
    raise AssertionError(f"No WebGL draws after {after}; observed {count}")


def run(browser, url, profile, out):
    mobile = profile == "mobile"
    reduced = profile == "reduced"
    fallback = profile == "fallback"
    width, height = (393, 852) if mobile else (1152, 768)
    cx = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=1,
        has_touch=mobile,
        is_mobile=mobile,
        reduced_motion="reduce" if reduced else "no-preference",
        locale="ru-RU",
    )
    cx.add_init_script("(" + INSTRUMENT + ")()")
    if fallback:
        cx.add_init_script(
            "{const orig=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(k,...a){return k==='webgl2'||k==='webgl'||k==='experimental-webgl'?null:orig.call(this,k,...a)}}"
        )
    pg = cx.new_page()
    pg.set_default_timeout(35000)
    errors = []
    bad = []
    requests = []
    checks = []
    info = {
        "profile": profile,
        "viewport": [width, height],
        "checks": checks,
        "errors": errors,
        "bad_responses": bad,
    }
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on(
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
    pg.on("request", lambda r: requests.append(r.url))
    pg.on(
        "response", lambda r: bad.append([r.status, r.url]) if r.status >= 400 else None
    )
    try:
        pg.goto(url, wait_until="networkidle")
        sw = pg.get_by_role("switch", name="Кинорежим")
        expect(sw).to_have_attribute("aria-checked", "false")
        assert pg.locator("canvas").count() == 0
        eager = [
            u
            for u in requests
            if re.search(
                r"(?:/assets/(?:art|textures|materials|scene|cinema|sky|armillary)|\.(?:glb|gltf|hdr|ktx2|wasm)\b)",
                urlsplit(u).path,
                re.I,
            )
        ]
        assert not eager, eager
        assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        checks.append(
            "ordinary entry: no canvas, no scene requests, toggle off, no overflow"
        )
        pg.screenshot(path=str(out / f"{profile}-ordinary.png"))
        if profile == "desktop":
            # Use the app's public hash routes, not private store APIs.
            pg.evaluate("location.hash='tasks'")
            add = pg.get_by_role("button", name="Добавить задачу", exact=True)
            add.click()
            pg.get_by_label("Название задачи", exact=True).fill(FIXTURE)
            pg.get_by_role("button", name="Сохранить", exact=True).click()
            expect(
                pg.get_by_text("Задача создана. Сохранено в браузере.", exact=True)
            ).to_be_visible()
            pg.reload(wait_until="networkidle")
            expect(pg.get_by_text(FIXTURE, exact=True)).to_be_visible()
            newer = FIXTURE + " II"
            pg.get_by_role("button", name="Изменить: " + FIXTURE).click()
            pg.get_by_label("Название задачи", exact=True).fill(newer)
            pg.get_by_role("button", name="Сохранить", exact=True).click()
            expect(pg.get_by_text("Изменения сохранены.", exact=True)).to_be_visible()
            cb = pg.get_by_role("checkbox", name="Выполнено: " + newer)
            cb.click()
            expect(
                pg.get_by_text("Статус обновлён. Сохранено в браузере.", exact=True)
            ).to_be_visible()
            pg.reload(wait_until="networkidle")
            expect(cb).to_have_attribute("aria-checked", "true")
            pg.evaluate("location.hash='device'")
            expect(pg.get_by_role("button", name="Импорт JSON")).to_be_visible()
            with pg.expect_download() as downloaded:
                pg.get_by_role("button", name="Экспорт JSON").click()
            download = downloaded.value
            assert download.suggested_filename.endswith(".json")
            target = Path(download.path())
            payload = json.loads(target.read_text())
            assert payload["version"] == 1 and any(
                t["title"] == newer and t["status"] == "done" for t in payload["tasks"]
            )
            pg.locator('input[type="file"]').set_input_files(
                {
                    "name": "qa-valid.json",
                    "mimeType": "application/json",
                    "buffer": target.read_bytes(),
                }
            )
            pg.get_by_role("button", name="Подтвердить").click()
            expect(
                pg.get_by_text(
                    "Данные импортированы. Сохранено в браузере.", exact=True
                )
            ).to_be_visible()
            checks.append(
                "exported schema/records and valid import after explicit confirmation"
            )
            pg.locator('input[type="file"]').set_input_files(
                {
                    "name": "test.json",
                    "mimeType": "application/json",
                    "buffer": b'{"version":999}',
                }
            )
            pg.get_by_role("button", name="Подтвердить").click()
            expect(pg.get_by_text(re.compile("Некорректные данные"))).to_be_visible()
            pg.evaluate("location.hash='tasks'")
            expect(cb).to_have_attribute("aria-checked", "true")
            pg.get_by_role("button", name="Удалить: " + newer).click()
            pg.get_by_role("button", name="Да, удалить").click()
            expect(
                pg.get_by_text("Задача удалена. Сохранено в браузере.", exact=True)
            ).to_be_visible()
            expect(pg.get_by_text(newer, exact=True)).to_have_count(0)
            checks.append(
                "task create→reload→edit/complete→reload→delete via UI; invalid import preserves content"
            )
            pg.evaluate("location.hash='device'")
            pg.get_by_role("button", name="Очистить данные").click()
            pg.get_by_role("button", name="Подтвердить").click()
            expect(
                pg.get_by_text("Локальные данные очищены.", exact=True)
            ).to_be_visible()
            pg.evaluate("location.hash='tasks'")
            expect(pg.get_by_role("checkbox")).to_have_count(0)
            pg.evaluate("location.hash='device'")
            pg.get_by_role("button", name="Вернуть демоданные").click()
            pg.get_by_role("button", name="Подтвердить").click()
            expect(
                pg.get_by_text("Демонстрационные данные восстановлены.", exact=True)
            ).to_be_visible()
            pg.evaluate("location.hash='tasks'")
            expect(pg.get_by_role("checkbox").first).to_be_visible()
            checks.append("explicit clear and demo reset via UI")
            for section in [
                "overview",
                "tasks",
                "dot-tasks",
                "projects",
                "planner",
                "mcp",
                "events",
                "chats",
                "device",
            ]:
                pg.evaluate("(s)=>location.hash=s", section)
                pg.wait_for_timeout(90)
                expect(pg.locator(".ar-dash")).to_be_visible()
                body = pg.locator("body").inner_text()
                assert len(body) > 140, section
                assert pg.evaluate(
                    "document.documentElement.scrollWidth <= innerWidth+1"
                ), section
            pg.evaluate("location.hash='overview'")
            checks.append("all 9 direct hash routes render without overflow")
        sw.click()
        expect(sw).to_have_attribute("aria-checked", "true")
        canvas = pg.locator("canvas").first
        if fallback:
            expect(pg.get_by_text(re.compile("Режим без WebGL"))).to_be_visible(
                timeout=25000
            )
            assert pg.evaluate("window.__qaContexts") == 0
            sw.click()
            expect(sw).to_have_attribute("aria-checked", "false")
            checks.append("WebGL unavailable: recover ordinary interface")
            return info
        expect(canvas).to_be_visible(timeout=30000)
        wait_draws(pg, 5)
        expect(pg.locator('.arb-stage[data-ready="true"]')).to_be_visible(timeout=30000)
        pg.wait_for_timeout(1600)
        assert pg.get_by_label("Качество сцены", exact=True).input_value() == "high"
        a, std = shot(canvas, out / f"{profile}-scene.png")
        assert std > 5, f"canvas near-uniform (sd={std})"
        d0 = pg.evaluate("window.__qaDraws")
        pg.wait_for_timeout(900)
        b, _ = shot(canvas, out / f"{profile}-scene-next.png")
        d1 = pg.evaluate("window.__qaDraws")
        info.update(
            {
                "pixel_stddev": std,
                "frame_difference": changes(a, b),
                "additional_draw_calls": d1 - d0,
            }
        )
        checks.append("true WebGL draws, nonuniform rendered canvas")
        if reduced:
            pg.wait_for_timeout(1400)
            cd0 = pg.evaluate("window.__qaDraws")
            sa, _ = shot(canvas, out / "reduced-still-a.png")
            pg.wait_for_timeout(800)
            sb, _ = shot(canvas, out / "reduced-still-b.png")
            cd1 = pg.evaluate("window.__qaDraws")
            info["settled_draw_delta"] = cd1 - cd0
            info["settled_pixel_diff"] = changes(sa, sb)
            assert cd1 == cd0 and changes(sa, sb) == 0, info
            checks.append(
                "reduced motion: identical settled frames, zero new draw calls"
            )
            pg.get_by_role(
                "region", name="Интерактивная трёхмерная обсерватория"
            ).focus()
            pg.keyboard.press("ArrowRight")
            pg.keyboard.press("ArrowRight")
            pg.wait_for_timeout(500)
            sk, _ = shot(canvas, out / "reduced-keyboard-right.png")
            assert (
                changes(sk, sb) > 0.1
            ), "scene camera ignored intentional keyboard input"
            pg.keyboard.press("Home")
            poses = {}
            for key in [
                "overview",
                "tasks",
                "dot-tasks",
                "projects",
                "planner",
                "mcp",
                "events",
                "chats",
                "device",
            ]:
                pg.evaluate("(s)=>location.hash=s", key)
                pg.wait_for_timeout(160)
                sampled, _ = shot(canvas, out / f"reduced-view-{key}.png")
                poses[key] = hashlib.sha256(sampled.tobytes()).hexdigest()
            assert len(set(poses.values())) == 9, poses
            info["distinct_static_section_poses"] = len(set(poses.values()))
            checks.append("nine sections give nine distinct stationary camera views")
            pg.evaluate("location.hash='overview'")
            checks.append(
                "manual camera movement changes static reduced-motion composition"
            )
        if not reduced:
            assert d1 > d0, "scene never draws another frame"
            assert changes(a, b) > 0.01, "rendered frame is static"
            checks.append("visually distinct animated frames")
            pg.evaluate(
                "Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))"
            )
            pg.wait_for_timeout(450)
            h0 = pg.evaluate("window.__qaDraws")
            pg.wait_for_timeout(650)
            assert (
                pg.evaluate("window.__qaDraws") == h0
            ), "draws continue after hidden signal"
            pg.evaluate(
                "delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))"
            )
            wait_draws(pg, h0)
            checks.append(
                "hidden visibility signal stops GPU draws and resumes on return"
            )
            pg.evaluate("location.hash='projects'")
            pg.wait_for_timeout(800)
            c, _ = shot(canvas, out / f"{profile}-projects.png")
            info["section_pixel_difference"] = changes(b, c)
            pg.evaluate("location.hash='overview'")
        openbtn = pg.get_by_role("button", name="Развернуть сцену")
        openbtn.click()
        dialog = pg.get_by_role("dialog", name="Обсерватория")
        expect(dialog).to_be_visible()
        pg.keyboard.press("Escape")
        expect(dialog).to_have_count(0)
        expect(openbtn).to_be_focused()
        checks.append("immersive dialog, Escape and focus return")
        sw.click()
        expect(sw).to_have_attribute("aria-checked", "false")
        expect(pg.locator("canvas")).to_have_count(0)
        old = pg.evaluate("window.__qaDraws")
        pg.wait_for_timeout(350)
        assert pg.evaluate("window.__qaDraws") == old
        checks.append("switch off unmounts renderer and stops GL draws")
        pg.reload(wait_until="networkidle")
        expect(sw).to_have_attribute("aria-checked", "false")
        assert pg.locator("canvas").count() == 0
        checks.append("ordinary again on fresh load")
        assert not bad, bad
        assert not errors, errors
        external = [
            u
            for u in requests
            if u.startswith(("https://", "http://"))
            and urlsplit(u).netloc != urlsplit(url).netloc
        ]
        assert not external, external
        checks.append("no failed resources, uncaught errors or third-party requests")
        return info
    except Exception as e:
        info["failure"] = str(e)
        pg.screenshot(path=str(out / f"{profile}-failure.png"), timeout=20000)
        (out / f"{profile}-failure.txt").write_text(pg.locator("body").inner_text())
        return info
    finally:
        cx.close()


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--url")
    p.add_argument("--output")
    p.add_argument(
        "--profiles",
        nargs="+",
        choices=["desktop", "mobile", "reduced", "fallback"],
        default=["desktop", "mobile", "reduced", "fallback"],
    )
    args = p.parse_args()
    out = Path(args.output or tempfile.mkdtemp(prefix="aurelius-qa-"))
    out.mkdir(parents=True, exist_ok=True)
    print("QA output:", out, flush=True)
    with sync_playwright() as pw, (
        contextlib.nullcontext(args.url) if args.url else pages()
    ) as url:
        browser = pw.chromium.launch(
            executable_path=os.getenv("QA_CHROMIUM") or None,
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
            ],
        )
        report = {
            "browser": browser.version,
            "kind": "Headless Chromium, software WebGL. Viewport emulation, not real hardware.",
            "results": [],
        }
        for profile in args.profiles:
            result = run(browser, url, profile, out)
            report["results"].append(result)
            print(profile, result.get("failure", "PASS"), flush=True)
            (out / "browser-report.json").write_text(
                json.dumps(report, ensure_ascii=False, indent=2)
            )
        browser.close()
    return int(any("failure" in r for r in report["results"]))


if __name__ == "__main__":
    raise SystemExit(main())
