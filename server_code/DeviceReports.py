"""Which headsets and phones really work: results of the guided check (#check, vt-check.js), confirmed by an admin.

Nothing is claimed from a data sheet. device_list() (public, #devices) says "Not tested yet" for every device until an
admin has confirmed a result that ran on it. No name, account or note of the sender is ever public.
"""
import anvil.server
from anvil.tables import app_tables
import anvil.tables as tables

from . import common as C

TESTS = ("webxr", "head", "controllers", "hands", "rate", "sound", "mic", "record", "save", "motion")
KINDS = ("headset", "phone", "computer")
# what the public list always names, tested or not
KNOWN = [("Meta Quest 3", "headset"), ("Meta Quest 3S", "headset"), ("Meta Quest 2", "headset"), ("Meta Quest Pro", "headset"), ("Pico 4", "headset"),
         ("Apple Vision Pro", "headset"), ("iPhone", "phone"), ("Android phone", "phone")]


def clean_result(r):
    if not isinstance(r, dict) or not isinstance(r.get("tests"), dict):
        return None
    tests = {k: r["tests"][k] for k in TESTS if r["tests"].get(k) in ("ok", "no", "skip")}
    device = C.text(r.get("device"), 40)
    if not tests or not device or r.get("kind") not in KINDS:
        return None
    return {"device": device, "kind": r["kind"], "browser": C.text(r.get("browser"), 40), "fps": int(C.num(r.get("fps"), 0, 500) or 0), "tests": tests, "notes": C.text(r.get("notes"), 300)}


@anvil.server.callable
def device_report(result, pid=None):
    """Send a finished check. Signed in, or from a headset that opened a stage door (pid)."""
    who = C.me()
    if who is None:
        from . import StageLink
        p, who = StageLink.access(pid)
        if p is None:
            return C.fail("Sign in, or open a stage door on this headset, to send the result.")
    r = clean_result(result)
    if r is None:
        return C.fail("That result couldn't be read. Run the check again.")
    if C.rate_limited("device_report", 6, 3600):
        return C.fail("That's enough results for this hour, thank you.")
    app_tables.device_reports.add_row(user=who, device=r["device"], kind=r["kind"], data=r, status="new", created=C.now(), decided=None)
    return C.ok()


@anvil.server.callable
def device_list():
    """The public list. A device counts as tested only through a result an admin confirmed; the newest one speaks."""
    best = {}
    for r in app_tables.device_reports.search(tables.order_by("created", ascending=False), status="ok"):
        best.setdefault(r["device"], r)
    names = KNOWN + sorted((d, r["kind"]) for d, r in best.items() if d not in [k[0] for k in KNOWN])
    out = []
    for name, kind in names:
        r = best.get(name)
        d = r["data"] if r else {}
        out.append({"device": name, "kind": kind, "tested": bool(r), "tests": d.get("tests") or {}, "fps": d.get("fps") or 0, "browser": d.get("browser") or "",
                    "when": C.iso(r["created"].date()) if r and r["created"] else ""})
    return {"devices": out}


@anvil.server.callable(require_user=True)
def admin_devices():
    C.require_admin()
    rows = list(app_tables.device_reports.search(tables.order_by("created", ascending=False)))
    rows.sort(key=lambda r: r["status"] != "new")
    return {"reports": [dict(r["data"] or {}, id=r.get_id(), status=r["status"], created=C.iso(r["created"]), sender=C.name_of(r["user"])) for r in rows[:200]],
            "waiting": len([r for r in rows if r["status"] == "new"])}


@anvil.server.callable(require_user=True)
def admin_device_decide(rid, status):
    """'ok' puts the result on the public list, 'no' keeps it off, 'delete' removes it."""
    C.require_admin()
    r = C.row_by_id(app_tables.device_reports, rid)
    if r is None or status not in ("ok", "no", "delete"):
        return C.fail("That result no longer exists.")
    if status == "delete":
        r.delete()
    else:
        r.update(status=status, decided=C.now())
    return admin_devices()
