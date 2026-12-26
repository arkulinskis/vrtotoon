from anvil import *
import anvil.js

from ._anvil_designer import ToonStageTemplate
from ... import vt


class ToonStage(ToonStageTemplate):
    """One toon to puppet right now with the mouse, a finger, the webcam and the microphone (VT.LiveStage). Used by the
    landing page's try-out and the live stage (#live). It lets go of the camera, microphone and 3D when hidden."""

    def __init__(self, **properties):
        self._char, self._set, self._shift, self._keys = "max", "soundstage", 0, False
        self._opts = {}
        self.live = vt.NULL
        super().__init__(**properties)

    def _state(self, info=None, *args):
        if info is not None:
            self.raise_event("state", info=vt.py(info))

    def options(self, **opts):
        """Extra VT.LiveStage options (key, frame, grade, pad ...), before the component is shown."""
        self._opts.update(opts)

    @handle("", "show")
    def form_show(self, **event_args):
        if self.live is not None:
            return
        opts = dict({"char": self._char, "set": self._set, "shift": self._shift, "keys": self._keys, "camHost": self.dom_nodes["mount"],
                     "onState": anvil.js.report_exceptions(self._state)}, **self._opts)
        self.live = anvil.js.new(vt.VT.LiveStage, self.dom_nodes["mount"], opts)

    @handle("", "hide")
    def form_hide(self, **event_args):
        if self.live is not None:
            self.live.destroy()
            self.live = vt.NULL

    @property
    def char(self):
        return self._char

    @char.setter
    def char(self, value):
        self._char = value or "max"
        if self.live is not None:
            self.live.setChar(self._char)

    @property
    def set_id(self):
        return self._set

    @set_id.setter
    def set_id(self, value):
        self._set = value or "soundstage"
        if self.live is not None:
            self.live.setSet(self._set)

    @property
    def shift(self):
        return self._shift

    @shift.setter
    def shift(self, value):
        self._shift = value or 0

    @property
    def keys(self):
        return self._keys

    @keys.setter
    def keys(self, value):
        self._keys = bool(value)
