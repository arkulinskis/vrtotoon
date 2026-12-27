import anvil.server
from anvil import *

from ._anvil_designer import WeeklyTemplate
from ... import router, state, vt


class Weekly(WeeklyTemplate):
    """#weekly: one 20-second line, the same for everybody this week (server: Weekly.py). "Act it" opens the screen test
    with that line (#try/weekly); a film shows here only when its maker shares it."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        d = anvil.server.call("weekly_get")
        s = d["scene"]
        self.title_label.text = s["title"]
        self.line_panel.items = s["lines"]
        self.face.char = s["char"]
        self.face.emo = s["lines"][0]["emo"]
        self.until_label.text = "A new line every Monday. This one stays until %s." % state.short_date(s["until"])
        mine = d.get("mine")
        self.mine_box.visible = bool(mine)
        if mine:
            self.mine_label.text = "You already acted this week's line." + (" It is showing below." if mine["shared"] else " Share it from the studio (Share) and it shows here.")
            state.set_attr(self.mine_link, "href", router.href("edit", mine["id"]))
        self.film_panel.items = [dict(f, premiere=True) for f in d["films"]]
        self.count_label.text = "%s of this week's line" % state.plural(len(d["films"]), "shared film") if d["films"] else "Nobody has shared this week's line yet."
        self.last_box.visible = bool(d["last"]["films"])
        self.last_title.text = "Last week: %s" % d["last"]["title"]
        self.last_panel.items = [dict(f, premiere=True) for f in d["last"]["films"]]
