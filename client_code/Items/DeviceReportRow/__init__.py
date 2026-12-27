from anvil import *

from ._anvil_designer import DeviceReportRowTemplate
from ... import state, vt


class DeviceReportRow(DeviceReportRowTemplate):
    """A sent device check in Admin, Devices. Confirm puts it on the public list (#devices)."""

    def __init__(self, **properties):
        super().__init__(**properties)
        it = self.item
        names = {c["id"]: c["label"].lower() for c in vt.py(vt.VT.CHECKS)}
        self.title.text = "%s · %s" % (it.get("device"), it.get("browser") or "?")
        self.badge.text = {"new": "Waiting", "ok": "On the list", "no": "Kept off"}.get(it["status"], it["status"])
        self.badge.role = ["badge"] + {"new": ["badge-warn"], "ok": ["badge-good"]}.get(it["status"], [])
        t = it.get("tests") or {}
        self.meta.text = " · ".join(["%s: %s" % (names.get(k, k), v) for k, v in t.items()] + ["%s fps" % (it.get("fps") or 0), "from %s" % it.get("sender"), state.ago(it["created"])])
        self.note.text = it.get("notes") or ""
        self.note.visible = bool(it.get("notes"))
        self.ok_button.visible = it["status"] != "ok"
        self.no_button.visible = it["status"] != "no"

    def _do(self, status):
        r = state.call("admin_device_decide", self.item["id"], status)
        if r is not None:
            self.parent.raise_event("x-devices", data=r)

    @handle("ok_button", "click")
    def ok_button_click(self, **event_args):
        self._do("ok")

    @handle("no_button", "click")
    def no_button_click(self, **event_args):
        self._do("no")

    @handle("delete_button", "click")
    def delete_button_click(self, **event_args):
        if confirm("The result is deleted for good.", title="Delete this result?", buttons=[("Keep", False), ("Delete", True)], role="app-dialog"):
            self._do("delete")
