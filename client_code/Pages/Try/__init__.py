import json

import anvil.js
import anvil.server
from anvil import *
from anvil.js import window

from ._anvil_designer import TryTemplate
from ... import router, state, vt

MOUSE_HELP = ("Move the mouse: your toon's hand follows. Hold the button for a fist, 1 to 8 for hand shapes, pick a feeling below. "
              "Press Action, say the line on the prompter, and it moves on by itself when you stop.")
TOUCH_HELP = ("Drag a finger over the stage: your toon's hand follows. Pick a feeling below. Press Action, say the line on the "
              "prompter, and it moves on by itself when you stop.")
CAM_HELP = ("Sit back so your face and hands are in the little window. The toon copies you, face included. The picture stays on "
            "this device.")


class Try(TryTemplate):
    """#try[/<test id>]: the screen test. A visitor (no account) picks a tiny scene (VT.TESTS), plays both roles one after
    the other, and watches the cut. Nothing goes to the server until they press "Keep this picture" while signed in:
    the scene waits on this device (VT.trySave, 7 days). #try/keep finishes that after signing up.
    #try/weekly is the line of the week (Weekly.py): one role, played as any character."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.tests = [t for t in vt.py(vt.VT.TESTS) if t["id"] != "weekly"]  # the line of the week joins VT.TESTS once it was opened
        self.test = {}
        self.doc = vt.NULL
        self.takes = vt.NULL
        self.pf = vt.NULL
        self.passes = vt.NULL
        self.roles = []
        self.n = 0
        self.feel = ""
        self.cam = "off"
        self.shown = False
        self.want = args[0] if args else ""
        self.week = {}
        self.feel_panel.add_event_handler("x-chip", self._feel)
        self.perform_view.add_event_handler("state", self._state)
        self.perform_view.add_event_handler("kept", self._kept)
        self.kept_box.visible = False
        self.progress.visible = False
        self._scenes()
        self._show("pick")

    def leave(self):
        self.perform_view.unload()
        self.player.pause()

    def _show(self, part):
        self.pick_box.visible = part == "pick"
        self.shoot_box.visible = part == "shoot"
        self.watch_box.visible = part == "watch"
        window.scrollTo(0, 0)

    def _scenes(self):
        """The three scenes as wide posters (buttons), drawn once with the two actors' portraits."""
        box = self.dom_nodes["scenes"]
        for t in self.tests:
            b = window.document.createElement("button")
            b.setAttribute("type", "button")
            b.className = "try-scene grade-" + t["tone"]
            b.setAttribute("data-test", t["id"])
            for ref, emo in zip(t["cast"], ("happy", "smug")):
                face = window.document.createElement("span")
                face.className = "try-face"
                b.appendChild(face)
                img = window.document.createElement("img")
                img.setAttribute("alt", "")
                img.setAttribute("src", vt.portrait(ref, emo, 300))
                face.appendChild(img)
            words = window.document.createElement("span")
            words.className = "try-words"
            for tag, text in (("b", t["title"]), ("span", "%s. You play %s and %s." % (t["blurb"], t["cast"][0].title(), t["cast"][1].title()))):
                el = window.document.createElement(tag)
                el.textContent = text
                words.appendChild(el)
            b.appendChild(words)
            b.addEventListener("click", self._picker(t["id"]))
            box.appendChild(b)

    def _picker(self, test_id):
        return anvil.js.report_exceptions(lambda e: self._start(test_id))

    @handle("", "show")
    def form_show(self, **event_args):
        if self.shown:
            return
        self.shown = True
        if self.want == "weekly":
            self._weekly()
            return
        if self.want in [t["id"] for t in self.tests]:
            self._start(self.want)
            return
        old = vt.VT.tryLoad()  # a promise: Anvil waits
        if old is not None and old.id == "weekly":  # the line it was made from may be last week's: its title and week are in the document
            d = json.loads(old.doc)
            self.tests.append({"id": "weekly", "title": d["title"], "cast": [d["cast"][0]["char"]], "week": d.get("week") or ""})
        if old is None:
            if self.want == "keep":
                state.toast("There is no screen test on this device to keep. Shoot one here.", "error")
            return
        self.test = [t for t in self.tests if t["id"] == old.id][0]
        self.doc = vt.doc(old.doc)
        self.passes = old.passes
        self.takes = vt.VT.tryTakes(old.passes)
        self.roles = vt.cast_rows(self.doc)
        done = len(vt.py(old.passes.map(anvil.js.call(window.Function("return function (p) { return p.uid; }"))))) >= len(self.roles)
        if self.want == "keep" and done and state.me():
            self._keep()
            return
        self.kept_label.text = "“%s” from last time is still on this device." % self.test["title"]
        self.kept_box.visible = done

    def _weekly(self, char=None):
        """The line of the week on the stage; char = play it as somebody else (before the first take)."""
        if not self.week:
            self.week = anvil.server.call("weekly_get")["scene"]
            self.as_dd.items = [(c["name"], c["id"]) for c in vt.cast_catalog()]
            self.as_dd.selected_value = self.week["char"]
        t = vt.py(vt.VT.weekTest(self.week, char or self.as_dd.selected_value))
        self.tests = [x for x in self.tests if x["id"] != "weekly"] + [t]
        self._start("weekly")

    @handle("as_dd", "change")
    def as_dd_change(self, **event_args):
        self._weekly(self.as_dd.selected_value)

    # ---------------------------------------------------------------- shooting
    def _start(self, test_id):
        self.test = [t for t in self.tests if t["id"] == test_id][0]
        self.doc = vt.VT.tryDoc(test_id)
        self.takes = vt.takes([])
        self.passes = anvil.js.new(window.Array)
        self.roles = vt.cast_rows(self.doc)
        self.n = 0
        self._show("shoot")
        self.as_box.visible = test_id == "weekly" and bool(self.week)
        self._load_role()

    def _load_role(self):
        cam = self.cam == "live"
        self.pf = self.perform_view.load(self.doc, self.takes, self.roles[self.n]["id"])
        window.VT_PERFORM = self.pf  # for the UI tests
        self.feel = ""
        self._feels()
        self.cam = "off"
        r = self.roles[self.n]
        self.take_label.text = "Take %d of %d" % (self.n + 1, len(self.roles))
        self.role_label.text = "You are %s" % r["name"].title()
        self.help_label.text = TOUCH_HELP if vt.VT.touchOnly() else MOUSE_HELP
        if cam:
            self.pf.camStart()

    def _feels(self):
        labels = {"happy": "Happy", "laugh": "Laugh", "angry": "Angry", "surprised": "Surprised", "sad": "Sad", "smug": "Smug"}
        self.feel_panel.items = [{"id": f, "label": labels.get(f, f), "emoji": vt.emoji(f), "kind": "feel", "on": f == self.feel} for f in vt.py(vt.VT.FEELS)]

    def _feel(self, chip_id=None, **event_args):
        if self.pf is not None:
            self.pf.setFeel(None if chip_id == self.feel else chip_id)

    def _state(self, **event_args):
        info = event_args["info"]
        st = info["state"]
        self.count_box.visible = st == "countdown"
        self.count_label.text = str(info.get("count") or "")
        self.action_button.visible = st in ("ready", "rec")
        self.action_button.text = "Action!" if st == "ready" else "Next line"
        self.keep_button.visible = self.retake_button.visible = st == "review"
        self.keep_button.text = "Print it, next role" if self.n + 1 < len(self.roles) else "Print it, watch the film"
        other = self.roles[self.n - 1]["name"].title() if self.n else ""
        ready = ("Say the line your own way. There is no wrong one." if len(self.roles) == 1 else "Say your lines and act them. The other part comes next.") if not self.n else "%s is already on set, acting. Answer them." % other
        self.state_label.text = {"ready": ready, "countdown": "Quiet on set...", "review": "Playback. Keep it?",
                                 "rec": "Rolling: line %d of %d" % (max(1, info["beat"] + 1), info["beats"])}.get(st, st)
        self.as_dd.enabled = st == "ready"
        if info.get("micError") and st == "rec":
            self.state_label.text += ". No microphone, so the mouth follows the written line."
        if (info.get("feel") or "") != self.feel:
            self.feel = info.get("feel") or ""
            self._feels()
        cam = info.get("cam") or "off"
        self.cam_button.visible = st in ("ready", "review")
        self.cam_button.text = "Use my webcam" if cam in ("off", "nocam") else "Use my mouse"
        self.recenter_button.visible = cam == "live" and st == "ready"
        if cam != self.cam:
            if cam == "nocam":
                state.toast(info.get("camMsg") or "The camera didn't start.", "error")
            if cam == "live":
                self.help_label.text = CAM_HELP
            self.cam = cam

    def _kept(self, take=None, **event_args):
        vt.VT.ed.addPass(self.takes, take, None)
        self.passes.push(vt.VT.tryPass(take))
        vt.VT.trySave(self.test["id"], self.doc, self.passes)
        self.n += 1
        if self.n < len(self.roles):
            self._load_role()
        else:
            self._watch()

    @handle("action_button", "click")
    def action_button_click(self, **event_args):
        self.pf.primary()

    @handle("keep_button", "click")
    def keep_button_click(self, **event_args):
        self.pf.keep()

    @handle("retake_button", "click")
    def retake_button_click(self, **event_args):
        self.pf.retake()

    @handle("cam_button", "click")
    def cam_button_click(self, **event_args):
        if self.cam in ("off", "nocam"):
            self.pf.camStart()
        else:
            self.pf.camStop()

    @handle("recenter_button", "click")
    def recenter_button_click(self, **event_args):
        self.pf.camRecenter()

    def quit_click(self, event):
        event.preventDefault()
        self.perform_view.unload()
        self.pf = vt.NULL
        self._show("pick")

    # ---------------------------------------------------------------- watching and keeping
    def _watch(self):
        self.perform_view.unload()
        self.pf = vt.NULL
        self.watch_title.text = "“%s”, starring you" % self.test["title"]
        self.watch_note.text = "It is on this device only, for 7 days. Nothing was uploaded."
        self.save_button.text = "Keep this picture" if state.me() else "Keep it (free account)"
        self._show("watch")
        self.watch_lead.text = ("One line, your way. Keep it, then share it from the studio and it joins everybody's versions of this week." if self.test["id"] == "weekly" else
                                "Two roles, one actor. Keep it and it opens in the studio, where you can add lines, change the shots, the set and the music, and premiere it.")
        self.player.load(self.doc, self.takes)

    @handle("resume_button", "click")
    def resume_button_click(self, **event_args):
        self._watch()

    @handle("again_button", "click")
    def again_button_click(self, **event_args):
        self.player.clear()
        self._start(self.test["id"])

    @handle("save_button", "click")
    def save_button_click(self, **event_args):
        if not state.me():
            router.remember_after("#try/keep")
            window.location.hash = "#auth/signup"
            return
        self._keep()

    def _keep(self):
        """Signed in: make the picture and send its takes (movements and voice), then open the studio."""
        r = state.call("production_new", self.test["title"], self.doc.json(), self.test.get("week") or None)
        if r is None:
            self._watch()
            return
        for p in self.passes:
            meta = {"uid": p.uid, "actor": p.actor, "source": p.source, "dur": p.dur, "clips": vt.py(p.clips)}
            audio = anvil.js.to_media(p.audio) if p.audio else None
            if state.call("stage_save_pass", r["id"], json.loads(json.dumps(meta)), window.JSON.stringify(p.motion), audio, p.face or None) is None:
                state.call("production_delete", r["id"])  # half a scene helps nobody: it still waits on this device
                self._watch()
                return
        vt.VT.tryClear()
        state.toast("It's yours. Welcome to the studio.", "ok")
        router.go("edit", r["id"])

    @handle("video_button", "click")
    def video_button_click(self, **event_args):
        if not vt.VT.videoMime():
            state.toast("This browser can't record video. Keep the picture and export it from Chrome, Edge or Safari.", "error")
            return
        self.progress.visible = True
        self.video_button.enabled = self.again_button.enabled = self.save_button.enabled = False
        self.watch_note.text = "Recording: the film plays through once. Keep this tab open."
        try:
            f = vt.VT.ed.exportVideo(self.player.stage, {"w": 1280, "h": 720, "subs": True, "fps": 30}, self.dom_nodes["bar"])
            name = vt.slug(self.test["title"]) + "." + f.ext
            vt.download(f.blob, name)
            self.watch_note.text = "Done: %s is in your downloads." % name
        except Exception as e:
            self.watch_note.text = "The recording stopped: %s" % e
        finally:
            self.progress.visible = False
            self.video_button.enabled = self.again_button.enabled = self.save_button.enabled = True
