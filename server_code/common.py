"""Shared server helpers: time, permissions, input cleaning, rate limits, app settings.

Every other server module imports this as `from . import common as C`.
Rules every callable follows:
  - check who is calling (C.me() / C.require_user() / C.require_admin()) before touching data
  - return JSON-friendly values only (dicts, lists, str, numbers, bools, None); dates via C.iso()
  - expected problems return C.fail("Message the user can read"); the page shows it
"""
import datetime as dt
import typing
import re

import anvil.server
import anvil.users
import anvil.tables as tables
from anvil.tables import app_tables


def now():
    return dt.datetime.now(dt.timezone.utc)


def iso(v):
    """date/datetime -> ISO string (datetimes in UTC), anything else unchanged."""
    if isinstance(v, dt.datetime):
        if v.tzinfo is None:
            v = v.replace(tzinfo=dt.timezone.utc)
        return v.astimezone(dt.timezone.utc).isoformat()
    if isinstance(v, dt.date):
        return v.isoformat()
    return v


def fail(message):
    return {"ok": False, "error": message}


def ok(**data):
    data["ok"] = True
    return data


def text(value, limit=200, multiline=False):
    """Clean user text: str, trimmed, length-capped; single-line unless multiline."""
    s = "" if value is None else str(value)
    s = s.replace("\r\n", "\n").strip()
    if not multiline:
        s = re.sub(r"\s+", " ", s)
    else:
        s = re.sub(r"\n{3,}", "\n\n", s)
    return s[:limit]


def me():
    return anvil.users.get_user()


def require_user():
    u = anvil.users.get_user()
    if u is None:
        raise anvil.server.PermissionDenied("Please sign in first.")
    return u


def is_admin(user):
    return bool(user is not None and user["is_admin"])


def require_admin():
    u = require_user()
    if not is_admin(u):
        raise anvil.server.PermissionDenied("Only admins can do that.")
    return u


def name_of(user):
    if user is None:
        return "Someone"
    try:
        return user["display_name"] or (user["email"] or "Someone").split("@")[0].capitalize()
    except tables.RowDeleted:  # the account is gone but its picture is still here: the list must not break for everyone
        return "Someone"


def fresh(table, row_id) -> typing.Any:
    """Inside a transaction: the row as it is now. A row deleted meanwhile is an unexpected error, not a silent None."""
    r = row_by_id(table, row_id)
    if r is None:
        raise tables.RowDeleted("It was deleted a moment ago.")
    return r


NAMELESS = "A VRtoToon maker"


def public_name(user):
    """The name OTHER people see: only one the person typed. Never made from their email address."""
    if user is None:
        return NAMELESS
    try:
        return text(user["display_name"], 60) or NAMELESS
    except tables.RowDeleted:
        return NAMELESS


def num(v, lo, hi, digits=3):
    """A finite number from the browser inside lo..hi, or None (never a bool, a string, NaN or infinity)."""
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or v in (float("inf"), float("-inf")) or v < lo or v > hi:
        return None
    return round(float(v), digits)


def row_by_id(table, row_id):
    """get_by_id that returns None for a missing or malformed id (ids come from the browser)."""
    if not isinstance(row_id, str) or not row_id:
        return None
    try:
        return table.get_by_id(row_id)
    except tables.TransactionConflict:  # inside a transaction: Anvil runs it again, the row is not "missing"
        raise
    except Exception:
        return None


def rate_limited(key, limit, seconds):
    """True if this browser session already did `key` `limit` times in the last `seconds`."""
    stamp = now()
    store = "rate_" + key
    recent = [t for t in (anvil.server.session.get(store) or [])
              if (stamp - dt.datetime.fromisoformat(t)).total_seconds() < seconds]
    if len(recent) >= limit:
        return True
    typing.cast(dict, anvil.server.session)[store] = recent + [stamp.isoformat()]
    return False


def get_setting(key, default=None):
    row = app_tables.app_settings.get(key=key)
    return default if row is None else row["value"]


def set_setting(key, value):
    row = app_tables.app_settings.get(key=key)
    if row is None:
        app_tables.app_settings.add_row(key=key, value=value)
    else:
        row["value"] = value


def rand_key(n=20):
    """An unguessable key (share links, media keys, headset codes use their own alphabet)."""
    import secrets
    return secrets.token_urlsafe(n)[:n].replace("-", "x").replace("_", "y")


def parse_iso(s):
    """ISO string from the browser -> aware datetime, or None."""
    if not isinstance(s, str) or not s:
        return None
    try:
        v = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
        return v if v.tzinfo else v.replace(tzinfo=dt.timezone.utc)
    except ValueError:
        return None
