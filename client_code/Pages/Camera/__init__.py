import anvil.js
import anvil.server
from anvil import *
from anvil.js import window

from ._anvil_designer import CameraTemplate
from ... import router, state, vt


class Camera(CameraTemplate):
    """#camera/<production id>: this phone is the film camera (engine: vt-phone.js, VT.PhoneShooter).

    Opened with the stage door code (#door/cam) or by the signed-in owner. It asks the server every 2 s for the computer's
    offer (stage_poll, kind "cam") and answers it; the picture and the movement then go straight between the two devices."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.pid = args[0] if args else ""
        self.shooter = vt.NULL
        self.rid = None
        self.live = False
        r = anvil.server.call("stage_poll", self.pid, "phone", "cam") if self.pid else {"error": "Type the code from your computer first."}
        self.closed.visible = not r.get("ok")
        self.shoot_box.visible = bool(r.get("ok"))
        self.closed_label.text = r.get("error") or ""

    @handle("", "show")
    def form_show(self, **event_args):
        if self.closed.visible or self.shooter is not None:
            return
        self.shooter = anvil.js.new(vt.VT.PhoneShooter, self.dom_nodes["mount"], {"onState": anvil.js.report_exceptions(self._state)})
        window.VT_SHOOTER = self.shooter  # for the UI tests
        self.poll_timer.interval = 2
        self.poll_timer_tick()

    def leave(self):
        self.poll_timer.interval = 0
        if self.shooter is not None:
            self.shooter.close()
            self.shooter = vt.NULL

    def _state(self, s=None, *args):
        if s is None:
            return
        self.live = s.state == "live"
        self.tip.visible = not self.live

    @handle("poll_timer", "tick")
    def poll_timer_tick(self, **event_args):
        if self.live or self.shooter is None:
            return
        try:
            r = anvil.server.call_s("stage_poll", self.pid, "phone", "cam")
            rtc = r.get("rtc") if r.get("ok") else None
            if not rtc or rtc["id"] == self.rid:
                return
            self.rid = rtc["id"]
            sdp = self.shooter.answer(rtc["offer"])  # a JS promise: Anvil waits for it
            anvil.server.call_s("stage_rtc_reply", self.pid, rtc["id"], sdp, "cam")
        except anvil.server.AppOfflineError:
            pass  # the phone's connection blinked: the next tick tries again
        except Exception as e:
            print("phone camera: %s" % e)
            state.toast("The phone couldn't answer the computer. Press Film it with my phone again there.", "error")
