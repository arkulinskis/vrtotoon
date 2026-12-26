from anvil import *

from ._anvil_designer import OwnCharacterTemplate
from ... import state, vt


class OwnCharacter(OwnCharacterTemplate):
    """Bring a VRM character: the browser reads and checks the file (VT.own.add) and keeps it on this device; the wardrobe
    saves only its fingerprint, the name and a stand-in toon. Closes with True after saving."""

    def __init__(self, **properties):
        super().__init__(**properties)
        self.rec = {}
        self.ready_box.visible = False
        self.base_dd.items = [(c["name"], c["id"]) for c in vt.cast_catalog()]
        self.base_dd.selected_value = "max"

    def _say(self, text):
        self.message.text, self.message.visible = text, bool(text)

    @handle("pick_button", "click")
    def pick_button_click(self, **event_args):
        self._say("")
        self.pick_button.enabled = False
        self.pick_button.text = "Reading the model..."
        try:
            rec = vt.VT.own.pick(self.dom_nodes["file"])  # a promise: Anvil waits
        except Exception as e:
            self._say(str(e).replace("Error: ", "", 1))
            return
        finally:
            self.pick_button.enabled = True
            self.pick_button.text = "Choose another file" if self.rec else "Choose a .vrm file"
        if rec is None:
            return
        self.rec = vt.py(rec)
        self.ready_box.visible = self.save_button.visible = True
        self.pick_button.text = "Choose another file"
        self.pick_button.role = ["btn", "ic-box"]
        self.name_box.text = self.rec["name"]
        self.about.text = "By %s. %s triangles, %s MB." % (self.rec["author"].rstrip("."), "{:,}".format(int(self.rec["tris"])), self.rec["mb"])
        self.licence.text = " ".join(self.rec.get("notes") or []) or "The file names no limits on its use."
        self.ok_check.checked = False
        self._show()

    def _def(self):
        return {"base": self.base_dd.selected_value, "name": (self.name_box.text or "").strip() or self.rec["name"],
                "tag": "Your own model", "vrm": {"id": self.rec["id"], "name": self.rec["name"]}}

    def _show(self):
        self.turntable.char = self._def()

    @handle("base_dd", "change")
    def base_dd_change(self, **event_args):
        if self.rec:
            self._show()

    @handle("save_button", "click")
    def save_button_click(self, **event_args):
        if not self.ok_check.checked:
            self._say("Tick the box first: only use models you made or may use.")
            return
        if state.call("wardrobe_save", vt.uid("c"), self._def()) is not None:
            state.toast("%s is in your wardrobe. Add them to any cast." % self._def()["name"], "ok")
            self.raise_event("x-close-alert", value=True)

    @handle("close_button", "click")
    def close_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)
