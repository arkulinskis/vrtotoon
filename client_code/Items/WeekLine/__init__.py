from anvil import *

from ._anvil_designer import WeekLineTemplate
from ... import vt


class WeekLine(WeekLineTemplate):
    """One part of the line of the week, with the feeling it asks for. item = {emo, text}."""

    def __init__(self, **properties):
        super().__init__(**properties)
        self.emo_label.text = vt.emoji(self.item["emo"])
