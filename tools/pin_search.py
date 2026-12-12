"""Logged-out Pinterest search (no account, no API key).

    python tools/pin_search.py "old money aesthetic men" [n]

Prints one JSON line per pin: id, thumb urls, size, whether it is a video.
Logged-in grabs got an account limited after 51 searches (Editing Engine Map),
so this never sends cookies or a login. Keep a pause between searches.
"""
import json, sys, time, random, urllib.request, urllib.parse

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
      "(KHTML, like Gecko) Version/17.0 Safari/605.1.15")
ENDPOINT = "https://www.pinterest.com/resource/BaseSearchResource/get/"


class Blocked(Exception):
    pass


def _get(url, headers, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **headers})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def search(query, n=25, bookmark=None, scope="pins"):
    """One page of results (Pinterest gives about 25 per page).
    scope "videos" = video pins only (works logged out, tested 2026-12-11)."""
    opts = {"query": query, "scope": scope, "page_size": n,
            "bookmarks": [bookmark] if bookmark else []}
    params = {"source_url": f"/search/{scope}/?q=" + urllib.parse.quote(query),
              "data": json.dumps({"options": opts, "context": {}})}
    status, body = _get(ENDPOINT + "?" + urllib.parse.urlencode(params), {
        "Accept": "application/json",
        "X-Requested-With": "XMLHttpRequest",
        "X-Pinterest-PWS-Handler": "www/search/[scope].js"})
    if status in (403, 429):
        raise Blocked(f"HTTP {status}")
    if status != 200:
        raise RuntimeError(f"HTTP {status}")
    data = json.loads(body)["resource_response"]
    pins = []
    for p in data.get("data", {}).get("results", []):
        im = p.get("images") or {}
        if p.get("type") != "pin" or "236x" not in im:
            continue
        orig = im.get("orig") or im.get("736x") or im["236x"]
        video_url = _video_url(p)
        is_video = bool(video_url) or bool(p.get("videos")) or _story_has_video(p.get("story_pin_data"))
        pins.append({
            "id": p.get("id"),
            "thumb": im["236x"]["url"],
            "mid": (im.get("474x") or im["236x"])["url"],
            "orig": orig["url"],
            "w": orig.get("width"), "h": orig.get("height"),
            "video": is_video,
            "video_url": video_url,
            "sig": p.get("image_signature"),
            "color": p.get("dominant_color"),
            "title": (p.get("grid_title") or p.get("title") or "")[:120],
        })
    return pins, data.get("bookmark")


def _story_has_video(sp):
    for pg in (sp or {}).get("pages") or []:
        if pg.get("video_signature"):
            return True
        for bl in pg.get("blocks") or []:
            if "video" in str(bl.get("block_type", "")) + str(bl.get("type", "")) or bl.get("video"):
                return True
    return False


def _mp4(video_list):
    """A direct MP4 from a pin's video_list. Pinterest gives HLS (.m3u8) to logged-out users,
    but the same video is also served as /720p/<hash>.mp4 (tested 2026-12-11)."""
    if not video_list:
        return None
    for k in ("V_720P", "V_EXP7", "V_EXP6", "V_EXP5", "V_EXP4"):
        u = (video_list.get(k) or {}).get("url")
        if u and u.endswith(".mp4"):
            return u
    for v in video_list.values():
        u = (v or {}).get("url") or ""
        if u.endswith(".mp4"):
            return u
        if u.endswith(".m3u8") and "/hls/" in u:
            return u.replace("/hls/", "/720p/").replace(".m3u8", ".mp4")
    return None


def _video_url(p):
    u = _mp4((p.get("videos") or {}).get("video_list"))
    if u:
        return u
    for pg in (p.get("story_pin_data") or {}).get("pages") or []:
        for bl in pg.get("blocks") or []:
            u = _mp4((bl.get("video") or {}).get("video_list"))
            if u:
                return u
    return None


def fetch_image(url):
    status, body = _get(url, {"Accept": "image/*"})
    if status != 200:
        raise RuntimeError(f"image HTTP {status}")
    return body


def pause(lo=2.0, hi=4.0):
    time.sleep(random.uniform(lo, hi))


if __name__ == "__main__":
    q = sys.argv[1]
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 25
    pins, _ = search(q, n)
    for p in pins:
        print(json.dumps(p))
