import anvil.js
from anvil import *
from anvil.js import window

from ._anvil_designer import SideBySideTemplate
from ... import lifetime, vt

FREE_SECS = 15
SHAPES = [("Tall, for Reels and Shorts (you above, toon below)", "720x1280"), ("Wide (you left, toon right)", "1280x720")]


class SideBySide(SideBySideTemplate):
    """You beside your toon, as a video (engine: vt-bts.js). The film of you exists only in this browser; the video is
    made here and saved to the downloads. Free: up to 15 seconds with the VRtoToon name; lifetime: full length, no name."""

    def __init__(self, stage, uid, name, **properties):
        super().__init__(**properties)
        self.stage, self.uid, self.name = stage, uid, name
        self.job = vt.NULL
        self.result = vt.NULL
        self.shape_dd.items = SHAPES
        self.shape_dd.selected_value = SHAPES[0][1]
        self.full = lifetime.unlocked()
        self.limit_label.visible = not self.full
        self.limit_label.text = "Free clips run up to %d seconds and carry the VRtoToon name. Lifetime access: full length, no name." % FREE_SECS
        self.offer_button.visible = not self.full
        self.progress.visible = self.save_button.visible = False
        self.dom_nodes["preview"].style.display = "none"
        self.nudge_slider.visible = False
        self.nudge = 0

    def _progress(self, p=0, *args):
        self.dom_nodes["bar"].style.width = "%d%%" % int((p or 0) * 100)

    @handle("make_button", "click")
    def make_button_click(self, **event_args):
        w, h = [int(x) for x in self.shape_dd.selected_value.split("x")]
        opts = {"w": w, "h": h, "nudge": self.nudge, "credit": not self.full, "onProgress": anvil.js.report_exceptions(self._progress)}
        if not self.full:
            opts["max"] = FREE_SECS
        self.make_button.enabled = self.delete_button.enabled = False
        self.progress.visible = True
        self.say.text = "Making it: the clip plays through once. Keep this tab open."
        self.job = vt.VT.btsExport(self.stage, self.uid, opts)
        try:
            r = self.result = self.job.wait()  # a JS promise: Anvil waits for the video
            v = self.dom_nodes["preview"]
            v.setAttribute("src", vt.VT.blobUrl(r.blob))
            v.style.display = ""
            self.save_button.visible = self.nudge_slider.visible = True
            self.make_button.text = "Make it again"
            self.say.text = "Lips and voice not together? Move the slider, then make it again."
        except Exception as e:
            self.say.text = "It stopped: %s" % e
        finally:
            self.job = vt.NULL
            self.progress.visible = False
            self.make_button.enabled = self.delete_button.enabled = True

    @handle("nudge_slider", "change")
    def nudge_slider_change(self, value=None, final=True, **event_args):
        self.nudge = int(round((value or 0) * 1000))

    @handle("save_button", "click")
    def save_button_click(self, **event_args):
        vt.download(self.result.blob, "%s-side-by-side.%s" % (vt.slug(self.name), self.result.ext))

    @handle("offer_button", "click")
    def offer_button_click(self, **event_args):
        lifetime.offer("Full side by side clips")

    @handle("delete_button", "click")
    def delete_button_click(self, **event_args):
        if confirm("The film of you leaves this browser. The take and your toon stay.", title="Delete the film of you?", buttons=[("Keep", False), ("Delete", True)], role="app-dialog"):
            vt.VT.bts.remove(self.uid)
            self.raise_event("x-close-alert", value="deleted")

    @handle("close_button", "click")
    def close_button_click(self, **event_args):
        if self.job is not None:
            self.job.cancel()
        self.raise_event("x-close-alert", value=None)
