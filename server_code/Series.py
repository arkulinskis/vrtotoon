"""A series: episode two with the same set, cast, look, music and own poses.

`series.kit` is what the next episode starts from (taken from the picture you press the button in), `series.members` the
episodes in order: [{"pid", "ep"}]. Episode one is never written to: its number lives here. A later episode also carries
doc["series"] = {id, name, ep}, which the opening title prints.
Free: one series with three episodes. Lifetime access: as many as you like. Checked here, on the server.
"""
import copy

import anvil.server
from anvil.tables import app_tables
import anvil.tables as tables

from . import common as C
from . import Lifetime, Productions

FREE_SERIES, FREE_EPISODES = 1, 3
KIT = ("set", "look", "music", "cast", "custom", "poses", "lead", "lang")


def kit_of(doc):
    kit = {k: copy.deepcopy(doc[k]) for k in KIT if k in doc}
    return kit


def _members(s):
    return [m for m in (s["members"] or []) if isinstance(m, dict) and m.get("pid")]


def find(owner, pid):
    for s in app_tables.series.search(owner=owner):
        if any(m["pid"] == pid for m in _members(s)):
            return s
    return None


def lookup(owner):
    """{production id: {id, name, ep}} for all of someone's series (one read for a whole list)."""
    return {m["pid"]: {"id": s.get_id(), "name": s["name"], "ep": m["ep"]} for s in app_tables.series.search(owner=owner) for m in _members(s)}


def forget(owner, pid):
    """A deleted picture leaves its series; the numbers of the others stay."""
    s = find(owner, pid)
    if s is not None:
        left = [m for m in _members(s) if m["pid"] != pid]
        if left:
            s["members"] = left
        else:
            s.delete()


def info(p):
    s = find(p["owner"], p.get_id())
    if s is None:
        return None
    rows = []
    for m in _members(s):
        q = C.row_by_id(app_tables.productions, m["pid"])
        if q is not None:
            rows.append({"id": m["pid"], "ep": m["ep"], "title": q["title"] or "Untitled picture"})
    return {"id": s.get_id(), "name": s["name"], "episodes": rows}


def _room(user, s):
    """'' when another episode fits, else why not (free accounts: one series, three episodes)."""
    if Lifetime.unlocked(user):
        return ""
    if s is None and len(app_tables.series.search(owner=user)) >= FREE_SERIES:
        return "A free account has one series. Lifetime access has as many as you like."
    if s is not None and len(_members(s)) >= FREE_EPISODES:
        return "A free account has three episodes in a series. Lifetime access has as many as you like."
    return ""


@anvil.server.callable(require_user=True)
def series_info(pid):
    p = Productions.owned(pid)
    if p is None:
        return C.fail("Only the owner can make episodes of this picture.")
    s = find(p["owner"], pid)
    return C.ok(series=info(p), blocked=_room(p["owner"], s))


@tables.in_transaction
def _episode(pid, name, title):
    p = app_tables.productions.get_by_id(pid)
    me = p["owner"]
    s = find(me, pid)
    why = _room(me, s)
    if why:
        return {"error": why, "locked": True}
    if len(app_tables.productions.search(owner=me)) >= 200:
        return {"error": "You have 200 productions. Delete an old one to start another."}
    doc = p["data"] or {}
    kit = kit_of(doc)
    if s is None:
        s = app_tables.series.add_row(owner=me, name=name or C.text(p["title"], 60) or "My series", kit=kit, members=[{"pid": pid, "ep": 1}], created=C.now(), updated=C.now())
    ep = max(m["ep"] for m in _members(s)) + 1
    cast = kit.get("cast") or []
    first = cast[0]["id"] if cast else None
    new = Productions.clean_doc(dict(copy.deepcopy(kit), title=title or "%s %d" % (s["name"], ep), beats=[
        {"id": "b_open", "kind": "line", "who": first, "text": "", "emo": "", "gap": 0.35}] if first else []))
    if new is None:
        return {"error": "That picture couldn't be read."}
    new["series"] = {"id": s.get_id(), "name": s["name"], "ep": ep}
    q = app_tables.productions.add_row(owner=me, title=new["title"], logline="", data=new, poster="", rev=1, share_key="", shared=False, featured=False,
                                       views=0, reports=0, created=C.now(), updated=C.now(), is_demo=False)
    s.update(kit=kit, members=_members(s) + [{"pid": q.get_id(), "ep": ep}], updated=C.now())
    return {"id": q.get_id(), "ep": ep, "name": s["name"]}


@anvil.server.callable(require_user=True)
def series_episode(pid, name=None, title=None):
    """The next episode of this picture's series (the first press makes the series, with this picture as episode one)."""
    me = C.require_user()
    p = C.row_by_id(app_tables.productions, pid)
    if p is None or p["owner"] != me:
        return C.fail("Only the owner can make episodes of this picture.")
    if C.rate_limited("production_new", 20, 3600):
        return C.fail("That's a lot of new pictures in one hour. Take a break and try again soon.")
    r = _episode(pid, C.text(name, 60), C.text(title, 80))
    if r.get("error"):
        return dict(C.fail(r["error"]), locked=bool(r.get("locked")))
    return C.ok(**r)


@anvil.server.callable(require_user=True)
def series_rename(pid, name):
    """The new name shows in the opening title of episodes two and up; episode one's document is left alone."""
    me = C.require_user()
    name = C.text(name, 60)
    if not name:
        return C.fail("Give the series a name.")
    p = C.row_by_id(app_tables.productions, pid)
    s = find(me, pid) if p is not None and p["owner"] == me else None
    if s is None:
        return C.fail("This picture isn't part of one of your series.")
    s.update(name=name, updated=C.now())
    for m in _members(s):
        _retitle(m["pid"], s.get_id(), name)
    return C.ok(series=info(p))


@tables.in_transaction
def _retitle(pid, sid, name):
    q = C.row_by_id(app_tables.productions, pid)
    if q is not None and isinstance((q["data"] or {}).get("series"), dict):
        q.update(data=dict(q["data"], series=dict(q["data"]["series"], id=sid, name=name)), rev=(q["rev"] or 0) + 1)
