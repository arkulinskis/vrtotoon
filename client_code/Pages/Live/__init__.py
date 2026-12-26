import anvil.js
from anvil import *
from anvil.js import window

from ._anvil_designer import LiveTemplate
from ... import router, state, vt

FEELS = {"happy": "Happy", "laugh": "Laugh", "angry": "Angry", "surprised": "Surprised", "sad": "Sad", "smug": "Smug"}
KEYS = "ZXCVBN"
GREEN = "#00b140"
BACKS = [("Green screen", GREEN), ("Blue screen", "#0047bb"), ("Magenta (for green toons)", "#ff00ff")]
FRAMES = [("Whole body", "full"), ("Waist up", "half"), ("Face", "head")]
STORE = "vrtotoon.live"


class Live(LiveTemplate):
    """#live: a toon that copies you, for OBS, streams and calls: the webcam (head, hands, face), the microphone (mouth)
    or the mouse, on a flat colour or a set. Free, no account. Nothing is recorded or sent."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.info = {}
        self.clean = False
        self.chars = {c["id"]: c["id"] for c in vt.cast_catalog()}
        items = [(c["name"], c["id"]) for c in vt.cast_catalog()]
        if state.me():
            r = state.call_quiet("wardrobe_list")
            for w in (r or {}).get("items", []):
                self.chars[w["uid"]] = vt.make_def(w["def"].get("base") or "max", w["def"])
                items.append(("%s (wardrobe)" % w["name"], w["uid"]))
        self.char_dd.items = items
        self.bg_dd.items = BACKS + [(s["name"], s["id"]) for s in vt.set_list()]
        self.frame_dd.items = FRAMES
        saved = state.store_get(STORE) or {}
        saved = vt.py(saved) if not isinstance(saved, dict) else saved
        self.char_dd.selected_value = saved.get("char") if saved.get("char") in self.chars else "max"
        self.bg_dd.selected_value = saved.get("bg") if saved.get("bg") in [b for _, b in self.bg_dd.items] else GREEN
        self.frame_dd.selected_value = saved.get("frame") if saved.get("frame") in [f for _, f in FRAMES] else "half"
        self.toon.char = self.chars[self.char_dd.selected_value]
        bg = self.bg_dd.selected_value
        self.toon.set_id = "soundstage" if bg.startswith("#") else bg
        self.toon.options(frame=self.frame_dd.selected_value, key=bg if bg.startswith("#") else None)
        self.toon.add_event_handler("state", self._state)
        self.feel_panel.add_event_handler("x-chip", self._feel)
        self.gest_panel.add_event_handler("x-chip", self._gesture)
        self.gest_panel.items = [{"id": g["id"], "label": g["label"], "emoji": g["emoji"], "kind": "gest"} for g in vt.gestures()]
        self._feels("")
        self._say()
        self._esc = anvil.js.report_exceptions(self._key)

    @handle("", "show")
    def form_show(self, **event_args):
        window.addEventListener("keydown", self._esc)

    def leave(self):
        window.removeEventListener("keydown", self._esc)

    def _key(self, event):
        if event.key == "Escape" and self.clean:
            self._clean(False)

    def _feels(self, on):
        self.feel_panel.items = [{"id": f, "label": "%s  %s" % (FEELS.get(f, f), KEYS[i]), "emoji": vt.emoji(f), "kind": "feel", "on": f == on}
                                 for i, f in enumerate(vt.py(vt.VT.FEELS))]

    def _say(self):
        cam = self.info.get("cam") or "off"
        self.cam_button.text = "Webcam off" if cam not in ("off", "nocam") else "Webcam on"
        self.recenter_button.visible = cam == "live"
        self.mic_button.text = "Microphone off" if self.info.get("mic") else "Microphone on"
        if cam not in ("off", "live"):
            self.note.text = self.info.get("camMsg") or "Starting the webcam..."
        elif self.info.get("micMsg"):
            self.note.text = self.info["micMsg"]
        elif cam == "live":
            self.note.text = "Your toon copies your head, face and hands. The picture stays on this device."
        else:
            self.note.text = "No webcam? The mouse moves a hand: hold for a fist, 1 to 8 for hand shapes, A D W S for the head."

    def _state(self, **event_args):
        info = event_args["info"]
        if (info.get("feel") or "") != (self.info.get("feel") or ""):
            self._feels(info.get("feel") or "")
        self.info = info
        self.both_check.checked = bool(info.get("both"))
        self._say()

    def _remember(self):
        state.store_set(STORE, {"char": self.char_dd.selected_value, "bg": self.bg_dd.selected_value, "frame": self.frame_dd.selected_value})

    @handle("char_dd", "change")
    def char_dd_change(self, **event_args):
        self.toon.char = self.chars[self.char_dd.selected_value]
        self._remember()

    @handle("bg_dd", "change")
    def bg_dd_change(self, **event_args):
        bg = self.bg_dd.selected_value
        if bg.startswith("#"):
            self.toon.live.setKey(bg)
        else:
            self.toon.live.setKey(None)
            self.toon.set_id = bg
        self._remember()

    @handle("frame_dd", "change")
    def frame_dd_change(self, **event_args):
        self.toon.live.frame(self.frame_dd.selected_value)
        self._remember()

    def _feel(self, chip_id=None, **event_args):
        self.toon.live.feel(None if chip_id == (self.info.get("feel") or "") else chip_id)

    def _gesture(self, chip_id=None, **event_args):
        self.toon.live.gesture(chip_id)

    @handle("both_check", "change")
    def both_check_change(self, **event_args):
        self.toon.live.both(bool(self.both_check.checked))

    @handle("cam_button", "click")
    def cam_button_click(self, **event_args):
        if (self.info.get("cam") or "off") == "off":
            self.toon.live.camStart()
        else:
            self.toon.live.camStop()

    @handle("mic_button", "click")
    def mic_button_click(self, **event_args):
        if self.info.get("mic"):
            self.toon.live.micStop()
        else:
            self.toon.live.micStart()

    @handle("recenter_button", "click")
    def recenter_button_click(self, **event_args):
        self.toon.live.recenter()

    def _clean(self, on):
        self.clean = on
        self.page.classes["clean"] = on

    @handle("clean_button", "click")
    def clean_button_click(self, **event_args):
        self._clean(True)

    def clean_click(self, event):
        self._clean(False)

    def window_click(self, event):
        """The live stage alone in a small window of its own, which OBS can capture."""
        event.preventDefault()
        w = window.open(window.location.href.split("#")[0] + "#live", "vrtotoon-live", "popup,width=1280,height=760")
        if not w:
            state.toast("The browser blocked the new window. Allow pop-ups for this site, or drag this tab out.", "error")
            return
        self.toon.live.camStop()  # one window holds the camera
        self.toon.live.micStop()
