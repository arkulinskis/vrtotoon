"""Premieres: shared films anyone can watch (#premieres, #screen/<key>), reports, and the media endpoint.

/_/api/embed/<share key> is the small player for other websites: the same films, the same rules (shared, fewer than 3 reports).
/_/api/m/<take key>-m (motion JSON), -a (voice) and -f (the webcam face track) serve a take's recordings. The key is random per take and only ever
sent to people allowed to see that production (the owner, a paired headset, viewers of a shared or demo film).
"""
import html
import json
import time

import anvil
import anvil.server
from anvil.tables import app_tables
import anvil.tables as tables

from . import common as C
from . import DemoData, Lifetime, Productions


@anvil.server.callable
def premieres_list():
    DemoData.ensure_loaded()
    me = C.me()
    rows = [p for p in app_tables.productions.search(tables.order_by("updated", ascending=False), shared=True) if (p["reports"] or 0) < 3]
    rows.sort(key=lambda p: (not p["featured"], -(p["views"] or 0)))
    return {"films": [Productions.card(p, me) for p in rows[:60]], "total": len(rows)}


def showing(key):
    """The shared film with this key (counts a view), or None when it is unshared or was reported three times."""
    key = C.text(key, 40)
    p = app_tables.productions.get(share_key=key) if key else None
    if p is None or not p["shared"] or (p["reports"] or 0) >= 3:
        return None
    if not C.rate_limited("view_" + key, 1, 1800):
        p["views"] = (p["views"] or 0) + 1
    return p


@anvil.server.callable
def screen_get(key):
    """A shared film for the screening room (counts a view)."""
    p = showing(key)
    if p is None:
        return C.fail("This film isn't showing any more. It may have been unshared by its maker.")
    me = C.me()
    return C.ok(production=Productions.full(p, me is not None and p["owner"] == me, me))


@anvil.server.callable
def screen_report(key, reason):
    key = C.text(key, 40)
    p = app_tables.productions.get(share_key=key) if key else None
    if p is None:
        return C.ok()
    if C.rate_limited("report", 3, 3600) or C.rate_limited("report_" + key, 1, 86400):
        return C.ok()
    p["reports"] = (p["reports"] or 0) + 1
    from . import Feedback
    Feedback.record("report", "Film reported: %s (%s)" % (p["title"], C.text(reason, 300)), {"film": p.get_id(), "key": key})
    return C.ok()


EMBED = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<base href="%(origin)s/"><title>%(title)s</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700;1,9..40,400&family=Playfair+Display:ital,wght@0,600;1,500;1,600&display=swap">
<link rel="stylesheet" href="_/theme/app.css?v=%(v)s"><link rel="stylesheet" href="_/theme/vt.css?v=%(v)s">
<style>html, body { margin: 0; height: 100%%; background: #120a0c; overflow: hidden; }
body { display: flex; flex-direction: column; font: 500 14px/1.3 "DM Sans", system-ui, sans-serif; color: #fff8ec; }
#film { position: relative; flex: 1; min-height: 0; } #film .vt-player-mount { position: absolute; inset: 0; }
#foot { display: flex; gap: 14px; padding: 7px 12px; align-items: center; } #foot span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#foot a { color: #f0c060; white-space: nowrap; } #gone { margin: auto; padding: 20px; text-align: center; }</style></head>
<body>%(body)s</body></html>"""
PLAYER = """<div id="film" class="vt-player"><div class="vt-player-mount" id="mount"></div></div>
<div id="foot"><span>%(line)s</span>%(credit)s<a href="#" data-to="%(watch)s">Report</a></div>
<script type="application/json" id="data">%(json)s</script>
%(scripts)s
<script>(function () {
  var p = JSON.parse(document.getElementById('data').textContent), VT = window.VT, m = document.getElementById('mount');
  document.querySelectorAll('[data-to]').forEach(function (a) { a.href = a.getAttribute('data-to'); a.target = '_blank'; a.rel = 'noopener'; });
  VT.API = p.api;
  var st = new VT.Stage(m, { mode: 'film', doc: VT.docFrom(p.data), takes: VT.takesFrom(p.takes), autoplay: false, subs: true, interactive: false, titles: null });
  if (!st.dead) VT.controls(st, m, { unmuteOnPlay: true });
})();</script>"""


def embed_html(p, origin):
    """The embed page. Without a film (unshared, reported): a plain sentence. Everything from users is escaped."""
    v = "e%d" % int(time.time() // 3600)
    if p is None:
        return EMBED % {"origin": html.escape(origin), "title": "Not showing", "v": v, "body": '<p id="gone">This film is not showing any more.</p>'}
    watch = html.escape("%s/#screen/%s" % (origin, p["share_key"]))
    full = Productions.full(p, False, None)
    # JSON inside a script tag: "<" is the only character that could end it
    data = json.dumps({"data": full["data"], "takes": full["takes"], "api": origin + "/_/api"}).replace("<", "\\u003c")
    credit = "" if Lifetime.unlocked(p["owner"]) and Lifetime.gate_on() else '<a href="#" data-to="%s">Made with VRtoToon</a>' % html.escape(origin + "/")
    body = PLAYER % {"line": html.escape("%s, by %s" % (p["title"], C.public_name(p["owner"]) if p["owner"] else "VRtoToon")), "credit": credit, "watch": watch,
                     "json": data, "scripts": "".join('<script src="_/theme/%s.js?v=%s"></script>' % (n, v) for n in ("three.min", "vt-cast", "vt-sets", "vt-fix", "vt-film", "vt-pose", "vt-mouth", "vt-stage", "vt-xr", "vt-face", "vt-export", "vt-ui"))}
    return EMBED % {"origin": html.escape(origin), "title": html.escape(p["title"]), "v": v, "body": body}


@anvil.server.http_endpoint("/embed/:key")
def embed(key, **kw):
    origin = anvil.server.get_app_origin().rstrip("/")
    p = showing(str(key or ""))
    return anvil.server.HttpResponse(200 if p is not None else 404, embed_html(p, origin), headers={"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache"})


@anvil.server.http_endpoint("/m/:key")
def media(key, **kw):
    key = str(key or "")
    base, _, kind = key.rpartition("-")
    t = app_tables.takes.get(key=base) if base and kind in ("m", "a", "f") else None
    if t is None:
        return anvil.server.HttpResponse(404, "Not found")
    m = {"m": t["motion"], "a": t["audio"], "f": t["face"]}[kind]
    if m is None:
        return anvil.server.HttpResponse(404, "Not found")
    return anvil.server.HttpResponse(200, m, headers={"Cache-Control": "private, max-age=604800, immutable",
                                                      "Content-Type": m.content_type or "application/octet-stream"})
