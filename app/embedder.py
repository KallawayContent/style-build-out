"""The picture model of the asset ranking.

The colour ranking in the page knows HOW a picture looks (light, colour, texture), not WHAT is in it. This helper gives every
picture a SigLIP 2 vector (Google, Apache-2.0, runs on the Mac's GPU, free), so the ranking can also find pictures whose CONTENT
is close to the exact pictures the user kept (a car at night, a woman in a field) and far from the ones they trashed.

in JSON lines on stdin / stdout. Without that Python or the model, the app runs as before (colour ranking only).
  {"op": "embed", "files": [[key, path], ...]}                     -> {"ok": n, "failed": [key, ...]}
  {"op": "rank", "keeps": [key], "trash": [key], "cands": [key]}   -> {"scores": {key: [pos, neg]}, "missing": [key]}
     + "texts": [str], "tcands": [key]                              -> + "text": {key: the best similarity to one of the texts}
  (the texts = the user's topic, "a photo of a server room": SigLIP 2 also reads text)
A vector is saved once per picture: .cache/emb/<key>.npy (float16, unit length).
"""
import json, os, sys, time
from pathlib import Path

import numpy as np
import torch
from PIL import Image
from transformers import AutoModel, AutoProcessor

EMB = Path(__file__).resolve().parent.parent / ".cache" / "emb"
EMB.mkdir(parents=True, exist_ok=True)
LOCAL = Path.home() / ".cache" / "siglip2-so400m-384"
MODEL = os.environ.get("AB_SIGLIP_MODEL") or (str(LOCAL) if (LOCAL / "model.safetensors").exists() else "google/siglip2-so400m-patch14-384")
BATCH = 16


def say(d):
    sys.stdout.write(json.dumps(d) + "\n")
    sys.stdout.flush()


t0 = time.time()
dev = "mps" if torch.backends.mps.is_available() else "cpu"
model = AutoModel.from_pretrained(MODEL, dtype=torch.float16 if dev == "mps" else torch.float32).to(dev).eval()
proc = AutoProcessor.from_pretrained(MODEL)
say({"ready": True, "device": dev, "model": MODEL, "load_s": round(time.time() - t0, 1)})


def embed(files):
    todo, failed = [], []
    for key, path in files:
        if (EMB / f"{key}.npy").exists():
            continue
        try:
            todo.append((key, Image.open(path).convert("RGB")))
        except Exception:
            failed.append(key)
    for i in range(0, len(todo), BATCH):
        part = todo[i:i + BATCH]
        ii = proc(images=[im for _, im in part], return_tensors="pt").to(dev)
        with torch.no_grad():
            e = model.get_image_features(pixel_values=ii["pixel_values"].to(model.dtype))
            e = getattr(e, "pooler_output", e)
            e = e / e.norm(dim=-1, keepdim=True)
        for (key, _), v in zip(part, e.float().cpu().numpy()):
            np.save(EMB / f"{key}.npy", v.astype(np.float16))
    return {"ok": len(todo), "failed": failed}


def load(keys):
    got, miss = {}, []
    for k in keys:
        f = EMB / f"{k}.npy"
        if f.exists():
            got[k] = np.load(f).astype(np.float32)
        else:
            miss.append(k)
    return got, miss


TXT = {}


def text_vecs(texts):
    """SigLIP 2 text vectors (the model was trained on lower-case text, padded to 64 tokens)."""
    new = [t for t in texts if t not in TXT]
    if new:
        ti = proc(text=[t.lower() for t in new], padding="max_length", max_length=64, truncation=True, return_tensors="pt").to(dev)
        with torch.no_grad():
            e = model.get_text_features(input_ids=ti["input_ids"])
            e = getattr(e, "pooler_output", e)
            e = e / e.norm(dim=-1, keepdim=True)
        for t, v in zip(new, e.float().cpu().numpy()):
            TXT[t] = v
    return np.stack([TXT[t] for t in texts])


def rank(keeps, trash, cands, k_pos=6, k_neg=4, texts=(), tcands=()):
    """pos = the mean similarity to the 6 closest kept pictures; neg = the same to the 4 closest trashed ones.
    text = for each of tcands, its best similarity to one of the texts (the user's topic)."""
    out, outall = {}, {}
    if texts and tcands:
        C2, _ = load(tcands)
        if C2:
            k2 = list(C2)
            Sm = np.stack([C2[k] for k in k2]) @ text_vecs(list(texts)).T
            out = {k: round(float(v), 4) for k, v in zip(k2, Sm.max(axis=1))}
            outall = {k: [round(float(x), 4) for x in row] for k, row in zip(k2, Sm)}   # each text's score (the piece's own subject)
    K, m1 = load(keeps)
    T, m2 = load(trash)
    C, m3 = load(cands)
    if not K or not C:
        return {"scores": {}, "missing": m1 + m3, "text": out, "textall": outall}
    Km = np.stack(list(K.values()))
    Tm = np.stack(list(T.values())) if T else None
    keys = list(C)
    Cm = np.stack([C[k] for k in keys])
    sk = np.sort(Cm @ Km.T, axis=1)[:, ::-1][:, :k_pos].mean(axis=1)
    st = np.sort(Cm @ Tm.T, axis=1)[:, ::-1][:, :k_neg].mean(axis=1) if Tm is not None else np.zeros(len(keys))
    return {"scores": {k: [round(float(a), 4), round(float(b), 4)] for k, a, b in zip(keys, sk, st)}, "missing": m1 + m2 + m3, "text": out, "textall": outall}


for line in sys.stdin:
    try:
        q = json.loads(line)
        if q.get("op") == "embed":
            say(embed(q["files"]))
        elif q.get("op") == "rank":
            say(rank(q["keeps"], q.get("trash", []), q["cands"], texts=q.get("texts") or (), tcands=q.get("tcands") or ()))
        else:
            say({"error": "unknown op"})
    except Exception as e:  # one bad request must not stop the helper
        say({"error": str(e)})
