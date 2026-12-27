"""Poses you keep: your own strong poses, next to the ready-made ones in vt-pose.js.

A pose is a description in proportions of the body (head offset and turn, each hand from the shoulder, head or chest,
finger curls), so it fits every character. Only numbers and a short name are stored. `slot` 1-8 puts it on a stage key
(T Y U I G H J K) and on the controller's stick. A headset paired with the owner's picture uses the owner's poses.
"""
import re

import anvil.server
from anvil.tables import app_tables
import anvil.tables as tables

from . import common as C

UID = re.compile(r"^p_[a-z0-9]{4,16}$")
MAX = 60
ANCHORS = ("sh", "head", "chest")


def _nums(v, n, lim):
    if not isinstance(v, list) or len(v) != n:
        return None
    out = [C.num(x, -lim, lim) for x in v]
    return None if None in out else out


def _unit(q):
    return q is not None and abs(sum(x * x for x in q) - 1) < 0.05


def clean_pose(d):
    """The pose with only what the stage needs, or None."""
    if not isinstance(d, dict) or not UID.match(str(d.get("id") or "")):
        return None
    hp, hq = _nums(d.get("hp"), 3, 3), _nums(d.get("hq"), 4, 1.01)
    if hp is None or not _unit(hq):
        return None
    out = {"id": d["id"], "name": C.text(d.get("name"), 30) or "My pose", "emoji": C.text(d.get("emoji"), 4) or "\u2b50", "hp": hp, "hq": hq}
    for k in ("l", "r"):
        a = d.get(k)
        if a is None:
            out[k] = None
            continue
        if not isinstance(a, dict) or a.get("a") not in ANCHORS:
            return None
        p, q, c = _nums(a.get("p"), 3, 6), _nums(a.get("q"), 4, 1.01), _nums(a.get("c"), 4, 1.5)
        if c is None:
            c = _nums(a.get("c"), 5, 1.5)
        if p is None or not _unit(q) or c is None:
            return None
        out[k] = {"a": a["a"], "p": p, "q": q, "c": c}
    return out


def _mine(pid):
    """Whose poses: the signed-in person's, else (a paired headset) those of the picture's owner. None = refuse."""
    me = C.me()
    if me is not None:
        return me
    from . import StageLink
    p, owner = StageLink.access(pid)
    return owner if p is not None else None


def _out(r):
    return {"id": r["uid"], "name": r["name"], "slot": int(r["slot"] or 0), "def": dict(r["data"] or {}, name=r["name"])}


def rows_of(user):
    return app_tables.poses.search(tables.order_by("created", ascending=True), owner=user)


@anvil.server.callable
def pose_list(pid=None):
    who = _mine(pid)
    if who is None:
        return C.fail("Sign in to keep poses.")
    return C.ok(poses=[_out(r) for r in rows_of(who)])


@tables.in_transaction
def _save(who_id, d, slot):
    who = app_tables.users.get_by_id(who_id)
    r = app_tables.poses.get(owner=who, uid=d["id"])
    if r is None and len(rows_of(who)) >= MAX:
        return "full"
    if slot:
        for o in app_tables.poses.search(owner=who, slot=slot):
            if o["uid"] != d["id"]:
                o["slot"] = 0
    if r is None:
        app_tables.poses.add_row(owner=who, uid=d["id"], name=d["name"], data=d, slot=slot or 0, created=C.now())
    else:
        r.update(name=d["name"], data=d, slot=r["slot"] if slot is None else slot)
    return ""


@anvil.server.callable
def pose_save(d, slot=None, pid=None):
    """Keep (or change) a pose. slot: 1-8 = a stage key, 0 = none, None = leave it as it is."""
    who = _mine(pid)
    if who is None:
        return C.fail("Sign in to keep poses.")
    d = clean_pose(d)
    if d is None:
        return C.fail("That pose couldn't be read. Strike it again, then save it.")
    if slot is not None and (isinstance(slot, bool) or not isinstance(slot, (int, float)) or int(slot) not in range(0, 9)):
        return C.fail("Keys go from 1 to 8.")
    if C.rate_limited("pose_save", 120, 3600):
        return C.fail("That's a lot of poses in one hour. Try again a little later.")
    if _save(who.get_id(), d, None if slot is None else int(slot)) == "full":
        return C.fail("You have %d poses. Delete one to keep another." % MAX)
    return C.ok(poses=[_out(r) for r in rows_of(who)])


@anvil.server.callable(require_user=True)
def pose_delete(uid):
    me = C.require_user()
    r = app_tables.poses.get(owner=me, uid=C.text(uid, 30))
    if r is not None:
        r.delete()
    return C.ok(poses=[_out(x) for x in rows_of(me)])
