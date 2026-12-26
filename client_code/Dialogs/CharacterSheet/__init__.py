from anvil import *

from ._anvil_designer import CharacterSheetTemplate
from ... import router, state, vt


class CharacterSheet(CharacterSheetTemplate):
    """A character up close: a live turntable, emotions and gestures to try, a variant, a new picture starring them.
    item = a VT.CAST entry, or a wardrobe card {uid, name, def, raw, custom}. Closes with "changed" after a wardrobe change."""

    def __init__(self, item=None, **properties):
        super().__init__(**properties)
        self.item = item or {"id": "max", "name": "Max Marquee"}
        it = self.item
        self.custom = bool(it.get("custom"))
        self.turntable.char = it.get("def") or it.get("id")
        roles = {r["id"]: r["label"] for r in vt.roles()}
        self.role_label.text = "From your wardrobe" if self.custom else roles.get(it.get("role"), "On call")
        self.name_label.text = it.get("name") or ""
        self.tag_label.text = it.get("tag") or ""
        self.emo_panel.items = [{"id": e["id"], "label": e["label"], "emoji": e["emoji"], "kind": "emo", "on": e["id"] == "happy"} for e in vt.emotions()]
        self.gest_panel.items = [{"id": g["id"], "label": g["label"], "emoji": g["emoji"], "kind": "gest"} for g in vt.gestures()]
        self.emo_panel.add_event_handler("x-chip", self._chip)
        self.gest_panel.add_event_handler("x-chip", self._chip)
        signed_in = bool(state.me())
        self.variant_button.visible = signed_in
        self.delete_button.visible = signed_in and self.custom
        self.star_button.visible = signed_in and not self.custom
        self.variant_button.text = "Edit in the wardrobe" if self.custom else "Make my own version"
        self._result = None
        self.vrm = (it.get("raw") or {}).get("vrm") if self.custom else None
        if self.vrm:
            self.variant_button.text = "Edit its stand-in toon"
            here = bool(vt.VT.own.has(self.vrm["id"]))
            self.tag_label.text = ("Your own model. The file is on this device only; online, people see its stand-in toon." if here else
                                   "The model file isn't on this device, so its stand-in toon plays. Bring the same file in again and it is back.")

    def _chip(self, chip_id=None, kind=None, **event_args):
        if kind == "emo":
            self.turntable.emo = chip_id
            self.emo_panel.items = [dict(e, on=e["id"] == chip_id) for e in self.emo_panel.items]
        else:
            self.turntable.gesture(chip_id)

    @handle("talk_button", "click")
    def talk_button_click(self, **event_args):
        self.turntable.talk(True)
        self.turntable.gesture("point")
        self.talk_timer.interval = 2.2

    @handle("talk_timer", "tick")
    def talk_timer_tick(self, **event_args):
        self.talk_timer.interval = 0
        self.turntable.talk(False)

    @handle("variant_button", "click")
    def variant_button_click(self, **event_args):
        """Open the character editor (#wardrobe): this wardrobe character, or a new one starting from this actor."""
        self.raise_event("x-close-alert", value=None)
        if self.custom:
            router.go("wardrobe", self.item["uid"])
        else:
            router.go("wardrobe", "new", self.item.get("id") or "max")

    @handle("delete_button", "click")
    def delete_button_click(self, **event_args):
        note = "Pictures that already cast this variant keep their copy."
        if self.vrm:
            note = "The model file is removed from this device too. Pictures that cast it keep its stand-in toon."
        if confirm(note, title="Delete %s from your wardrobe?" % self.item.get("name"),
                   buttons=[("Keep", False), ("Delete", True)], role="app-dialog"):
            if state.call("wardrobe_delete", self.item["uid"]) is not None:
                if self.vrm:
                    vt.VT.own.remove(self.vrm["id"])
                self.raise_event("x-close-alert", value="changed")

    @handle("star_button", "click")
    def star_button_click(self, **event_args):
        from ..NewProduction import NewProduction
        self.raise_event("x-close-alert", value=None)
        pid = alert(NewProduction(star=self.item.get("id")), buttons=[], role="app-dialog", large=True)
        if pid:
            router.go("edit", pid)

    @handle("close_button", "click")
    def close_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)
