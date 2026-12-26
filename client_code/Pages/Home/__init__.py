from anvil import *

from ._anvil_designer import HomeTemplate
from ... import router, state, vt


class Home(HomeTemplate):
    """#home, the Lot: your pictures as posters, the ways to act (screen test, live stage, wardrobe, headset), demos to take
    apart and what's playing."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.prod_panel.add_event_handler("x-deleted", self._load)
        me = state.me() or {}
        self.hello.text = "Welcome back, %s" % ((me.get("name") or "director").split(" ")[0])
        self.try_box.visible = False
        self._load()

    @handle("", "show")
    def form_show(self, **event_args):
        """A screen test shot before signing in still waits on this device."""
        old = vt.VT.tryLoad()  # a promise: Anvil waits
        if old is not None:
            names = {t["id"]: t["title"] for t in vt.py(vt.VT.TESTS)}
            self.try_label.text = "Your screen test “%s” is waiting on this device." % names.get(old.id, "")
            self.try_box.visible = True

    def _load(self, **event_args):
        d = state.call("lot_home")
        if d is None:
            return
        self.prod_panel.items = d["productions"]
        self.empty.visible = not d["productions"]
        self.count.text = "%s on the lot." % state.plural(d["total"], "picture") if d["total"] else "Nothing in production yet."
        self.wardrobe_line.text = ("%s in your wardrobe, and 25 actors on call." % state.plural(d["wardrobe"], "variant")) if d["wardrobe"] else "25 actors on call. Make your own version of any of them."
        self.demo_panel.items = [dict(p, premiere=False, mine=False) for p in d["demos"]]
        self.demo_box.visible = bool(d["demos"]) and len(d["productions"]) < 3
        self.prem_panel.items = [dict(p, premiere=True) for p in d["premieres"]]
        self.prem_box.visible = bool(d["premieres"])

    def _new(self):
        from ...Dialogs.NewProduction import NewProduction
        pid = alert(NewProduction(), buttons=[], role="app-dialog", large=True)
        if pid:
            router.go("edit", pid)

    @handle("new_button", "click")
    def new_button_click(self, **event_args):
        self._new()

    @handle("empty_button", "click")
    def empty_button_click(self, **event_args):
        self._new()
