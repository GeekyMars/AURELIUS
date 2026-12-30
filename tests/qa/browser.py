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


# Track *actual* drawing methods, without changing application effects or CSP.
INSTRUMENT = """() => {
 window.__qaDraws=0;window.__qaContexts=0;window.__qaPaints=0;window.__qaClears=0;window.__qa2D=0;
 const orig=HTMLCanvasElement.prototype.getContext;
 HTMLCanvasElement.prototype.getContext=function(k,...a){const g=orig.call(this,k,...a);
  if(g&&(k==='webgl'||k==='webgl2')&&!g.__qaTracked){g.__qaTracked=true;window.__qaContexts++; for(const s of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){const f=g[s];if(f)g[s]=function(...x){window.__qaDraws++;return f.apply(this,x)}}}
  if(g&&k==='2d'&&!g.__qaTracked){g.__qaTracked=true;window.__qa2D++;for(const s of ['fillRect','fill','stroke','drawImage','clearRect']){const f=g[s];if(f)g[s]=function(...x){if(s==='clearRect')window.__qaClears++;else window.__qaPaints++;return f.apply(this,x)}}}
  return g;
 };
}"""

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
SAND = 'canvas[data-testid="sand-field"]'
BACK = ".arb-desert-backdrop"
HEAVY = re.compile(
    r"(?:/assets/(?:art|textures|materials|scene|cinema|sky|armillary|sandfield|desert|dune)|\.(?:glb|gltf|hdr|ktx2|wasm)\b)",
    re.I,
)
THREE = re.compile(
    r"(?:/assets/(?:materials|cinemascene|armillary)|\.(?:glb|gltf|hdr|ktx2|wasm)\b)",
    re.I,
)


def route(pg, section):
    pg.evaluate('(r)=>location.hash="/"+r', section)
    expect(pg.locator(f'nav a[href="#/{section}"]')).to_have_attribute(
        "aria-current", "page"
    )
    assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), section


def poll(pg, probe, description, timeout=16):
    until = time.monotonic() + timeout
    while time.monotonic() < until:
        val = probe()
        if val:
            return val
        pg.wait_for_timeout(120)
    raise AssertionError(f"Timed out: {description}")


def canvas_state(pg, sand):
    return sand.evaluate(
        "el=>({w:el.width,h:el.height,rect:[el.getBoundingClientRect().width,el.getBoundingClientRect().height],data:{...el.dataset},hash:el.toDataURL(),hit:getComputedStyle(el).pointerEvents})"
    )


def numeric(ds, name):
    value = ds.get(name)
    assert value is not None, f"Missing sand diagnostic {name}: {ds}"
    return float(value)


def collision_sample(pg, sand):
    ds = sand.evaluate("el=>({...el.dataset})")
    keys = ["surfaces", "impacts", "deposits", "settled"]
    if not all(key in ds for key in keys):
        return None
    result = {k: numeric(ds, k) for k in keys}
    if min(result.values()) <= 0:
        return None
    # Independently inspect real alpha pixels adjacent to *actual* visible card edges.
    # The simulation also reports real impacts and live deposited grains; pixel
    # count alone would incorrectly pass an unrelated decorative solid wash.
    result["pixels_near_surface"] = sand.evaluate("""el=>{
       const ctx=el.getContext('2d');const r=el.getBoundingClientRect();const sx=el.width/r.width,sy=el.height/r.height;let n=0;
       for(const item of document.querySelectorAll('[data-sand-surface]')){
         const q=item.getBoundingClientRect();const top=q.top-r.top,w0=Math.max(0,q.left-r.left),w1=Math.min(r.width,q.right-r.left);
         if(top<0||top>=r.height||w1-w0<4)continue;
         const x=Math.floor(w0*sx),y=Math.floor(Math.max(0,top-5)*sy),w=Math.min(el.width-x,Math.floor((w1-w0)*sx)),h=Math.min(el.height-y,Math.ceil(11*sy));
         if(w<1||h<1)continue;const d=ctx.getImageData(x,y,w,h).data;
         for(let i=3;i<d.length;i+=4) if(d[i]>14)n++;
       }return n;
    }""")
    return result if result["pixels_near_surface"] > 0 else None


def screenshot(pg, file):
    data = pg.screenshot(path=str(file), timeout=45000)
    return metric(data)[0]


def ensure_on(pg, sw):
    if sw.get_attribute("aria-checked") == "false":
        sw.click()
    expect(sw).to_have_attribute("aria-checked", "true")
    expect(pg.locator(BACK)).to_be_visible(timeout=20000)
    # Dust must be a viewport-sized canvas; passive compositing cannot intercept UI.
    sand = pg.locator(SAND).first
    expect(sand).to_be_visible(timeout=20000)
    assert sand.evaluate("el=>getComputedStyle(el).pointerEvents==='none'")
    return sand


def show_ui_document(pg, info, checks, out, sw):
    route(pg, "overview")
    pg.evaluate("scrollTo(0,0)")
    sand = ensure_on(pg, sw)
    pg.wait_for_timeout(600)
    state = canvas_state(pg, sand)
    assert (
        state["w"] > 0
        and state["h"] > 0
        and state["rect"][0] >= info["viewport"][0] - 3
        and state["rect"][1] >= info["viewport"][1] - 3
    ), state
    assert (
        pg.evaluate("window.__qaContexts") == 0
    ), "WebGL created before opening immersive scene"
    assert pg.evaluate(
        "document.querySelector('.ar-dash').getBoundingClientRect().width>0"
    )
    pg.screenshot(path=str(out / f"{info['profile']}-desert.png"), timeout=30000)
    checks.append(
        "full-viewport desert backdrop and non-intercepting 2D canvas; no WebGL on ON"
    )
    return sand


def verify_metric(pg, label, value):
    # The animated numeral is hidden from AT. Accessibility should expose the
    # actual workspace value even while the short interpolation is in progress.
    route(pg, "overview")
    tile = pg.locator(".ar-metrics button").filter(has_text=label).first
    expected = str(value).zfill(2)
    expect(tile).to_have_accessible_name(
        re.compile(r"^" + re.escape(label) + r"\s+" + expected + r"$")
    )
    expect(tile.locator(".ar-counter-visual")).to_have_attribute("aria-hidden", "true")
    expect(tile.locator(".ar-counter-visual")).to_have_text(expected, timeout=2000)
    return tile


def check_buttons(pg, mode, out):
    """Use actual pointer & keyboard hit-testing and computed visual styles."""

    def probe(button, name):
        expect(pg.locator(".arb-dashboard[data-route-transition]")).to_have_count(
            0, timeout=5000
        )
        button.scroll_into_view_if_needed()
        box = button.bounding_box()
        x = box["x"] + box["width"] / 2
        y = box["y"] + box["height"] / 2
        sample = lambda: button.evaluate(
            "el=>{const s=getComputedStyle(el);return [s.backgroundColor,s.backgroundImage,s.borderTopColor,s.boxShadow,s.transform,s.outlineStyle,s.outlineWidth]}"
        )
        pg.mouse.move(1, 1)
        pg.wait_for_timeout(240)
        before = sample()
        pg.mouse.move(x, y)
        pg.wait_for_timeout(240)
        hover = sample()
        assert before != hover, (mode, name, before, hover)
        box = button.bounding_box()
        x = box["x"] + box["width"] / 2
        y = box["y"] + box["height"] / 2
        pg.mouse.move(x, y)
        assert button.evaluate(
            "el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}"
        ), (mode, name, "hit test")
        pg.mouse.down()
        poll(
            pg,
            lambda: button.evaluate("el=>el.matches(':active')"),
            "actual pointer pressed",
            3,
        )
        # Browser timing under software compositing is variable. Wait for the
        # pressed transition to actually affect computed styling, while the
        # same element is still physically active. No style is injected.
        try:
            pressed = poll(
                pg,
                lambda: (
                    (lambda v: v if v != hover else None)(sample())
                    if button.evaluate("el=>el.matches(':active')")
                    else None
                ),
                f"{mode}/{name} rendered pressed feedback",
                3,
            )
        except AssertionError as error:
            detail = button.evaluate(
                "el=>{const s=getComputedStyle(el);return {active:el.matches(':active'),disabled:el.matches(':disabled'),hover:el.matches(':hover'),shadow:s.boxShadow,press:s.getPropertyValue('--aur-control-press-shadow'),animations:el.getAnimations().map(a=>({state:a.playState,currentTime:a.currentTime})),html:el.outerHTML.slice(0,200)}}"
            )
            raise AssertionError((str(error), detail)) from error
        # Release outside so the style check never navigates the application.
        pg.mouse.move(1, 1)
        pg.mouse.up()
        pg.keyboard.press("Tab")
        button.focus()
        pg.wait_for_timeout(180)
        assert button.evaluate(
            "el=>{const s=getComputedStyle(el);return el.matches(':focus-visible')&&s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>0}"
        ), (mode, name, "missing keyboard focus indicator")
        if name == "tile":
            pg.screenshot(path=str(out / f"{mode}-tile-focus.png"), timeout=30000)
        button.evaluate("el=>el.blur()")
        return {"normal": before, "hover": hover, "pressed": pressed, "focus": True}

    route(pg, "overview")
    result = {"tile": probe(pg.locator(".ar-metrics button").first, "tile")}
    route(pg, "tasks")
    pg.wait_for_timeout(400)
    result["primary"] = probe(
        pg.get_by_role("button", name="Добавить задачу", exact=True), "primary"
    )
    route(pg, "overview")
    pg.evaluate("scrollTo(0,0)")
    return result


def route_transition_sample(pg, section, out, capture_name, expect_motion=True):
    """Observe actual transition attributes and rendered CSS/WAAPI frames.

    Capture DOM identity across the change. The observer/timers are harness-only;
    they don't drive app route changes or alter animation timing.
    """
    pg.evaluate("""()=>{
      const st={start:performance.now(),states:[],frames:[],seen:false,finish:null};
      const shell=document.querySelector('.arb-shell'); const dash=document.querySelector('.arb-dashboard');
      const record=()=>{const v=dash.getAttribute('data-route-transition'); if(v){st.seen=true;if(st.states.at(-1)!==v)st.states.push(v)}};
      const obs=new MutationObserver(record);obs.observe(dash,{attributes:true,attributeFilter:['data-route-transition']});
      const prior={back:document.querySelector('.arb-desert-backdrop'),sand:document.querySelector('canvas[data-testid="sand-field"]'),top:document.querySelector('.arb-topbar'),nav:document.querySelector('.arb-nav')};
      window.__qaRouteObs={st,prior,obs};
      function tick(t){record();const p=getComputedStyle(dash);const running=dash.getAnimations({subtree:true}).filter(a=>a.playState==='running').length;
         if(st.frames.length<100)st.frames.push({ms:t-st.start,opacity:p.opacity,transform:p.transform,running,phase:dash.getAttribute('data-route-transition'),rootName:getComputedStyle(document.documentElement).viewTransitionName,dashName:p.viewTransitionName});
         if(t-st.start<900)requestAnimationFrame(tick);else {obs.disconnect();st.finish=t;}}
      requestAnimationFrame(tick);
    }""")
    target = pg.locator(f'nav a[href="#/{section}"]')
    # Select real link, then validate after hashchange/commit, no artificial sleep.
    start = time.monotonic()
    target.click()
    expect(target).to_have_attribute("aria-current", "page", timeout=2000)
    expect(target).to_be_focused()
    nav_ms = round((time.monotonic() - start) * 1000, 1)
    expect(pg.locator(".ar-dash")).to_be_visible(timeout=2000)
    pg.wait_for_timeout(100)
    if capture_name:
        pg.screenshot(path=str(out / f"{capture_name}.png"), timeout=30000)
    pg.wait_for_timeout(850)
    report = pg.evaluate(
        """()=>{const q=window.__qaRouteObs;q.obs.disconnect();const shell=document.querySelector('.arb-shell');const after={back:document.querySelector('.arb-desert-backdrop'),sand:document.querySelector('canvas[data-testid="sand-field"]'),top:document.querySelector('.arb-topbar'),nav:document.querySelector('.arb-nav')};
      return {states:q.st.states,seen:q.st.seen,frames:q.st.frames,continuous:Object.fromEntries(Object.keys(after).map(k=>[k,q.prior[k]===after[k]])),transitionFinal:document.querySelector('.arb-dashboard').getAttribute('data-route-transition')};}"""
    )
    assert all(report["continuous"].values()), report["continuous"]
    if expect_motion:
        assert report["seen"] or any(f["running"] > 0 for f in report["frames"]), report
    else:
        assert not report["seen"] and not any(
            f["running"] > 0 for f in report["frames"]
        ), report
    assert not report["transitionFinal"], report["transitionFinal"]
    indicator = pg.locator(".arb-nav-indicator")
    expect(indicator).to_have_count(1)
    report["indicator"] = indicator.evaluate(
        """el=>{const r=el.getBoundingClientRect();const a=el.closest('nav').querySelector('[aria-current="page"]').getBoundingClientRect();return {width:r.width,center_error:Math.abs(r.left+r.width/2-a.left-a.width/2)}}"""
    )
    assert (
        report["indicator"]["width"] > 0 and report["indicator"]["center_error"] < 8
    ), report["indicator"]
    if "native" in report["states"]:
        assert any(
            f["rootName"] == "none" and f["dashName"] == "arb-dashboard"
            for f in report["frames"]
        ), report["states"]
    report["committed_nav_observed_ms"] = nav_ms
    # Keep evidence small but preserve the measured range and states.
    report["running_samples"] = sum(f["running"] > 0 for f in report["frames"])
    report["nframes"] = len(report.pop("frames"))
    return report


def check_route_gust(pg, sand, profile, out, info, checks):
    route(pg, "overview")
    pg.evaluate("scrollTo(0,0)")
    poll(
        pg,
        lambda: collision_sample(pg, sand),
        "settled grains on overview before route pulse",
        25,
    )
    # Start from quiescent gust, not from stale navigation activity.
    poll(
        pg,
        lambda: sand.get_attribute("data-gust-active") == "false",
        "prior gust ends",
        4,
    )
    before = sand.evaluate("el=>({...el.dataset})")
    g0 = numeric(before, "gusts")
    r0 = numeric(before, "releasedByGust")
    f0 = numeric(before, "frame")
    sample = route_transition_sample(
        pg, "tasks", out, f"{profile}-route-transition", True
    )
    after = poll(
        pg,
        lambda: (lambda d: d if numeric(d, "gusts") > g0 else None)(
            sand.evaluate("el=>({...el.dataset})")
        ),
        "route change starts genuine gust",
    )
    assert int(numeric(after, "gusts") - g0) == 1, after
    assert (
        numeric(after, "releasedByGust") > r0
    ), "old settled grains not released by gust"
    assert numeric(after, "frame") > f0, "ambient frames reset/halt on navigation"
    poll(
        pg,
        lambda: sand.get_attribute("data-gust-active") == "false",
        "brief gust ceases",
        4,
    )
    post = poll(
        pg,
        lambda: collision_sample(pg, sand),
        "new section receives real grain deposits",
        12,
    )
    info["route_anim"] = sample
    info["route_gust"] = {"before": before, "after": after, "settling": post}
    # Rapid navigation via real anchor default/click handlers. All scheduled
    # in consecutive short animation frames; there is no delayed input gate.
    g1 = float(sand.get_attribute("data-gusts"))
    c1 = float(sand.get_attribute("data-gust-coalesced") or 0)
    pg.evaluate(
        """async()=>{for(const r of ['projects','planner','mcp']){document.querySelector(`nav a[href="#/${r}"]`).click();await new Promise(resolve=>requestAnimationFrame(resolve));}}"""
    )
    expect(pg.locator('nav a[href="#/mcp"]')).to_have_attribute(
        "aria-current", "page", timeout=2000
    )
    expect(pg.locator(".ar-dash h2")).to_have_text("Подключения MCP", timeout=2000)
    burst = poll(
        pg,
        lambda: (lambda d: d if numeric(d, "gusts") >= g1 + 1 else None)(
            sand.evaluate("el=>({...el.dataset})")
        ),
        "burst route gust updates",
    )
    assert numeric(burst, "gusts") == g1 + 1, burst
    # Coalescing count is diagnostic for real committed route changes; the browser
    # may fold consecutive same-tick hash changes, which must not give fake gusts.
    info["rapid_navigation"] = {
        "gust_starts": numeric(burst, "gusts") - g1,
        "coalesced": numeric(burst, "gustCoalesced") - c1,
    }
    pg.evaluate("history.back()")
    expect(pg.locator('nav a[href="#/planner"]')).to_have_attribute(
        "aria-current", "page", timeout=2000
    )
    pg.evaluate("history.forward()")
    expect(pg.locator('nav a[href="#/mcp"]')).to_have_attribute(
        "aria-current", "page", timeout=2000
    )
    checks.append(
        "dashboard-only transition and continuous art/canvas identity; real gust releases old deposits, rest settles anew; rapid nav last-wins, history back-forward"
    )
    route(pg, "overview")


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
            "Object.defineProperty(document,'startViewTransition',{value:undefined,configurable:true})"
        )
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
        eager = [u for u in requests if HEAVY.search(urlsplit(u).path)]
        assert not eager, eager
        assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        checks.append(
            "ordinary entry: no canvas, no scene requests, toggle off, no overflow"
        )
        pg.screenshot(path=str(out / f"{profile}-ordinary.png"))
        if profile == "desktop":
            info["ordinary_button_styles"] = check_buttons(pg, "ordinary", out)
            info["ordinary_route_transition"] = route_transition_sample(
                pg, "projects", out, "ordinary-transition"
            )
            route(pg, "overview")
            checks.append(
                "ordinary-mode tile hover/pressed/focus styles and dashboard-only animated navigation"
            )
        sand = show_ui_document(pg, info, checks, out, sw)
        assert (
            float(sand.get_attribute("data-gusts") or 0) == 0
        ), "initial mount incorrectly triggers route gust"
        if profile == "desktop":
            info["cinema_button_styles"] = check_buttons(pg, "cinema", out)
            print(profile, "cinema tactile verified", flush=True)
            checks.append(
                "cinematic-mode tile hover/pressed/focus feedback; no click-through"
            )
        if fallback:
            info["fallback_navigation"] = route_transition_sample(
                pg, "projects", out, "fallback-route-transition", True
            )
            assert "fallback" in info["fallback_navigation"]["states"], info[
                "fallback_navigation"
            ]
            route(pg, "overview")
            checks.append("transition fallback route without View Transition API")
        if reduced:
            info["reduced_navigation"] = route_transition_sample(
                pg, "projects", out, None, False
            )
            assert (
                float(sand.get_attribute("data-gusts") or 0) == 0
            ), "gust during reduced motion"
            route(pg, "overview")
            checks.append("reduced navigation swaps immediately with no motion or gust")
        forbid_early = [u for u in requests if THREE.search(urlsplit(u).path)]
        assert not forbid_early, forbid_early
        if profile == "desktop":
            verify_metric(pg, "Личные задачи", 2)
            # Use the app's public hash routes, not private store APIs.
            pg.evaluate("location.hash='tasks'")
            add = pg.get_by_role("button", name="Добавить задачу", exact=True)
            add.scroll_into_view_if_needed()
            assert add.evaluate(
                "el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}"
            ), "overlay blocks button hit testing"
            add.click()
            taskinput = pg.get_by_label("Название задачи", exact=True)
            taskinput.click()
            expect(taskinput).to_be_focused()
            taskinput.fill(FIXTURE)
            pg.get_by_role("button", name="Сохранить", exact=True).click()
            expect(
                pg.get_by_text("Задача создана. Сохранено в браузере.", exact=True)
            ).to_be_visible()
            verify_metric(pg, "Личные задачи", 3)
            print(profile, "created task, counter verified", flush=True)
            route(pg, "tasks")
            pg.reload(wait_until="networkidle")
            expect(sw).to_have_attribute("aria-checked", "false")
            sand = ensure_on(pg, sw)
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
            verify_metric(pg, "Личные задачи", 2)
            print(profile, "completed task, counter verified", flush=True)
            checks.append(
                "metric labels expose real committed count immediately, visual counter settles to it after create/complete"
            )
            route(pg, "tasks")
            pg.reload(wait_until="networkidle")
            sand = ensure_on(pg, sw)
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
        route(pg, "overview")
        pg.evaluate("scrollTo(0,0)")
        sand = ensure_on(pg, sw)
        pg.wait_for_timeout(500)
        # Old scene remains independent. Assert the *only* canvas belongs to sand.
        assert pg.locator("canvas").count() == 1
        assert pg.evaluate("window.__qaContexts") == 0
        assert not [u for u in requests if THREE.search(urlsplit(u).path)]
        s0 = canvas_state(pg, sand)
        p0 = pg.evaluate("window.__qaPaints")
        pg.wait_for_timeout(900)
        s1 = canvas_state(pg, sand)
        p1 = pg.evaluate("window.__qaPaints")
        info["sand_stats_start"] = s0["data"]
        info["sand_stats_end"] = s1["data"]
        if reduced:
            assert s0["hash"] == s1["hash"] and p1 == p0, (
                s0["data"],
                s1["data"],
                p0,
                p1,
            )
            assert pg.locator(".ar-sand-haze").evaluate(
                "el=>getComputedStyle(el).animationName==='none'||getComputedStyle(el).animationPlayState==='paused'"
            )
            checks.append(
                "reduced motion: static haze and sand framebuffer with zero new painting"
            )
        else:
            assert s0["hash"] != s1["hash"] and p1 > p0, "sand canvas did not animate"
            checks.append("actual 2D canvas bytes and draw-call counters change")
            # A real particle must hit and leave a deposit; use engine counters,
            # then compare screen pixels and controls under the rendered overlay.
            samples = poll(
                pg,
                lambda: collision_sample(pg, sand),
                "actual card-surface hit and deposited grains",
                30,
            )
            info["sand_collision_sample"] = samples
            if profile in ("desktop", "mobile"):
                check_route_gust(pg, sand, profile, out, info, checks)
            screenshot(pg, out / f"{profile}-sand-collisions.png")
            checks.append(
                "real particles hit and leave visible deposits on marked surfaces"
            )
            # Quality is chosen explicitly; phone defaults to the same high setting.
            qctl = pg.get_by_label("Качество сцены", exact=True)
            assert qctl.input_value() == "high"
            high = numeric(sand.evaluate("el=>({...el.dataset})"), "particles")
            qctl.select_option("low")
            low = poll(
                pg,
                lambda: (lambda n: n if n < high else None)(
                    float(sand.get_attribute("data-particles") or high)
                ),
                "low quality reduces particle count",
            )
            qctl.select_option("high")
            poll(
                pg,
                lambda: (float(sand.get_attribute("data-particles") or 0)) >= high,
                "restore high quality",
            )
            info["particle_counts"] = {"high": high, "low": low}
            checks.append(
                "equal default high on desktop and phone; quality lowers particle count only at explicit selection"
            )
            for k in ROUTES:
                route(pg, k)
                expect(pg.locator(BACK)).to_be_visible()
                expect(sand).to_be_visible()
                assert pg.evaluate("window.__qaContexts") == 0
            route(pg, "tasks")
            pg.evaluate("scrollTo(0,document.documentElement.scrollHeight)")
            pg.wait_for_timeout(350)
            scroll_y = pg.evaluate("scrollY")
            assert scroll_y > 0, "route does not exercise scroll"
            scroll_state = canvas_state(pg, sand)
            assert scroll_state["rect"][1] >= info["viewport"][1] - 3
            sc = pg.locator(SAND).first
            assert sc.evaluate(
                "el=>Math.abs(el.getBoundingClientRect().top)<2"
            ), "sand drifts with scroll"
            info["post_scroll_collision_sample"] = poll(
                pg,
                lambda: collision_sample(pg, sand),
                "new surfaces have actual dust deposits after scrolling",
                20,
            )
            screenshot(pg, out / f"{profile}-desert-scroll.png")
            pg.mouse.move(width * 0.8, height * 0.35)
            pg.mouse.move(width * 0.3, height * 0.45, steps=6)
            pg.wait_for_timeout(250)
            pg.set_viewport_size({"width": width + 35, "height": height - 36})
            pg.wait_for_timeout(500)
            rs = canvas_state(pg, sand)
            assert (
                abs(rs["rect"][0] - (width + 35)) < 3
                and abs(rs["rect"][1] - (height - 36)) < 3
            ), rs["rect"]
            pg.set_viewport_size({"width": width, "height": height})
            pg.evaluate("scrollTo(0,0)")
            checks.append(
                "all nine routes retain animation; scrolling/pointer and responsive resize keep dust anchored"
            )
            pg.evaluate(
                "Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))"
            )
            pg.wait_for_timeout(400)
            h0 = pg.evaluate("window.__qaPaints")
            pg.wait_for_timeout(650)
            assert (
                pg.evaluate("window.__qaPaints") == h0
            ), "hidden page still paints dust"
            route(pg, "planner")
            assert not pg.locator(".arb-dashboard").get_attribute(
                "data-route-transition"
            ), "hidden route animation started"
            # Inactive overlay must be unmounted or explicitly paused.
            assert not pg.locator(".ar-sand-haze").count() or pg.locator(
                ".ar-sand-haze"
            ).evaluate("el=>getComputedStyle(el).animationPlayState==='paused'")
            pg.evaluate(
                "delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))"
            )
            poll(
                pg,
                lambda: pg.evaluate("window.__qaPaints") > h0,
                "dust resumes after visibility signal",
            )
            assert (
                float(sand.get_attribute("data-gusts") or 0) == 0
            ), "hidden route queued gust on resume"
            checks.append(
                "hidden page pauses canvas, skips route animation/gust; resume without replay"
            )
        route(pg, "overview")
        pg.evaluate("scrollTo(0,0)")
        pg.wait_for_timeout(250)
        screenshot(pg, out / f"{profile}-desert-final.png")
        openbtn = pg.get_by_role("button", name="Развернуть сцену")
        openbtn.click()
        dialog = pg.get_by_role("dialog", name="Обсерватория")
        expect(dialog).to_be_visible()
        if fallback:
            expect(pg.get_by_text(re.compile("Режим без WebGL"))).to_be_visible(
                timeout=25000
            )
            assert pg.evaluate("window.__qaContexts") == 0
            checks.append(
                "optional 3D unavailable: static fallback, full-page 2D otherwise usable"
            )
        else:
            canvas = dialog.locator("canvas").first
            expect(canvas).to_be_visible(timeout=30000)
            wait_draws(pg, 5)
            expect(pg.locator('.arb-stage[data-ready="true"]')).to_be_visible(
                timeout=30000
            )
            pg.wait_for_timeout(1600)
            a, std = shot(canvas, out / f"{profile}-scene.png")
            assert std > 5, f"optional 3D canvas near-uniform (sd={std})"
            d0 = pg.evaluate("window.__qaDraws")
            p0 = pg.evaluate("window.__qaPaints")
            pg.wait_for_timeout(900)
            b, _ = shot(canvas, out / f"{profile}-scene-next.png")
            d1 = pg.evaluate("window.__qaDraws")
            p1 = pg.evaluate("window.__qaPaints")
            info.update(
                {
                    "3d_pixel_stddev": std,
                    "3d_frame_difference": changes(a, b),
                    "3d_additional_draw_calls": d1 - d0,
                }
            )
            assert p0 == p1, "2D overlay continues painting behind 3D immersive scene"
            if reduced:
                assert (
                    d1 == d0 and changes(a, b) == 0
                ), "reduced 3D keeps drawing/animating"
                pg.get_by_role(
                    "region", name="Интерактивная трёхмерная обсерватория"
                ).focus()
                pg.keyboard.press("ArrowRight")
                pg.keyboard.press("ArrowRight")
                pg.wait_for_timeout(450)
                sk, _ = shot(canvas, out / "reduced-keyboard-right.png")
                assert changes(sk, b) > 0.1, "3D keyboard camera does not move"
                checks.append(
                    "optional 3D reduced-motion: static draws and intentional keyboard rotation"
                )
            else:
                assert d1 > d0 and changes(a, b) > 0.01, "optional 3D not moving"
                checks.append(
                    "optional 3D true WebGL moving frames, 2D inactive behind modal"
                )
        pg.keyboard.press("Escape")
        expect(dialog).to_have_count(0)
        expect(openbtn).to_be_focused()
        expect(pg.locator(BACK)).to_be_visible()
        sand = pg.locator(SAND).first
        expect(sand).to_be_visible()
        pg.wait_for_timeout(400)
        assert pg.locator("canvas").count() == 1
        g0 = pg.evaluate("window.__qaDraws")
        pg.wait_for_timeout(450)
        assert pg.evaluate("window.__qaDraws") == g0, "GL draws after modal closed"
        if not reduced:
            paint0 = pg.evaluate("window.__qaPaints")
            poll(pg, lambda: pg.evaluate("window.__qaPaints") > paint0, "dust resumed")
        checks.append("Escape returns focus, unmounts 3D, restores desert")
        sw.click()
        expect(sw).to_have_attribute("aria-checked", "false")
        expect(pg.locator("canvas")).to_have_count(0)
        expect(pg.locator(BACK)).to_have_count(0)
        g0 = pg.evaluate("window.__qaDraws")
        p0 = pg.evaluate("window.__qaPaints")
        pg.wait_for_timeout(500)
        assert (
            pg.evaluate("window.__qaDraws") == g0
            and pg.evaluate("window.__qaPaints") == p0
        ), "drawing continues in ordinary mode"
        checks.append("OFF removes ambient layers and stops CPU/GL drawing")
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
        import traceback

        info["failure"] = str(e)
        info["failure_traceback"] = traceback.format_exc()
        print(profile, "failure:", info["failure_traceback"], flush=True)
        (out / f"{profile}-failure.txt").write_text(info["failure_traceback"])
        # Failure evidence must not disappear if the compositing process is
        # stalled and cannot produce a screenshot under software rendering.
        try:
            pg.screenshot(path=str(out / f"{profile}-failure.png"), timeout=12000)
        except Exception as capture_error:
            info["failure_screenshot_error"] = str(capture_error)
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
