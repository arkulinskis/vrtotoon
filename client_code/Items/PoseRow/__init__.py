from anvil import *

from ._anvil_designer import PoseRowTemplate
from ... import state, vt


class PoseRow(PoseRowTemplate):
    """One of your poses. item = {id, name, slot, def}."""

    def __init__(self, **properties):
        super().__init__(**properties)
        keys = vt.py(vt.VT.POSE_KEYS)
        self.slot_dd.items = [("No key", 0)] + [("Key %s" % str(k).replace("Key", ""), i + 1) for i, k in enumerate(keys)]
        self.slot_dd.selected_value = self.item["slot"]

    def _tell(self, poses):
        if self.parent is not None:  # the list may have been drawn again while the server answered
            self.parent.raise_event("x-poses", poses=poses)

    def _save(self):
        r = state.call("pose_save", dict(self.item["def"], name=self.name_box.text or "My pose"), self.slot_dd.selected_value)
        if r is not None:
            self._tell(r["poses"])

    @handle("name_box", "lost_focus")
    def name_box_lost_focus(self, **event_args):
        if (self.name_box.text or "").strip() != self.item["name"]:
            self._save()

    @handle("slot_dd", "change")
    def slot_dd_change(self, **event_args):
        self._save()

    @handle("delete_button", "click")
    def delete_button_click(self, **event_args):
        r = state.call("pose_delete", self.item["id"])
        if r is not None:
            self._tell(r["poses"])
