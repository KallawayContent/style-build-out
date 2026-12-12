"""Aesthetic Builder local app. Standard library only, so any agent (Codex and others) can run it.

    python3 app/server.py            -> http://localhost:8787

Serves the app, proxies logged-out Pinterest search and images (same-origin, so the page can
read pixels for colour palettes), saves profiles to profiles/<name>.json, and downloads a
profile's B-roll library to profiles/<name>/library/.
"""
import hashlib, json, os, random, re, shutil, subprocess, sys, threading, time, urllib.parse, zipfile
from concurrent.futures import ThreadPoolExecutor
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import pin_search as ps  # noqa: E402

APP = ROOT / "app" / os.environ.get("APP_DIR", "static")
# more versions of the page: app/static-N on port PORT + N - 1, with the same API, caches and picture model
EXTRA = [] if os.environ.get("APP_DIR") else sorted((d for d in (ROOT / "app").glob("static-*") if d.name[7:].isdigit()), key=lambda d: int(d.name[7:]))
SEARCH_CACHE = ROOT / ".cache" / "search"
IMG_CACHE = ROOT / ".cache" / "img"
PROFILES = ROOT / "profiles"
for d in (SEARCH_CACHE, IMG_CACHE, PROFILES):
    d.mkdir(parents=True, exist_ok=True)
LOCK = threading.Lock()   # one Pinterest search at a time, with a pause between
MEDIA_HOSTS = {"i.pinimg.com", "v1.pinimg.com"}
FFMPEG = shutil.which("ffmpeg")   # optional: only for the videos that exist as HLS only
FFPROBE = shutil.which("ffprobe")


def _ocr_tool():
    d = ROOT / "tools" / "ocrimg"
    if os.name == "nt":
        ps, script = shutil.which("powershell"), d / "ocrwin.ps1"
        if not (ps and script.exists()):
            return None
        cmd = [ps, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(script)]
        try:
            r = subprocess.run(cmd + ["--check"], capture_output=True, text=True, timeout=60)
            return cmd if r.stdout.strip() == "ok" else None
        except Exception:
            return None
    b = d / "ocrimg"
    src = b.with_name("main.swift")
    if not b.exists() and src.exists() and shutil.which("swiftc"):
        subprocess.run(["swiftc", "-O", str(src), "-o", str(b)], capture_output=True, timeout=600)
    return [str(b)] if b.exists() else None


OCR = _ocr_tool()


def best_variant(u):
    """The biggest stream of an HLS master playlist. ffmpeg given the master downloads EVERY size (4 on Pinterest:
    240-720 px; 8-23 s a video on 2026-12-11); given one stream it downloads only that one."""
    try:
        status, body = ps._get(u, {"Accept": "*/*"}, timeout=20)
        if status != 200:
            return u
        best, size = None, -1
        lines = body.decode("utf-8", "replace").splitlines()
        for k, line in enumerate(lines):
            m = re.search(r"RESOLUTION=(\d+)x(\d+)", line)
            if line.startswith("#EXT-X-STREAM-INF") and m and k + 1 < len(lines):
                px = int(m.group(1)) * int(m.group(2))
                if px > size:
                    best, size = lines[k + 1].strip(), px
        return urllib.parse.urljoin(u, best) if best else u
    except Exception:
        return u


def hls_file(u):
    """Pinterest's HLS streams are byte ranges of ONE fragmented-MP4 file (.cmfv, video only: the masters carry no
    audio). That file is a whole video the browser plays: one request, about 0.5 s, in place of ffmpeg (4-14 s)."""
    v = best_variant(u)
    try:
        status, body = ps._get(v, {"Accept": "*/*"}, timeout=20)
        if status != 200:
            return None
        text = body.decode("utf-8", "replace")
        m = re.search(r'#EXT-X-MAP:URI="([^"]+)"', text)
        parts = {x.strip() for x in text.splitlines() if x.strip() and not x.startswith("#")}
        if m and parts == {m.group(1)}:
            return urllib.parse.urljoin(v, m.group(1))
    except Exception:
        pass
    return None
VID_CACHE = ROOT / ".cache" / "vid"
VID_CACHE.mkdir(parents=True, exist_ok=True)
VID_LOCKS = {}


PLAY = {}   # video url -> the address of a file the browser plays directly (or None)


def play_url(u):
    """Where the browser can play this video straight from Pinterest: first the one .cmfv file of the HLS stream
    (found in about 0.1 s; video only, fine for a muted preview), else the /720p/ MP4 (a 403 there takes Pinterest
    3-4 s). Chrome starts either in 0.25-0.9 s (2026-12-11), long before a whole download."""
    if u in PLAY:
        return PLAY[u]
    if urllib.parse.urlparse(u).hostname not in MEDIA_HOSTS:
        return None
    r = hls_file(u) if u.endswith(".m3u8") else None
    if not r:
        mp4 = u.replace("/hls/", "/720p/").replace(".m3u8", ".mp4") if u.endswith(".m3u8") else u
        try:
            status, _ = ps._get(mp4, {"Accept": "*/*", "Range": "bytes=0-1"}, timeout=10)
            if status in (200, 206):
                r = mp4
        except Exception:
            pass
    PLAY[u] = r
    return r


def cached_video(u):
    """A Pinterest video as an MP4 the browser can play. The /720p/ MP4 often does not exist (403: all 10 of
    Dark Cinematic's video search on 2026-12-11), so the HLS stream is copied into an MP4 with ffmpeg."""
    if urllib.parse.urlparse(u).hostname not in MEDIA_HOSTS:
        return None
    f = VID_CACHE / (hashlib.sha1(u.encode()).hexdigest() + ".mp4")
    with LOCK_DL:
        lock = VID_LOCKS.setdefault(u, threading.Lock())
    with lock:
        if f.exists():
            return f
        mp4 = u.replace("/hls/", "/720p/").replace(".m3u8", ".mp4") if u.endswith(".m3u8") else u
        try:
            status, body = ps._get(mp4, {"Accept": "*/*"}, timeout=60)
            if status == 200 and len(body) > 5000:
                f.write_bytes(body)
                return f
        except Exception:
            pass
        whole = hls_file(u) if u.endswith(".m3u8") else None
        if whole:
            try:
                status, body = ps._get(whole, {"Accept": "*/*"}, timeout=60)
                if status == 200 and len(body) > 5000:
                    f.write_bytes(body)
                    return f
            except Exception:
                pass
        if u.endswith(".m3u8") and FFMPEG:
            tmp = f.with_suffix(".part.mp4")
            r = subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-i", best_variant(u), "-c", "copy", "-movflags", "+faststart", str(tmp)],
                               capture_output=True, timeout=240)
            if r.returncode == 0 and tmp.exists() and tmp.stat().st_size > 5000:
                tmp.rename(f)
                return f
            tmp.unlink(missing_ok=True)
    return None
TEXT_FILE = ROOT / ".cache" / "text.json"
_it = ROOT / "taxonomy" / "intro_thumbs.json"   # look id -> a few Pinterest thumbnail links (made by release/export.py)
INTRO_THUMBS = json.loads(_it.read_text()) if _it.exists() else {}
TEXT = json.loads(TEXT_FILE.read_text()) if TEXT_FILE.exists() else {}   # thumbnail url -> True when it has text
LOCK_TEXT = threading.Lock()


def cached_img(url, timeout=20):
    """The picture through the same cache as /api/img (the page asks for the same thumbnails)."""
    f = IMG_CACHE / (hashlib.sha1(url.encode()).hexdigest() + ".jpg")
    if not f.exists():
        try:
            status, body = ps._get(url, {"Accept": "image/*"}, timeout=timeout)
            if status != 200:
                return None
            f.write_bytes(body)
        except Exception:
            return None
    return f


def _emb_python():
    for c in (os.environ.get("AB_PY"), None):
        if c and Path(c).exists():
            return c
    return None


class Embedder:
    def __init__(self):
        self.proc, self.off, self.info = None, "starting", {}
        self.pipe = threading.Lock()          # one request at a time on the helper's pipe
        self.qlock, self.wake = threading.Lock(), threading.Event()
        self.queue, self.done, self.failed = [], set(), set()

    def start(self):
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        # AB_MODEL=0: no picture model (the hosted site: "try ... having the site just rank by color, light,
        # and texture and see if it's good enough"); the page then ranks by colour, light and texture alone
        if os.environ.get("AB_MODEL") == "0":
            self.off = "off (AB_MODEL=0)"
            return
        py = _emb_python()
        if not py:
            self.off = "no Python with torch + transformers (set AB_PY)"
            return
        try:
            self.proc = subprocess.Popen([py, str(ROOT / "app" / "embedder.py")], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         stderr=subprocess.DEVNULL, text=True, bufsize=1)
            self.info = self._read()
            if not self.info.get("ready"):
                raise RuntimeError(str(self.info))
            self.off = None
            print(f"picture model ready: {self.info.get('model')} on {self.info.get('device')} in {self.info.get('load_s')} s", flush=True)
        except Exception as e:
            self.off = f"picture model failed to start: {e}"
            print(self.off, flush=True)
            return
        while True:
            self.wake.wait(2)
            self.wake.clear()
            while True:
                with self.qlock:
                    part, self.queue = self.queue[:32], self.queue[32:]
                if not part:
                    break
                files, keys = [], {}
                for u in part:
                    f = cached_img(u)
                    k = f.stem if f else hashlib.sha1(u.encode()).hexdigest()
                    keys[k] = u
                    if f:
                        files.append([k, str(f)])
                    else:
                        self.failed.add(u)
                try:
                    r = self.ask({"op": "embed", "files": files})
                    bad = set(r.get("failed", []))
                except Exception:
                    bad = set(keys)
                for k, u in keys.items():
                    (self.failed if k in bad else self.done).add(u)

    def _read(self):
        while True:
            line = self.proc.stdout.readline()
            if not line:
                raise RuntimeError("the picture model stopped")
            try:
                return json.loads(line)
            except ValueError:
                continue                       # a stray print from a library

    def ask(self, req):
        with self.pipe:
            self.proc.stdin.write(json.dumps(req) + "\n")
            self.proc.stdin.flush()
            return self._read()

    def want(self, urls):
        """Queue pictures (thumbnail urls) for their vectors; the ones already done or queued are skipped."""
        if self.off and self.off != "starting":
            return
        with self.qlock:
            q = set(self.queue)
            new = [u for u in dict.fromkeys(urls) if u and u not in self.done and u not in self.failed and u not in q]
            self.queue.extend(new)
        if new:
            self.wake.set()

    def rank(self, keeps, trash, cands, texts=(), tcands=()):
        """{"pending": n} while vectors are still being made, then {"scores": {url: [pos, neg]}}.
        texts + tcands: also {"text": {url: how close the picture is to the user's topic}} ()."""
        if self.off:
            return {"off": self.off}
        allu = list(dict.fromkeys(keeps + trash + cands + list(tcands)))
        self.want(allu)
        pending = [u for u in allu if u not in self.done and u not in self.failed]
        if pending:
            return {"pending": len(pending), "total": len(allu)}
        key = lambda u: hashlib.sha1(u.encode()).hexdigest()
        r = self.ask({"op": "rank", "keeps": [key(u) for u in keeps], "trash": [key(u) for u in trash], "cands": [key(u) for u in cands],
                      "texts": list(texts)[:40], "tcands": [key(u) for u in tcands]})
        back = {key(u): u for u in list(cands) + list(tcands)}
        return {"scores": {back[k]: v for k, v in r.get("scores", {}).items() if k in back},
                "text": {back[k]: v for k, v in (r.get("text") or {}).items() if k in back},
                "textall": {back[k]: v for k, v in (r.get("textall") or {}).items() if k in back}}


EMB = Embedder()


def _is_text(found):
    """2+ confident words, or 1 big word (a text card). Same rule as the engine's has_text."""
    t = [x for x in found if x[1] >= .5 and re.search(r"[A-Za-z]{3,}", x[0])]
    words = sum(len(re.findall(r"[A-Za-z]{2,}", x[0])) for x in t)
    return words >= 2 or (words >= 1 and any(len(x) > 2 and x[2] >= .02 for x in t))


def with_text(urls):
    """The thumbnail urls whose picture has words on it (quote cards, ads, watermarks, subtitles)."""
    if not OCR:
        return set()
    todo = [u for u in dict.fromkeys(urls) if u not in TEXT]
    if todo:
        with ThreadPoolExecutor(8) as ex:
            # 6 s per thumbnail: one Pinterest picture that never answers held a whole search for 20 s (2026-12-11 test:
            # 6 of 34 searches took 22 s in the text check, the rest 1-4 s); a picture that does not come is not checked
            files = list(ex.map(lambda u: cached_img(u, 6), todo))
        pairs = [(u, f) for u, f in zip(todo, files) if f]
        if pairs:
            try:
                r = subprocess.run(OCR + [str(f) for _, f in pairs], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
                found = {}
                for line in r.stdout.splitlines():
                    try:
                        d = json.loads(line); found[d["file"]] = d["text"]
                    except Exception:
                        pass
                with LOCK_TEXT:
                    for u, f in pairs:
                        if str(f) in found:
                            TEXT[u] = _is_text(found[str(f)])
                    TEXT_FILE.write_text(json.dumps(TEXT))
            except Exception:
                pass
    return {u for u in urls if TEXT.get(u)}
def video_text(u):
    """True when frames INSIDE a video have words on them: the thumbnail check sees only the cover frame, and
    captions often come in later. The video is downloaded once (the zip uses the same file), then 4 frames at 15, 40, 65
    and 90 % of its length are read with OCR. A video that cannot be read counts as clean (as a picture that does not come)."""
    k = "v:" + u
    if k in TEXT:
        return TEXT[k]
    if not (OCR and FFMPEG):
        return False
    # the fast way: the file the browser plays (found in ~0.1 s, one request); cached_video tries the /720p/ MP4 first, and its
    # 403 takes Pinterest 3-4 s (2026-12-11: 2.4 s a video that way). A video already downloaded for a zip is used as it is.
    h = hashlib.sha1(u.encode()).hexdigest()
    f, tmp = VID_CACHE / (h + ".mp4"), None
    if not f.exists():
        src = play_url(u)
        if not src:
            return False
        try:
            status, body = ps._get(src, {"Accept": "*/*"}, timeout=40)
        except Exception:
            return False
        if status != 200 or len(body) < 5000:
            return False
        tmp = f = VID_CACHE / "frames" / (h + ".src")
        f.parent.mkdir(exist_ok=True)
        f.write_bytes(body)
    dur = 6.0
    if FFPROBE:
        try:
            dur = float(subprocess.run([FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)],
                                       capture_output=True, text=True, timeout=20).stdout.strip() or 6)
        except Exception:
            pass
    d = VID_CACHE / "frames"; d.mkdir(exist_ok=True)
    frames = []
    for i, t in enumerate((.15, .4, .65, .9)):
        out = d / f"{h}_{i}.jpg"
        subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-ss", f"{dur * t:.2f}", "-i", str(f), "-frames:v", "1", "-vf", "scale=540:-2", str(out)],
                       capture_output=True, timeout=30)
        if out.exists():
            frames.append(out)
    if tmp:
        tmp.unlink(missing_ok=True)   # (only the frames are kept)
    if not frames:
        return False
    has = False
    try:
        r = subprocess.run(OCR + [str(x) for x in frames], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
        for line in r.stdout.splitlines():
            try:
                if _is_text(json.loads(line)["text"]):
                    has = True
            except Exception:
                pass
    except Exception:
        return False
    with LOCK_TEXT:
        TEXT[k] = has
        TEXT_FILE.write_text(json.dumps(TEXT))
    return has


DOWNLOADS = {}            # profile name -> status of its library download
LOCK_DL = threading.Lock()


def phrases(a):
    """The look's own searches, then its other names: more depth for "more like these"."""
    out, seen = [], set()
    for q in list(a["search"]) + [k if "aesthetic" in k else f"{k} aesthetic" for k in a.get("aka", [])] + [f"{a['name'].lower()} aesthetic"]:
        if q.lower().strip() not in seen:
            seen.add(q.lower().strip()); out.append(q)
    return out


def aesthetics():
    d = json.loads((ROOT / "taxonomy" / "aesthetics.json").read_text())
    for a in d["aesthetics"]:
        a["phrases"] = phrases(a)
    return d


def look(aid):
    return next(x for x in aesthetics()["aesthetics"] if x["id"] == aid)


def safe_name(s):
    return "".join(c for c in (s or "me").lower() if c.isalnum() or c in "-_")[:40] or "me"


def _cache_file(q, page, scope="pins"):
    return SEARCH_CACHE / (q.replace("/", "_").replace(" ", "_")[:120] + ("" if scope == "pins" else f"__{scope}")
                           + ("" if page == 1 else f"__p{page}") + ".json")


def _read_cache(f):
    d = json.loads(f.read_text())
    return d if isinstance(d, dict) else {"pins": d, "bookmark": None}   # old cache files are a bare list


def search_page(q, page=1, scope="pins"):
    """One page of results for a phrase, cached. Page n needs the bookmark of page n-1."""
    f = _cache_file(q, page, scope)
    if f.exists():
        return _read_cache(f)
    bookmark = None
    if page > 1:
        prev = search_page(q, page - 1, scope)
        bookmark = prev.get("bookmark")
        if not bookmark:
            return {"pins": [], "bookmark": None}
    with LOCK:
        if f.exists():
            return _read_cache(f)
        pins, bm = ps.search(q, 25, bookmark, scope)
        d = {"pins": pins, "bookmark": bm}
        f.write_text(json.dumps(d))
        ps.pause(1.0, 2.0)
        return d


def search_cached(q):
    return search_page(q, 1)["pins"]


def item(p, aid, q):
    big = p["mid"].replace("/474x/", "/736x/")
    vu = p.get("video_url")
    # about 1 in 6 guessed /720p/ MP4s is 403; the HLS stream of the same hash always exists (2026-12-11)
    hls = vu.replace("/720p/", "/hls/").replace(".mp4", ".m3u8") if vu and "/720p/" in vu else None
    return {"pin": p["id"], "aesthetic": aid, "url": big, "orig": p.get("orig") or big,
            # relative links: they work at the root (localhost) and under BASE_PATH (kallawayai.com/style-build-out)
            "src": "api/img?u=" + urllib.parse.quote(big), "thumb": "api/img?u=" + urllib.parse.quote(p["thumb"]),
            "video": p["video"], "video_url": vu, "video_hls": hls, "sig": p.get("sig"), "color": p.get("color"), "raw_thumb": p["thumb"],
            "w": p.get("w"), "h": p.get("h"), "query": q}


# tutorials, presets and text posts are not B-roll (colour-grade searches pull many of them). Only about
# 40 % of pins have a title, so this catches part of them; the user removes the rest with a click.
JUNK = re.compile(r"\b(tutorials?|how to|how can i|learn|presets?|lightroom|photoshop|picsart|capcut|luts?|fonts?|"
                  r"templates?|mockups?|step by step|guide|course|tips|quotes?)\b", re.I)


def unusable(p):
    """Too tall for a B-roll frame, or a tutorial / text post by its title."""
    return bool(p.get("w") and p.get("h") and p["h"] / p["w"] > 2.2) or bool(JUNK.search(p.get("title") or ""))


def pins_for(aid, n, skip=(), still=False):
    """n distinct pins for one aesthetic, drawn across its search phrases, none with text on it.
    still=True: no video pins (the swipe deck shows still images only)."""
    a = look(aid)
    seen, out = set(skip), []
    for q in a["search"]:
        try:
            pins = search_cached(q)
        except ps.Blocked:
            break
        random.shuffle(pins)
        cands = []
        for p in pins:
            if p["thumb"] in seen or unusable(p) or (still and p["video"]):
                continue
            seen.add(p["thumb"])
            cands.append(item(p, aid, q))
        bad = with_text([c["raw_thumb"] for c in cands])
        for c in cands:
            if c["raw_thumb"] not in bad:
                out.append(c)
                if len(out) >= n:
                    EMB.want([x["raw_thumb"] for x in out])
                    return out
    EMB.want([x["raw_thumb"] for x in out])
    return out


def phrase_page(aid, qi, page, scope="pins", cached_only=False, custom=None):
    """Every usable pin of one search phrase of one look, one page deep (for "more like these").
    custom = a phrase the page made: the look + the user's topic ("dark cinematic server room")."""
    if custom:
        q = re.sub(r"[^\w &'+-]", " ", custom)[:90].strip()
        if not q:
            return {"items": [], "more": False}
    else:
        ph = phrases(look(aid))
        if qi >= len(ph):
            return {"items": [], "more": False}
        q = ph[qi]
    if cached_only and not _cache_file(q, page, scope).exists():
        return {"items": [], "more": False, "cached": False}
    t0 = time.time()
    try:
        d = search_page(q, page, scope)
    except ps.Blocked as e:
        return {"items": [], "more": False, "blocked": str(e)}
    except Exception as e:  # network error on one phrase: skip it, keep going
        return {"items": [], "more": False, "error": str(e)}
    items = [item(p, aid, q) for p in d["pins"] if not unusable(p)]
    if scope == "videos":
        items = [x for x in items if x["video_url"]]
    t1 = time.time()
    bad = with_text([x["raw_thumb"] for x in items])
    items = [x for x in items if x["raw_thumb"] not in bad]
    EMB.want([x["raw_thumb"] for x in items])
    # one line per search in .cache/server.log, to see where a slow build spends its time
    print(f"{time.strftime('%H:%M:%S')} search {scope:6} p{page} {q[:40]:40} search {t1 - t0:5.1f}s  text {time.time() - t1:5.1f}s  "
          f"{len(items):2} kept, {len(bad)} with words", flush=True)
    return {"items": items, "more": bool(d.get("bookmark")), "query": q}


# ---------- library download ----------
def _ext(url):
    e = os.path.splitext(urllib.parse.urlparse(url).path)[1].lower()
    return e if e in (".jpg", ".jpeg", ".png", ".webp", ".gif", ".mp4") else ".jpg"


DL_DIR = ROOT / ".cache" / "dl"


class _ZipSink:
    def __init__(self, path): self.zf = zipfile.ZipFile(path, "w", zipfile.ZIP_STORED)
    def text(self, fn, s): self.zf.writestr(fn, s)
    def data(self, fn, b): self.zf.writestr(fn, b)
    def file(self, fn, src): self.zf.write(src, fn)
    def close(self): self.zf.close()


class _DirSink:
    def __init__(self, root): self.root = Path(root)
    def _p(self, fn):
        p = self.root / fn; p.parent.mkdir(parents=True, exist_ok=True); return p
    def text(self, fn, s): self._p(fn).write_text(s, encoding="utf-8")
    def data(self, fn, b): self._p(fn).write_bytes(b)
    def file(self, fn, src): shutil.copyfile(src, self._p(fn))
    def close(self): pass


SKILL_FILE = "For ChatGPT/my-style-build-out.md"
SKILL_README = ("Your style for ChatGPT and Codex.\n\n"
                "- ChatGPT: upload my-style-build-out.md (or paste its text) and say \"read this and help me with B-roll in my style\".\n"
                "  ChatGPT cannot open a folder on your computer: drag a few of your pictures into the chat too.\n"
                "- Codex: say \"read my-style-build-out.md and follow it\". Codex saves it as a skill in ~/.codex/skills/my-style-build-out/,\n"
                "  can open every file here, and can run the searches and download more B-roll in your style to your computer.\n")


def _collect(st, items, skill, sink):
    """Every piece of the library into the sink (a zip or a folder), with the file for the user's AI and manifest.json."""
    manifest = []
    if skill:   # the file for the user's own AI: their styles, more searches, and how to check what it finds
        sink.text(SKILL_FILE, skill)
        sink.text("For ChatGPT/README.txt", SKILL_README)

    def one(args):
        i, it = args
        look_name = safe_name(it.get("aesthetic", "look").replace("v3-", ""))
        # folders: the pieces in the user's topic, and the pieces they kept in the swipe deck
        folder = ("Your picks/" if it.get("picked") else
                  (re.sub(r"[^\w &+-]", "", "Your look in " + str(it["topic"]))[:60].strip() + "/") if it.get("topic") else "")
        rec = {"pin": it.get("pin"), "aesthetic": it.get("aesthetic"), "match": it.get("match"),
               "pin_url": f"https://www.pinterest.com/pin/{it.get('pin')}/"}
        v = it.get("video_hls") or it.get("video_url")
        if v:   # the same playable MP4 as the swipe deck and the hover preview (cached_video)
            src = cached_video(v)
            if src:
                fn = f"{folder}{i + 1:03d}-{look_name}.mp4"
                with LOCK_DL:
                    sink.file(fn, src)
                    st["done"] += 1
                    manifest.append({**rec, "file": fn, "video": True, "source": v})
                return
        for u in (it.get("orig"), it.get("url")):
            if not u or urllib.parse.urlparse(u).hostname not in MEDIA_HOSTS:
                continue
            fn = f"{folder}{i + 1:03d}-{look_name}{_ext(u)}"
            try:
                status, body = ps._get(u, {"Accept": "*/*"}, timeout=60)
                if status != 200 or len(body) < 500:
                    continue
                r = {**rec, "file": fn, "video": False, "source": u}
                if it.get("video"):
                    r["note"] = "video pin saved as its still frame"
                with LOCK_DL:
                    sink.data(fn, body)
                    st["done"] += 1
                    manifest.append(r)
                return
            except Exception:
                continue
        with LOCK_DL:
            st["failed"] += 1

    def safe(args):
        try:
            one(args)
        except Exception:
            with LOCK_DL:
                st["failed"] += 1

    with ThreadPoolExecutor(4) as ex:
        list(ex.map(safe, enumerate(items)))
    manifest.sort(key=lambda r: r["file"])
    sink.text("manifest.json", json.dumps(manifest, indent=1))
    sink.close()


def _download(name, items, skill=""):
    """Every piece into ONE zip that the browser then downloads; the zip is built in .cache/dl/, the browser puts it in its downloads folder."""
    st = DOWNLOADS[name]
    DL_DIR.mkdir(parents=True, exist_ok=True)
    tmp = DL_DIR / f"{name}.zip.part"
    try:
        _collect(st, items, skill, _ZipSink(tmp))
        os.replace(tmp, DL_DIR / f"{name}.zip")
        st["zip"] = st["zip_name"]
    except Exception as e:
        st["error"] = str(e)
    finally:
        st["running"] = False
    st["finished"] = time.time()


# SEND TO CHATGPT SAVES THE FILES TOO: a page cannot attach files to ChatGPT, and ChatGPT cannot open a folder on the computer,
# but Codex can. So the same pieces as the zip go into a plain FOLDER in Downloads, and the text for the AI names that folder.
SAVE_DIR = os.environ.get("SAVE_DIR")   # set = always this folder
FOLDERS = {}              # profile name -> status of its folder save


def _browser_downloads(ua):
    """The folder where the user's browser saves downloads. Chrome, Edge, Brave, Arc: download.default_directory in the Preferences file of the profile
    used last; Firefox: browser.download.dir in prefs.js; else (Safari, or nothing set) the standard Downloads folder."""
    home, ua = Path.home(), ua or ""
    tries = []
    if "Firefox/" in ua:
        for base in (home / "Library/Application Support/Firefox/Profiles", Path(os.environ.get("APPDATA", "")) / "Mozilla/Firefox/Profiles",
                     home / ".mozilla/firefox"):
            for f in base.glob("*/prefs.js") if str(base) and base.is_dir() else []:
                try:
                    s = f.read_text(errors="ignore")
                    if re.search(r'user_pref\("browser\.download\.folderList",\s*2\)', s):
                        m = re.search(r'user_pref\("browser\.download\.dir",\s*"((?:[^"\\]|\\.)*)"\)', s)
                        if m:
                            tries.append((f.stat().st_mtime, m.group(1).encode().decode("unicode_escape")))
                except Exception:
                    pass
    elif "Chrome/" in ua:     # Chrome, Edge, Brave, Arc: the profile used last (Local State), else the Preferences file changed last
        la = Path(os.environ.get("LOCALAPPDATA", ""))
        names = ["Microsoft Edge"] if "Edg/" in ua else ["Google/Chrome", "BraveSoftware/Brave-Browser", "Arc/User Data"]
        win = {"Microsoft Edge": "Microsoft/Edge/User Data", "Google/Chrome": "Google/Chrome/User Data",
               "BraveSoftware/Brave-Browser": "BraveSoftware/Brave-Browser/User Data"}
        lin = {"Microsoft Edge": "microsoft-edge", "Google/Chrome": "google-chrome", "BraveSoftware/Brave-Browser": "BraveSoftware/Brave-Browser"}
        bases = [home / "Library/Application Support" / p for p in names]
        bases += [la / win[p] for p in names if p in win] if str(la) not in ("", ".") else []
        bases += [home / ".config" / lin[p] for p in names if p in lin]
        for base in bases:
            if not base.is_dir():
                continue
            last = None
            try:
                last = json.loads((base / "Local State").read_text(errors="ignore")).get("profile", {}).get("last_used")
            except Exception:
                pass
            for f in base.glob("*/Preferences"):
                try:
                    d = (json.loads(f.read_text(errors="ignore")).get("download") or {}).get("default_directory")
                    rank = 1e12 if f.parent.name == last else f.stat().st_mtime
                    tries.append((rank, d or str(home / "Downloads")))
                except Exception:
                    pass
    for _, d in sorted(tries, reverse=True):   # the profile used last
        if d and os.path.isdir(d):
            return Path(d)
    return home / "Downloads"


def _new_folder(title, base):
    """A new folder "Aesthetic assets - <look>" in the browser's downloads folder (a number after it if the name is taken). That
    folder not writable (a macOS privacy setting can block it): the folder goes in this tool's own folder instead."""
    name = f"Aesthetic assets - {title}"
    for root in (Path(base), ROOT / "My B-roll"):
        try:
            root.mkdir(parents=True, exist_ok=True)
            p, n = root / name, 2
            while p.exists():
                p, n = root / f"{name} {n}", n + 1
            p.mkdir()
            return p
        except OSError:
            continue
    raise OSError("no folder can be made in the downloads folder or in the app folder")


def _to_folder(st, items, skill, path):
    try:
        _collect(st, items, skill, _DirSink(path))
    except Exception as e:
        st["error"] = str(e)
    finally:
        st["running"] = False
    st["finished"] = time.time()



# HOSTED UNDER A PATH: BASE_PATH=/style-build-out makes the server answer under it;
# the pages use relative links ("api/search"), so the same files work at the root (localhost) and under the path.
BASE = os.environ.get("BASE_PATH", "").rstrip("/")


class H(SimpleHTTPRequestHandler):
    def _base(self):
        """Strip BASE from the path. False = the reply is sent (a redirect, or a path outside BASE)."""
        if not BASE:
            return True
        u = urllib.parse.urlparse(self.path)
        if u.path == BASE:
            self.send_response(301); self.send_header("Location", BASE + "/" + (("?" + u.query) if u.query else "")); self.end_headers()
            return False
        if not u.path.startswith(BASE + "/"):
            self.send_error(404)
            return False
        self.path = self.path[len(BASE):]
        return True

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(APP), **k)

    def log_message(self, *a):
        pass

    # NO OLD PAGE FROM THE BROWSER'S CACHE: a reply with no
    # Cache-Control of its own gets "no-cache", so the browser asks again each time (an unchanged file = a short 304) and an update
    # of the tool shows at once. Pictures and videos keep their own max-age.
    def send_header(self, k, v):
        if k.lower() == "cache-control":
            self._cc = True
        super().send_header(k, v)

    def end_headers(self):
        if not getattr(self, "_cc", False):
            super().send_header("Cache-Control", "no-cache")
        self._cc = False
        super().end_headers()

    def send_json(self, obj, code=200):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def send_file(self, b, ctype, cache=True):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        if cache:
            self.send_header("Cache-Control", "max-age=86400")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def send_video(self, f):
        size = f.stat().st_size
        a, b = 0, size - 1
        rng = self.headers.get("Range") or ""
        if rng.startswith("bytes="):
            x, _, y = rng[6:].partition("-")
            a = int(x or 0)
            b = min(int(y), size - 1) if y else size - 1
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {a}-{b}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", "video/mp4")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "max-age=86400")
        self.send_header("Content-Length", str(b - a + 1))
        self.end_headers()
        with open(f, "rb") as fh:
            fh.seek(a)
            self.wfile.write(fh.read(b - a + 1))

    def do_GET(self):
        if not self._base():
            return
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        if u.path == "/api/aesthetics":
            return self.send_json(aesthetics())
        if u.path == "/api/pins":
            n = int(q.get("n", ["10"])[0])
            return self.send_json(pins_for(q["id"][0], n, still=q.get("still", ["0"])[0] == "1"))
        if u.path == "/api/search":
            scope = "videos" if q.get("scope", ["pins"])[0] == "videos" else "pins"
            return self.send_json(phrase_page(q["id"][0], int(q.get("qi", ["0"])[0]), int(q.get("page", ["1"])[0]), scope,
                                              q.get("cached", ["0"])[0] == "1", q.get("q", [None])[0]))
        if u.path == "/api/video":
            src = q.get("u", [""])[0]
            if "resolve" in q:   # a warm-up from the deck: find the address now, play it later
                return self.send_json({"url": play_url(src)})
            if "play" in q:
                direct = play_url(src)
                if direct:
                    self.send_response(302)
                    self.send_header("Location", direct)
                    self.send_header("Cache-Control", "max-age=3600")
                    self.end_headers()
                    return
            f = cached_video(src)
            if not f:
                return self.send_json({"error": "no playable video"}, 404)
            return self.send_video(f)
        if u.path == "/api/download":
            return self.send_json(DOWNLOADS.get(safe_name(q.get("name", ["me"])[0]), {"running": False, "total": 0}))
        if u.path == "/api/folder":
            return self.send_json(FOLDERS.get(safe_name(q.get("name", ["me"])[0]), {"running": False, "total": 0}))
        if u.path == "/api/download/file":
            name = safe_name(q.get("name", ["me"])[0])
            f = DL_DIR / f"{name}.zip"
            if not f.exists():
                return self.send_json({"error": "no download"}, 404)
            fn = DOWNLOADS.get(name, {}).get("zip_name") or "Aesthetic assets.zip"
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Length", str(f.stat().st_size))
            self.send_header("Content-Disposition", "attachment; filename=\"assets.zip\"; filename*=UTF-8''" + urllib.parse.quote(fn))
            self.end_headers()
            with open(f, "rb") as fh:
                shutil.copyfileobj(fh, self.wfile, 1 << 20)
            return
        if u.path == "/api/img":
            url = q.get("u", [""])[0]
            if urllib.parse.urlparse(url).hostname != "i.pinimg.com":
                return self.send_json({"error": "only i.pinimg.com"}, 400)
            f = IMG_CACHE / (hashlib.sha1(url.encode()).hexdigest() + ".jpg")
            if not f.exists():
                try:
                    f.write_bytes(ps.fetch_image(url))
                except Exception as e:
                    return self.send_json({"error": str(e)}, 502)
            return self.send_file(f.read_bytes(), "image/jpeg")
        if u.path.startswith("/sheets/"):
            f = ROOT / "review" / u.path.lstrip("/")
            if f.exists() and f.suffix == ".jpg":
                return self.send_file(f.read_bytes(), "image/jpeg")
            # no stored sheet (the public copy stores no Pinterest pictures): a Pinterest thumbnail of that look instead
            th = INTRO_THUMBS.get(Path(u.path).stem) or []
            if th:
                self.send_response(302); self.send_header("Location", th[hash(u.query or u.path) % len(th)]); self.end_headers(); return
        return super().do_GET()

    def do_POST(self):
        if not self._base():
            return
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/api/profile":
            name = safe_name(body.get("name"))
            (PROFILES / f"{name}.json").write_text(json.dumps(body, indent=1))
            return self.send_json({"saved": f"profiles/{name}.json"})
        if self.path == "/api/rank":
            return self.send_json(EMB.rank(body.get("keeps") or [], body.get("trash") or [], body.get("cands") or [],
                                           body.get("texts") or [], body.get("tcands") or []))
        if self.path == "/api/vtext":   # the videos (of these urls) with words inside them; 6 at a time
            urls = [str(x) for x in (body.get("urls") or [])][:60]
            with ThreadPoolExecutor(12) as ex:
                flags = list(ex.map(video_text, urls))
            return self.send_json({"text": [u for u, t in zip(urls, flags) if t], "checked": len(urls)})
        if self.path == "/api/download":
            name = safe_name(body.get("name"))
            items = body.get("items") or []
            if DOWNLOADS.get(name, {}).get("running"):
                return self.send_json(DOWNLOADS[name])
            title = re.sub(r"[^\w &'-]", "", str(body.get("title") or "my look"))[:40].strip() or "my look"
            DOWNLOADS[name] = {"running": True, "total": len(items), "done": 0, "failed": 0, "zip": None,
                               "zip_name": f"Aesthetic assets - {title}.zip", "started": time.time()}
            threading.Thread(target=_download, args=(name, items, str(body.get("skill") or "")[:400000]), daemon=True).start()
            return self.send_json(DOWNLOADS[name])
        if self.path == "/api/folder":
            # the pieces into a folder in Downloads; "{{FOLDER}}" in the AI file becomes the folder's path
            if BASE or os.environ.get("NO_FOLDER"):   # a server on the web cannot save into the user's Downloads: the text only
                return self.send_json({"running": False, "hosted": True})
            name = safe_name(body.get("name"))
            items = body.get("items") or []
            skill = str(body.get("skill") or "")[:400000]
            sig = hashlib.sha1(json.dumps([[i.get("pin"), i.get("video_hls") or i.get("video_url") or i.get("orig") or i.get("url"),
                                            i.get("topic"), bool(i.get("picked"))] for i in items]).encode()).hexdigest()
            st = FOLDERS.get(name)
            if st and st.get("sig") == sig and (st.get("running") or (not st.get("error") and os.path.isdir(st.get("path") or ""))):
                if not st.get("running") and skill:   # the same pieces again: only the AI file is written again
                    _DirSink(st["path"]).text(SKILL_FILE, skill.replace("{{FOLDER}}", st["path"]))
                return self.send_json(st)
            title = re.sub(r"[^\w &'-]", "", str(body.get("title") or "my look"))[:40].strip() or "my look"
            try:
                path = _new_folder(title, SAVE_DIR or _browser_downloads(self.headers.get("User-Agent")))
            except OSError as e:
                return self.send_json({"running": False, "error": str(e)}, 500)
            FOLDERS[name] = st = {"running": True, "total": len(items), "done": 0, "failed": 0, "path": str(path),
                                  "sig": sig, "started": time.time()}
            threading.Thread(target=_to_folder, args=(st, items, skill.replace("{{FOLDER}}", str(path)), path), daemon=True).start()
            return self.send_json(st)
        if self.path == "/api/reveal":   # "Show the folder": only a folder this server made
            p = (FOLDERS.get(safe_name(body.get("name"))) or {}).get("path")
            if not p or not os.path.isdir(p):
                return self.send_json({"error": "no folder"}, 404)
            try:
                if sys.platform == "darwin":
                    subprocess.Popen(["open", p])
                elif os.name == "nt":
                    os.startfile(p)
                else:
                    subprocess.Popen(["xdg-open", p])
            except Exception as e:
                return self.send_json({"error": str(e)}, 500)
            return self.send_json({"ok": True})
        self.send_json({"error": "not found"}, 404)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8787))
    print(f"Aesthetic Builder on http://localhost:{port}" + ("" if OCR else "  (no OCR: the text filter is off)"))
    EMB.start()
    for d in EXTRA:
        n = int(d.name[7:])
        HN = type(f"H{n}", (H,), {"__init__": (lambda dd: lambda self, *a, **k: SimpleHTTPRequestHandler.__init__(self, *a, directory=str(dd), **k))(d)})
        threading.Thread(target=ThreadingHTTPServer(("127.0.0.1", port + n - 1), HN).serve_forever, daemon=True).start()
        print(f"version {n} of the page on http://localhost:{port + n - 1}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
