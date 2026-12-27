from anvil import *

from ._anvil_designer import PoseBookTemplate
from ... import state


class PoseBook(PoseBookTemplate):
    """Your own poses: rename them, give them a key (1 of 8, also on the controller's stick), delete them.
    Closes with the new list, or None when nothing was changed."""

    def __init__(self, poses, **properties):
        super().__init__(**properties)
        self.poses = poses
        self.changed = False
        self.pose_panel.add_event_handler("x-poses", self._new)
        self._draw()

    def _draw(self):
        self.pose_panel.items = self.poses
        self.none_label.visible = not self.poses

    def _new(self, poses=None, **event_args):
        shape = [(p["id"], p["slot"]) for p in self.poses]
        self.poses = poses or []
        self.changed = True
        if [(p["id"], p["slot"]) for p in self.poses] != shape:  # a new name alone leaves the rows (and the typing) in peace
            self._draw()

    @handle("close_button", "click")
    def close_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=self.poses if self.changed else None)
