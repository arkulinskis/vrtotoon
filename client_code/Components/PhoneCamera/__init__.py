import json

import anvil.js
import anvil.server
from anvil import *
from anvil.js import window

from ._anvil_designer import PhoneCameraTemplate
from ... import state, vt


class PhoneCamera(PhoneCameraTemplate):
    """The computer's side of "film it with my phone" (engine: vt-phone.js, VT.PhoneCam), inside the editor's Camera tab.
    open(page) pairs with the stage door code and offers the connection; a kept move is uploaded as a take of the actor
    "cam" and plays instead of the cut shots. page = the Edit form (pid, doc, takes, stage, can_edit)."""

    def __init__(self, **properties):
        self.cam = vt.NULL
        self.page = vt.NULL
        self.rid = ""
        self.waited = 0
        self.pending = vt.NULL
        super().__init__(**properties)
        self.visible = False

    def open(self, page):
        self.page = page
        r = state.call("stage_link", page.pid)
        if r is None:
            return
        self.visible = True
        self.code_label.text = " ".join(r["code"])
        self.url_label.text = window.location.href.split("#")[0].split("//")[-1] + "#door/cam"
        items = [("%d. %s: %s" % (b["n"], b["name"].title(), (b["text"] or "")[:26]), b["id"]) for b in vt.beats(page.doc, page.takes)]
        self.from_dd.items = [("From the start", "")] + items
        self.to_dd.items = [("To the end", "")] + items
        self.cam = anvil.js.new(vt.VT.PhoneCam, page.stage, {"onState": anvil.js.report_exceptions(self._state), "onPass": anvil.js.report_exceptions(self._kept)})
        window.VT_PHONECAM = self.cam  # for the UI tests
        self._ring()

    def _ring(self):
        try:
            sdp = self.cam.offer()  # a JS promise: Anvil waits for it
        except Exception as e:
            self.say.text = "%s" % e
            return
        r = state.call("stage_rtc_offer", self.page.pid, sdp, "cam")
        if r is not None:
            self.rid = r["id"]
            self.waited = 0
            self.timer.interval = 1.5

    @handle("timer", "tick")
    def timer_tick(self, **event_args):
        if not self.rid or self.cam is None:
            self.timer.interval = 0
            return
        self.waited += 1.5
        try:
            r = anvil.server.call_s("stage_rtc_answer", self.page.pid, self.rid, "cam")
        except anvil.server.AppOfflineError:
            return
        if r.get("answer"):
            self.timer.interval = 0
            self.cam.accept(r["answer"])
        elif self.waited > 50:  # an offer lives a minute: ring again while somebody finds their phone
            self._ring()

    def _state(self, s=None, *args):
        if s is None:
            return
        live, ph = s.state == "live", s.phase
        self.pair_box.visible = not live
        self.run_box.visible = live
        words = {"calling": "Waiting for the phone...", "connecting": "Connecting...", "failed": "The phone couldn't be reached. Both devices need the same Wi-Fi, or a network that lets them talk directly.",
                 "ended": "The phone left.", "idle": ""}
        self.say.text = words.get(s.state, "") if not live else {
            "ready": "Too short to keep: film a line to its end, or pick another start." if s.short else "The phone is the camera. Press Action here or on the phone.", "countdown": "Rolling in %s" % s.count, "rec": "Rolling", "review": "That was the move. Keep it?"}.get(ph, "")
        self.again_button.visible = s.state in ("failed", "ended")
        self.action_button.visible = live and ph == "ready"
        self.cut_button.visible = live and ph in ("countdown", "rec")
        self.keep_button.visible = self.redo_button.visible = live and ph == "review"
        self.from_dd.enabled = self.to_dd.enabled = ph == "ready"

    def _kept(self, p=None, *args):
        if p is not None:
            self.pending = p
            self._upload()

    def _upload(self):
        p = self.pending
        r = None
        if self.page.can_edit:
            try:
                r = state.call("stage_save_pass", self.page.pid, json.loads(vt.VT.ed.passMeta(p)), vt.VT.ed.passMotion(p))
            except anvil.server.AppOfflineError:
                state.toast("The connection dropped: the move isn't saved yet.", "error")
        else:
            state.toast("Make your own copy first: moves are saved to your pictures.", "error")
        self.save_button.visible = r is None and self.page.can_edit
        if r is not None:
            vt.VT.ed.addPass(self.page.takes, p, json.dumps(r["take"]))
            self.pending = vt.NULL
            state.toast("Printed! The film follows your camera there.", "ok")
            self.raise_event("kept")

    @handle("save_button", "click")
    def save_button_click(self, **event_args):
        self._upload()

    @handle("again_button", "click")
    def again_button_click(self, **event_args):
        self._ring()

    @handle("action_button", "click")
    def action_button_click(self, **event_args):
        self.cam.action()

    @handle("cut_button", "click")
    def cut_button_click(self, **event_args):
        self.cam.cut()

    @handle("keep_button", "click")
    def keep_button_click(self, **event_args):
        self.cam.keep()

    @handle("redo_button", "click")
    def redo_button_click(self, **event_args):
        self.cam.again()

    @handle("from_dd", "change")
    def from_dd_change(self, **event_args):
        self.cam.setRange(self.from_dd.selected_value or None, self.to_dd.selected_value or None)

    @handle("to_dd", "change")
    def to_dd_change(self, **event_args):
        self.from_dd_change()

    def stop(self):
        self.timer.interval = 0
        if self.cam is not None:
            self.cam.close()
            self.cam = vt.NULL
            if self.rid:
                anvil.server.call_s("stage_rtc_offer", self.page.pid, None, "cam")
        self.rid = ""
        self.visible = False

    @handle("close_button", "click")
    def close_button_click(self, **event_args):
        self.stop()
        self.raise_event("closed")
