import json

import anvil.js
import anvil.server
from anvil import *
from anvil.js import window

from ._anvil_designer import FixTemplate
from ... import router, state, vt

LANGS = [("Language of the lines: automatic", ""), ("The lines are English", "en"), ("The lines are French", "fr")]


class Fix(FixTemplate):
    """#fix/<production id>/<take uid>[/<seconds>]: the cutting room for one take (engine: vt-room.js, VT.CutRoom).

    Steady the hands (doc.clean, 0 = as recorded), pick a short part and act it again on the stage (#stage/.../@from-to),
    and correct the mouth on its own lane (doc.mouth). The recording never changes; the amounts live in the picture's
    document and are saved with it, 1.2 s after the last change. A demo or a shared film opens as a sandbox."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.pid = args[0] if args else ""
        self.uid = args[1] if len(args) > 1 else ""
        self.at = float(args[2]) if len(args) > 2 and args[2].replace(".", "", 1).isdigit() else None
        self.room = vt.NULL
        self.doc = vt.NULL
        self.takes = vt.NULL
        self.row = {}
        self.info = {}
        self.can_edit = False
        self.synced = ""
        self.booted = False
        self.online = False
        self.table.visible = False
        self.lang_dd.items = LANGS
        if not self.pid:
            self._shut("No picture was named in the link.")
            return
        r = anvil.server.call("production_get", self.pid)
        if not r.get("ok"):
            self._shut(r.get("error") or "")
            return
        p = r["production"]
        self.can_edit = bool(p["can_edit"])
        self.synced = p["synced_at"]
        self.doc = vt.doc(p["data"])
        self.takes = vt.takes(p["takes"])
        rows = [t for t in vt.take_rows(self.doc, self.takes) if t["uid"] == self.uid]
        if not rows:
            self._shut("That take is not in this picture any more.")
            return
        self.row = rows[0]
        self.lang_dd.selected_value = str(self.doc.d.lang or "")
        state.set_attr(self.back_link, "href", router.href("edit", self.pid, "takes"))
        self.title_label.text = "%s in %s" % (self.row["name"].title(), p["title"])
        self.sandbox_label.visible = not self.can_edit
        self.table.visible, self.closed.visible = True, False
        if not self.row["used"]:
            vt.VT.ed.useTake(self.doc, self.takes, self.uid)  # the table shows a take in its place in the film
            self.not_used_label.visible = True

    def _shut(self, why):
        self.closed_label.text = why

    @handle("", "show")
    def form_show(self, **event_args):
        if self.booted or not self.table.visible:
            return
        self.booted = True
        self.takes.loadAll()  # a promise: Anvil waits until the recordings are here
        opts = {"doc": self.doc, "takes": self.takes, "uid": self.uid, "onState": anvil.js.report_exceptions(self._state)}
        if self.at is not None:
            opts["from"] = self.at
        self.room = anvil.js.new(vt.VT.CutRoom, {"stage": self.dom_nodes["screen"], "strip": self.dom_nodes["strip"]}, opts)
        window.VT_ROOM = self.room  # for the UI tests
        self.doc.on(anvil.js.report_exceptions(self._changed))
        hold = self.dom_nodes["raw"]
        self._down = anvil.js.report_exceptions(lambda e=None: self.room.raw(True))
        self._up = anvil.js.report_exceptions(lambda e=None: self.room.raw(False))
        for name in ("pointerdown", "keydown"):
            hold.addEventListener(name, self._down)
        for name in ("pointerup", "pointerleave", "pointercancel", "keyup", "blur"):
            hold.addEventListener(name, self._up)
        self._palette()
        self._state(window.JSON.stringify(self.room.info()))
        if self.can_edit:
            s = anvil.server.call_s("stage_status", self.pid, None)
            self.online = bool(s.get("online"))
            self.send_button.visible = bool(self.online and self.info.get("ok") and not self.info.get("cam"))

    def leave(self):
        if self.save_timer.interval:
            self._save()
        if self.room is not None:
            self.room.destroy()
            self.room = vt.NULL

    # ---------------------------------------------------------------- what the table says
    def _state(self, text=None, *args):
        if not text:
            return
        i = self.info = json.loads(text)
        cam = i["cam"]
        self.play_button.text = "Stop" if i["playing"] else "Play this part"
        self.play_button.role = ["btn", "ic-pause" if i["playing"] else "ic-play"]
        self.part_label.text = "%s to %s, %.1f seconds" % (vt.fmt(i["a"]), vt.fmt(i["b"]), i["b"] - i["a"])
        self.redo_button.visible = self.can_edit and not cam
        self.send_button.visible = self.redo_button.visible and self.online
        self.steady_box.visible = i["moves"]
        self.clean_slider.value = i["clean"] / 100.0
        if not i["moves"]:
            pass
        elif cam:
            self.clean_note.text = "Camera shake %.1f°, now %.1f°." % (i["beforeDeg"], i["afterDeg"])
        else:
            self.clean_note.text = ("Tremble while a hand is still: %.1f mm as recorded, %.1f mm now. Fast moves keep their snap." % (i["before"], i["after"])
                                    if i["clean"] else "Tremble while a hand is still: %.1f mm, as recorded." % i["before"])
        self.view_button.visible = not cam
        self.view_button.text = "Film camera" if i["follow"] else "Stay on the actor"
        self.mouth_box.visible = i["voice"] and not cam
        cue = i.get("cue")
        self.palette_box.visible = bool(cue)
        if cue:
            for n, b in enumerate(self.shape_buttons):
                b.setAttribute("aria-pressed", "true" if n == cue["shape"] else "false")
        self.auto_button.visible = i["byHand"]
        self.hear_button.text = "Listen again" if i["cues"] else "Make the mouth from the voice"
        self.hear_button.role = ["btn", "btn-sm", "ic-mic"] + ([] if i["cues"] else ["btn-primary"])
        self.lang_dd.visible = True
        if i.get("fit") is not None and i["fit"] < 0.4:
            self.mouth_note.text = "The voice and the written line don't match well. Check the words in the script, or the language."
        elif cue:
            self.mouth_note.text = "Pick what the mouth does here. Drag an edge on the strip to move it."
        elif i["byHand"]:
            self.mouth_note.text = "Your version is playing."
        elif i["cues"]:
            self.mouth_note.text = "Made from the voice and the words, on this device. Tap a shape on the strip to correct it."
        else:
            self.mouth_note.text = "This take opens the mouth by loudness only. Shapes for each sound look closer to real speech."

    def _palette(self):
        """The ten mouth shapes as small drawings (buttons made once, kept in step in _state)."""
        self.shape_buttons = []
        box = self.dom_nodes["palette"]
        for n, s in enumerate(vt.py(vt.VT.SOUNDS)):
            b = window.document.createElement("button")
            b.setAttribute("type", "button")
            b.setAttribute("title", s["hint"])
            b.setAttribute("aria-pressed", "false")
            b.className = "vtr-shape"
            b.setAttribute("style", "--w: %dpx; --h: %dpx" % (int(8 + s["wide"] * 18), int(3 + s["open"] * 17)))
            b.appendChild(window.document.createElement("i"))
            t = window.document.createElement("span")
            t.textContent = s["label"]
            b.appendChild(t)
            b.addEventListener("click", self._shape(n))
            box.appendChild(b)
            self.shape_buttons.append(b)

    def _shape(self, n):
        return anvil.js.report_exceptions(lambda e=None: self.room.setShape(n))

    # ---------------------------------------------------------------- buttons
    @handle("play_button", "click")
    def play_button_click(self, **event_args):
        self.room.playPart()

    @handle("around_button", "click")
    def around_button_click(self, **event_args):
        self.room.around(4)

    @handle("zoom_in_button", "click")
    def zoom_in_button_click(self, **event_args):
        self.room.zoom(1.5)

    @handle("zoom_out_button", "click")
    def zoom_out_button_click(self, **event_args):
        self.room.zoom(1 / 1.5)

    @handle("view_button", "click")
    def view_button_click(self, **event_args):
        self.room.follow(not self.info.get("follow"))

    @handle("clean_slider", "change")
    def clean_slider_change(self, value=None, final=True, **event_args):
        self.room.setClean((value or 0) * 100, bool(final))

    @handle("redo_button", "click")
    def redo_button_click(self, **event_args):
        if not self._save():
            return
        router.go("stage", self.pid, self.row["actor"], "@%.2f-%.2f" % (self.info["a"], self.info["b"]))

    @handle("send_button", "click")
    def send_button_click(self, **event_args):
        if self._save() and state.call("stage_call", self.pid, {"actor": self.row["actor"], "part": {"a": self.info["a"], "b": self.info["b"], "voice": "new"}}) is not None:
            state.toast("Called. The headset shows it in a moment.", "ok")

    @handle("hear_button", "click")
    def hear_button_click(self, **event_args):
        if not self.room.hearMouth(self.lang_dd.selected_value or None):
            state.toast("No speech was found in this take.", "error")

    @handle("auto_button", "click")
    def auto_button_click(self, **event_args):
        self.room.autoMouth()

    @handle("lang_dd", "change")
    def lang_dd_change(self, **event_args):
        self.doc.set("lang", self.lang_dd.selected_value or None)
        if self.info.get("cues"):
            self.room.hearMouth(self.lang_dd.selected_value or None)

    @handle("before_button", "click")
    def before_button_click(self, **event_args):
        self.room.step(-1)

    @handle("after_button", "click")
    def after_button_click(self, **event_args):
        self.room.step(1)

    @handle("add_shape_button", "click")
    def add_shape_button_click(self, **event_args):
        self.room.addShape(1)

    @handle("drop_shape_button", "click")
    def drop_shape_button_click(self, **event_args):
        self.room.dropShape()

    @handle("undo_button", "click")
    def undo_button_click(self, **event_args):
        self.doc.undo()

    # ---------------------------------------------------------------- saving
    def _changed(self, *args):
        self.undo_button.enabled = bool(self.doc.canUndo())
        if self.can_edit:
            self.save_timer.interval = 1.2
            self.status_label.text = "Unsaved changes"

    @handle("save_timer", "tick")
    def save_timer_tick(self, **event_args):
        self._save()

    def _save(self):
        pending = bool(self.save_timer.interval)
        self.save_timer.interval = 0
        if not self.can_edit or not pending:
            return True
        self.status_label.text = "Saving..."
        r = anvil.server.call_s("production_save", self.pid, self.doc.json(), self.synced)
        if r.get("ok"):
            self.status_label.text = "Saved"
            return True
        self.status_label.text = "Not saved"
        state.toast(r.get("error") or "Saving failed.", "error")
        return False
