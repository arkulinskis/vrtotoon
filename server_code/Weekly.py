"""The weekly scene: one 20-second line for everybody, chosen by the date (weekly_lines.py). No job runs in the background.

A picture becomes part of a week only when it was started from the weekly line (productions.week) AND its maker shares it;
sharing, reports and the three-report rule are the same as for every other film. Nothing is filled in: an empty week says so.
"""
import datetime as dt

import anvil.server
from anvil.tables import app_tables
import anvil.tables as tables

from . import common as C
from . import Productions
from .weekly_lines import LINES

START = dt.date(2026, 12, 28)  # a Monday: LINES[0] belongs to this week


def monday(day=None):
    day = day or C.now().date()
    return day - dt.timedelta(days=day.weekday())


def key_of(day):
    y, w, _ = day.isocalendar()
    return "%d-W%02d" % (y, w)


def scene(day=None):
    m = monday(day)
    title, set_, music, char, lines = LINES[((m - START).days // 7) % len(LINES)]
    return {"week": key_of(m), "title": title, "set": set_, "music": music, "char": char, "lines": [{"emo": e, "text": t} for e, t in lines],
            "until": C.iso(m + dt.timedelta(days=6))}


def valid(week):
    """This week's key, or last week's (somebody who started on Sunday night); else ''."""
    now = monday()
    return week if week in (key_of(now), key_of(now - dt.timedelta(days=7))) else ""


def films(week, me):
    rows = [p for p in app_tables.productions.search(tables.order_by("updated", ascending=False), week=week, shared=True) if (p["reports"] or 0) < 3]
    return [Productions.card(p, me) for p in rows[:60]]


@anvil.server.callable
def weekly_get():
    """This week's line, the shared films made from it, last week's, and the caller's own picture of this week."""
    me = C.me()
    now, before = scene(), scene(monday() - dt.timedelta(days=7))
    mine = None
    if me is not None:
        rows = list(app_tables.productions.search(tables.order_by("updated", ascending=False), owner=me, week=now["week"]))
        if rows:
            mine = {"id": rows[0].get_id(), "title": rows[0]["title"], "shared": bool(rows[0]["shared"])}
    return {"scene": now, "films": films(now["week"], me), "last": {"title": before["title"], "films": films(before["week"], me)}, "mine": mine}
