from anvil import *

from ._anvil_designer import CheckRowTemplate

WORDS = {"ok": "Works", "no": "Doesn't work", "skip": "Not seen"}


class CheckRow(CheckRowTemplate):
    """One line of a device check. item = {label, state: ok | no | skip}."""

    def __init__(self, **properties):
        super().__init__(**properties)
        s = self.item["state"]
        self.state_label.text = WORDS.get(s, s)
        self.state_label.role = ["badge"] + {"ok": ["badge-good"], "no": ["badge-bad"]}.get(s, [])
