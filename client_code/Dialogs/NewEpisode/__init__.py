from anvil import *

from ._anvil_designer import NewEpisodeTemplate
from ... import lifetime, router, state


class NewEpisode(NewEpisodeTemplate):
    """The next episode of a picture's series (server: Series.py): same set, cast, look, music and poses, an empty script.
    The first press makes the series, with this picture as episode one. Closes with the new picture's id."""

    def __init__(self, pid, title, info, **properties):
        super().__init__(**properties)
        self.pid = pid
        s = self.series = info.get("series")
        eps = s["episodes"] if s else []
        self.heading.text = "Episode %d" % (max([e["ep"] for e in eps]) + 1 if eps else 2)
        self.name_box.text = s["name"] if s else title
        self.list_label.visible = bool(eps)
        self.list_label.text = "\n".join("%d. %s" % (e["ep"], e["title"]) for e in eps)
        self.blocked.text = info.get("blocked") or ""
        self.blocked.visible = bool(self.blocked.text)

    @handle("make_button", "click")
    def make_button_click(self, **event_args):
        if self.blocked.visible and not lifetime.gate("More episodes"):
            return
        name = (self.name_box.text or "").strip()
        if self.series and name and name != self.series["name"]:
            if state.call("series_rename", self.pid, name) is None:
                return
        r = state.call("series_episode", self.pid, name, (self.title_box.text or "").strip())
        if r is not None:
            state.toast("Episode %d of %s. Same stage, same cast, a blank first line." % (r["ep"], r["name"]), "ok")
            self.raise_event("x-close-alert", value=r["id"])

    @handle("close_button", "click")
    def close_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)
