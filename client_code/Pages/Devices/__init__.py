import json

import anvil.js
import anvil.server
from anvil import *
from anvil.js import window

from ._anvil_designer import DevicesTemplate
from ... import state, vt

NAMES = {"headset": "Headsets", "phone": "Phones", "computer": "Computers"}


class Devices(DevicesTemplate):
    """#devices (what has been tested, and by a real device only) and #check[/<production id>] (test this device).

    The check runs on the device itself (vt-check.js, VT.DeviceCheck). Sending a result needs an account, or a headset that
    opened a stage door; it joins the public list only after an admin has confirmed it (Admin, Devices)."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.pid = args[0] if args else None
        self.check = vt.NULL
        self.result = None
        self.sent = False
        rows = anvil.server.call("device_list")["devices"]
        self.device_panel.items = rows
        n = len([r for r in rows if r["tested"]])
        self.sum_label.text = ("%d of %d have a confirmed result." % (n, len(rows))) if n else "No device has a confirmed result yet. The app is built on the open WebXR standard, and that is a plan, not a test. Yours could be the first."
        self.send_button.visible = self.vr_button.visible = self.note_box.visible = False

    @handle("", "show")
    def form_show(self, **event_args):
        if self.check is None:
            self.check = anvil.js.new(vt.VT.DeviceCheck, self.dom_nodes["mount"], {"onState": anvil.js.report_exceptions(self._state), "onDone": anvil.js.report_exceptions(self._done)})
            window.VT_CHECK = self.check  # for the UI tests
            self._state(window.JSON.stringify(self.check.info()))

    def leave(self):
        if self.check is not None:
            self.check.close()
            self.check = vt.NULL

    def _state(self, text=None, *args):
        if not text:
            return
        i = json.loads(text)
        r = i["result"]
        self.this_label.text = "%s, %s" % (r["device"], r["browser"])
        self.vr_button.visible = bool(i["vr"])
        self.vr_button.enabled = self.quick_button.enabled = not i["busy"]
        self.quick_button.role = ["btn"] if i["vr"] else ["btn", "btn-primary"]
        self.say_label.text = i.get("say") or ""
        self.test_panel.items = [x for x in i["rows"] if x["state"]] if len(r["tests"]) > 1 else []

    def _done(self, text=None, *args):
        self.result = json.loads(text or "{}")
        self.sent = False
        self.send_button.visible = self.note_box.visible = True
        self.send_button.enabled = True
        self.send_button.text = "Send this result"

    @handle("quick_button", "click")
    def quick_button_click(self, **event_args):
        self.check.quick()

    @handle("vr_button", "click")
    def vr_button_click(self, **event_args):
        self.check.enter()

    @handle("send_button", "click")
    def send_button_click(self, **event_args):
        if not self.result or self.sent:
            return
        r = dict(self.result, notes=self.note_box.text or "")
        if state.call("device_report", r, self.pid) is not None:
            self.sent = True
            self.send_button.enabled = False
            self.send_button.text = "Sent, thank you"
            state.toast("Sent. It joins the list after a person has looked at it.", "ok")
