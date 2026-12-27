import json

import anvil.js
import anvil.server
from anvil import *

from ._anvil_designer import StageTemplate
from ... import router, state, vt

DESK_HELP = ("Your mouse is a hand: hold the button for a fist, F to point, 1 to 8 for hand shapes (Shift for the other hand). R moves "
             "both hands together. A and D turn the head, W and S nod, Q and E lean. Z to N pick the feeling. Space is Action, then "
             "the next line. Your microphone moves the mouth; without one the mouth follows the written line.")
VR_HELP = ("In the headset: A (or X) = Action and next line, B (or Y) = cut or go again, thumbstick = switch role. Your fingers "
           "follow the controller (trigger = index finger, grip = the others, lift your thumb for thumbs up), or put the "
           "controllers down and use your hands: every finger is recorded, pinch to press menu buttons. Look down for the "
           "teleprompter, right for the director's monitor.")
CAM_HELP = ("Sit back so your head and both hands are in the camera window. The toon copies you like a mirror: head, both hands, every "
            "finger, and your face in the same take. Press Centre me while sitting naturally, face relaxed. Space is Action, then "
            "the next line. The camera picture never leaves this computer: a kept take holds only movements (numbers), never the picture.")
FEEL_NAMES = {"happy": "Happy", "laugh": "Laugh", "angry": "Angry", "surprised": "Surprised", "sad": "Sad", "smug": "Smug"}
FEEL_KEYS = "ZXCVBN"


class Stage(StageTemplate):
    """#stage/<production id>[/<actor id>[/<beat id>]] (a beat = just that line): the performance stage (full screen). Records one role at a time: in VR,
    in passthrough, or as a desk puppet. The owner (signed in) or a headset paired at the stage door (#door) may use it.
    #stage/<production id>/<actor id>/@12.30-16.30 acts only those seconds of the film again (from the cutting room, #fix).
    Kept passes are uploaded at once (stage_save_pass); every 2 s it asks the server for the director's call and note,
    and for a live-view request from the director's computer (answered with VT.liveAnswer, vt-live.js)."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.pid = args[0] if args else ""
        self.want_actor = args[1] if len(args) > 1 else None
        self.want_beat = args[2] if len(args) > 2 and not args[2].startswith("@") else None
        self.want_part = self._read_part(args[2]) if len(args) > 2 else None
        self.poses = []
        self.pose = ""
        self.tray = False
        self.bts = vt.NULL
        self.last_uid = ""
        self.next = {}
        self.pending = vt.NULL
        self.rtc_id = None
        self.call_id = None
        self.call = {}
        self.loaded = False
        self.mode = "flat"
        self.cam = "off"
        self.p = {}
        self.rev = 0
        self.doc = vt.NULL
        self.takes = vt.NULL
        self.pf = vt.NULL
        self.stage_box.visible = False
        if not self.pid:
            self.closed_label.text = "No picture was named in the link."
            return
        r = anvil.server.call("stage_get", self.pid)
        self.stage_box.visible = bool(r.get("ok"))
        self.closed.visible = not r.get("ok")
        if not r.get("ok"):
            self.closed_label.text = r.get("error") or ""
            return
        self.p = r["production"]
        self.rev = int(self.p.get("rev") or 0)
        self.title_label.text = self.p["title"]
        state.set_attr(self.back_link, "href", router.href("edit", self.pid) if state.me() else "#door")
        self.doc = vt.doc(self.p["data"])
        self.takes = vt.takes(self.p["takes"])
        self._pickers()
        self.feel = ""
        self.feel_panel.add_event_handler("x-chip", self._feel)
        self._feels()
        self.perform_view.add_event_handler("state", self._state)
        self.perform_view.add_event_handler("kept", self._kept)
        self.help_label.text = DESK_HELP
        self.vr_button.visible = self.ar_button.visible = False
        self.save_again_button.visible = False
        self.call_box.visible = self.next_box.visible = False
        self.count_box.visible = False
        self.part_box.visible = self.pose_tray.visible = False
        self.pose_panel.add_event_handler("x-chip", self._pose_chip)
        self.perform_view.add_event_handler("posed", self._posed)

    def _read_part(self, text):
        """'@12.30-16.30' -> (12.3, 16.3), or None."""
        try:
            a, b = [float(x) for x in text[1:].split("-")] if text.startswith("@") else (0, 0)
        except ValueError:
            return None
        return (a, b) if b - a >= 0.3 else None

    def _pickers(self):
        cast = vt.cast_rows(self.doc)
        self.role_dd.items = [(c["name"] + " · %d/%d lines" % (c["recorded"], c["lines"]), c["id"]) for c in cast]
        ids = [c["id"] for c in cast]
        self.role_dd.selected_value = self.want_actor if self.want_actor in ids else (ids[0] if ids else None)
        beats = vt.beats(self.doc, self.takes)
        items = [("%d. %s" % (b["n"], (b["name"] + ": " + b["text"])[:34]), b["id"]) for b in beats]
        self.from_dd.items = [("The start", "")] + items
        self.to_dd.items = [("The end", "")] + items
        if self.want_beat in [b["id"] for b in beats]:
            self.from_dd.selected_value = self.to_dd.selected_value = self.want_beat

    @handle("", "show")
    def form_show(self, **event_args):
        if self.closed.visible or self.loaded:
            return
        self.loaded = True
        r = anvil.server.call_s("pose_list", self.pid)
        self.poses = r["poses"] if r.get("ok") else []
        self.pf = self.perform_view.load(self.doc, self.takes, self.role_dd.selected_value, poses=self._pose_defs())
        anvil.js.window.VT_PERFORM = self.pf  # for the UI tests
        if self.want_beat:
            self._range()
        if self.want_part:
            self._part(*self.want_part)
        self._supports(self.pf.supports())  # Anvil waits for the JS promise
        self.poll_timer.interval = 2
        self.poll_timer_tick()

    def leave(self):
        self.poll_timer.interval = 0
        vt.VT.liveHangUp()
        self.bts = vt.NULL  # the performance closes the camera with itself
        self.perform_view.unload()

    def _supports(self, s=None, *args):
        if s is None:
            return
        self.vr_button.visible = bool(s.vr)
        self.ar_button.visible = bool(s.ar)
        if s.vr:
            self.help_label.text = VR_HELP + "  No headset on? " + DESK_HELP

    # ---------------------------------------------------------------- the performance reports in
    def _state(self, **event_args):
        info = event_args["info"]
        st = info["state"]
        labels = {"ready": "Ready: %s" % info["roleName"], "countdown": "Quiet on set...", "rec": "Rolling: line %d of %d" % (max(1, info["beat"] + 1), info["beats"]),
                  "review": "Playback: keep it?", "joining": "Joining it to the old take..."}
        self.state_label.text = labels.get(st, st)
        if info.get("shot"):
            self.state_label.text = "Hold the pose: %d" % info["shot"]
        if info.get("micError") and st == "rec":
            self.state_label.text += " (no microphone: %s)" % info["micError"]
        self.count_box.visible = st == "countdown"
        self.count_label.text = str(info.get("count") or "")
        self.action_button.visible = st in ("ready", "rec")
        self.action_button.text = "Action!" if st == "ready" else "Next line"
        self.cut_button.visible = st in ("rec", "countdown")
        for b in (self.keep_button, self.retake_button, self.discard_button):
            b.visible = st == "review"
        if st in ("countdown", "rec"):
            self.next_box.visible = False
        for c in (self.role_dd, self.from_dd, self.to_dd, self.others_check):
            c.enabled = st == "ready"
        self.mode = info.get("mode") or "flat"
        self._part_state(info, st)
        if (info.get("pose") or "") != self.pose:
            self.pose = info.get("pose") or ""
            if self.tray:
                self._draw_poses()
        self._acting(info)
        self._cam_state(info, st)

    # ---------------------------------------------------------------- a part again
    def _part(self, a, b, voice=None):
        self.takes.loadAll()  # the old voice and movements must be here to join on (a promise: Anvil waits)
        if not self.pf.setPart(a, b, {"voice": voice or "new"}):
            state.toast("That part is not in the film any more. Pick it again in the cutting room.", "error")

    def _part_state(self, info, st):
        p = info.get("part")
        self.part_box.visible = bool(p)
        self.pick_box.visible = not p
        if not p:
            return
        self.part_label.text = "Only %s to %s. Start where the gold marks are." % (vt.fmt(p["a"]), vt.fmt(p["b"]))
        self.voice_check.visible = bool(p["speaks"] and p["had"])
        self.voice_check.checked = p["voice"] == "keep"
        self.voice_check.enabled = self.whole_button.enabled = st == "ready"
        if st == "ready":
            self.state_label.text = "Ready: %s, %.1f seconds again" % (info["roleName"], p["b"] - p["a"])
        elif st == "rec":
            t = info.get("time") or 0
            self.state_label.text = "Rolling" if t >= 0 else "Get into it..."

    @handle("voice_check", "change")
    def voice_check_change(self, **event_args):
        self.pf.setPartVoice("keep" if self.voice_check.checked else "new")

    @handle("whole_button", "click")
    def whole_button_click(self, **event_args):
        self.want_part = None
        self.pf.setPart(None)
        self._range()

    # ---------------------------------------------------------------- poses
    def _pose_defs(self):
        return [dict(p["def"], slot=p["slot"]) for p in self.poses]

    def _draw_poses(self):
        keys = [str(k).replace("Key", "") for k in vt.py(vt.VT.POSE_KEYS)]
        slots = [p["id"] for p in vt.py(self.pf.slots)]
        rows = [{"id": p["id"], "emoji": p["emoji"], "label": "%s  %s" % (p["name"], keys[i]), "kind": "pose", "on": p["id"] == self.pose} for i, p in enumerate(vt.py(self.pf.slots))]
        rows += [{"id": p["id"], "emoji": p["def"]["emoji"], "label": p["name"], "kind": "pose", "on": p["id"] == self.pose} for p in self.poses if p["id"] not in slots]
        self.pose_panel.items = rows

    @handle("pose_button", "click")
    def pose_button_click(self, **event_args):
        self.tray = not self.tray
        self.pose_tray.visible = self.tray
        self.pose_button.role = ["btn", "btn-lg", "ic-star"] + (["live"] if self.tray else [])
        if self.tray:
            self._draw_poses()

    def _pose_chip(self, chip_id=None, **event_args):
        self.pf.setPose(None if chip_id == self.pose else chip_id)

    @handle("save_pose_button", "click")
    def save_pose_button_click(self, **event_args):
        self.pf.savePose(False)  # three seconds to get back into it; the P key saves at once

    def _posed(self, pose=None, **event_args):
        r = anvil.server.call_s("pose_save", pose, None, self.pid)
        if r.get("ok"):
            self._new_poses(r["poses"])
            state.toast("Pose kept. Name it and give it a key under My poses.", "ok")
        else:
            state.toast(r.get("error") or "The pose isn't saved.", "error")

    def _new_poses(self, poses):
        self.poses = poses
        self.pf.setPoses(self._pose_defs())
        if self.tray:
            self._draw_poses()

    @handle("my_poses_button", "click")
    def my_poses_button_click(self, **event_args):
        if not state.me():
            state.toast("Sign in on this device to name your poses. Saving one works without.", "error")
            return
        from ...Dialogs.PoseBook import PoseBook
        fresh = state.call("pose_list", self.pid)  # one may have been saved a moment ago
        if fresh is None:
            return
        self._new_poses(fresh["poses"])
        r = alert(PoseBook(self.poses), buttons=[], role="app-dialog")
        if r is not None:
            self._new_poses(r)

    @handle("eye_check", "change")
    def eye_check_change(self, **event_args):
        if self.loaded:
            self.pf.setEyeline(bool(self.eye_check.checked))

    # ---------------------------------------------------------------- behind the scenes (vt-bts.js): only after a clear yes
    @handle("bts_check", "change")
    def bts_check_change(self, **event_args):
        if not self.loaded:
            return
        if not self.bts_check.checked:
            if self.bts is not None:
                self.bts.turnOff()
            self.pf.bts = None
            return
        yes = confirm("While this is on, your webcam films you during every take, without sound. The film stays in this browser for 30 days and is never "
                      "uploaded. With it you can make a clip of you beside your toon: editor, Takes, Side by side. You can delete it there at any time.",
                      title="Film me while I act?", buttons=[("No", False), ("Yes, film me", True)], role="app-dialog")
        if yes and self.bts is None:
            self.bts = anvil.js.new(vt.VT.Bts, {"onState": anvil.js.report_exceptions(self._bts_state)})
        if yes and self.bts.turnOn():  # a promise: Anvil waits for the camera's answer
            self.pf.bts = self.bts
        else:
            self.bts_check.checked = False

    def _bts_state(self, s=None, *args):
        if s is not None and s.msg:
            state.toast(s.msg, "error")

    def _feels(self):
        self.feel_panel.items = [{"id": f, "label": "%s  %s" % (FEEL_NAMES.get(f, f), FEEL_KEYS[i]), "emoji": vt.emoji(f), "kind": "feel", "on": f == self.feel}
                                 for i, f in enumerate(vt.py(vt.VT.FEELS))]

    def _feel(self, chip_id=None, **event_args):
        if self.loaded:
            self.pf.setFeel(None if chip_id == self.feel else chip_id)

    @handle("both_check", "change")
    def both_check_change(self, **event_args):
        if self.loaded:
            self.pf.setBoth(bool(self.both_check.checked))

    @handle("face_check", "change")
    def face_check_change(self, **event_args):
        if self.loaded:
            self.pf.setCamFace(bool(self.face_check.checked))

    def _acting(self, info):
        """The feelings, both hands and face switches follow the performance (the keyboard changes them too)."""
        flat = self.mode == "flat"
        self.act_box.visible = flat
        self.pose_button.visible = flat
        if not flat and self.tray:
            self.pose_button_click()
        if (info.get("feel") or "") != self.feel:
            self.feel = info.get("feel") or ""
            self._feels()
        self.both_check.checked = bool(info.get("both"))
        self.both_check.visible = info.get("cam") != "live"
        self.face_check.visible = info.get("cam") == "live"
        self.face_check.checked = bool(info.get("camFace"))

    def _cam_state(self, info, st):
        cam = info.get("cam") or "off"
        flat = self.mode == "flat"
        self.cam_button.visible = flat
        self.cam_button.enabled = st in ("ready", "review") or cam == "off"
        self.cam_button.text = "Webcam off" if cam != "off" else "Webcam"
        self.recenter_button.visible = flat and cam == "live"
        if cam != self.cam:
            if cam == "nocam":
                state.toast(info.get("camMsg") or "The camera didn't start.", "error")
            if cam == "off":
                self.help_label.text = DESK_HELP
            elif cam == "live":
                self.help_label.text = CAM_HELP
            self.cam = cam

    def _kept(self, take=None, **event_args):
        self.pending = take
        self._upload()

    def _upload(self):
        p = self.pending
        if p is None:
            return
        self.state_label.text = "Saving the take..."
        audio = anvil.js.to_media(p.audio) if p.audio else None
        meta = json.loads(vt.VT.ed.passMeta(p))
        try:
            r = anvil.server.call("stage_save_pass", self.pid, meta, vt.VT.ed.passMotion(p), audio, vt.VT.ed.passFace(p))
        except anvil.server.AppOfflineError:
            self.save_again_button.visible = True
            state.toast("The connection dropped: the take isn't saved yet. Press “Save the take again”.", "error")
            return
        if not r.get("ok"):
            self.save_again_button.visible = True
            state.toast("The take isn't saved yet: %s Press “Save the take again”." % (r.get("error") or ""), "error")
            return
        self.pending = None
        self.save_again_button.visible = False
        self.rev = r.get("rev") or self.rev
        vt.VT.ed.addPass(self.takes, p, json.dumps(r["take"]))
        self.last_uid = r["take"]["uid"]
        if [c for c in r["take"]["clips"] if c.get("part")]:
            state.toast("Printed! The new part is joined to the old take, which is still under Takes.", "ok")
            self.state_label.text = "Saved. Again, or look at the joins."
            self.next = {}
            self.next_label.text = "The part is in the cut."
            self.next_button.text = "See it in the cutting room"
            self.next_box.visible = bool(state.me())
            return
        lines = len([c for c in r["take"]["clips"] if c["line"]])
        face = "Your face is in it too." if p.face else "Act the face later with your webcam: editor, Takes, Face."
        state.toast("Printed! %s and %s in the cut. %s" % (state.plural(lines, "line"), state.plural(len(r["take"]["clips"]) - lines, "reaction"), face), "ok")
        self.state_label.text = "Saved. Ready for the next take."
        role = self.role_dd.selected_value
        self.want_actor = role  # stay on this role; the strip offers the next one
        self.want_beat = None
        self._pickers()
        self._range()
        self._offer_next(role)

    def _offer_next(self, role):
        """One actor, every role: after a take, name who still has lines to act, or say the film is ready to watch."""
        self.next = vt.next_role(self.doc, role) or {}
        if self.next:
            left = self.next["lines"] - self.next["recorded"]
            again = self.next["id"] == role
            self.next_label.text = "%s still has %s to act." % (self.next["name"].title(), state.plural(left, "line"))
            self.next_button.text = "Carry on as %s" % self.next["name"].title() if again else "Now play %s" % self.next["name"].title()
        else:
            self.next_label.text = "Every line is acted."
            self.next_button.text = "Watch the film"
        self.next_box.visible = bool(state.me()) or bool(self.next)

    @handle("next_button", "click")
    def next_button_click(self, **event_args):
        self.next_box.visible = False
        if not self.next:
            if self.want_part and self.last_uid:
                router.go("fix", self.pid, self.last_uid, "%.2f" % self.want_part[0])
            else:
                router.go("edit", self.pid)
            return
        self.role_dd.selected_value = who = self.next["id"]
        if self.from_dd.selected_value or self.to_dd.selected_value:
            # acting line by line: move on to this role's first line without a take (a whole-film range stays as it is)
            todo = [b["id"] for b in vt.beats(self.doc, self.takes) if b["who"] == who and not b["recorded"]]
            if todo:
                self.from_dd.selected_value = self.to_dd.selected_value = todo[0]
        self._range()

    @handle("save_again_button", "click")
    def save_again_button_click(self, **event_args):
        self._upload()

    # ---------------------------------------------------------------- controls
    def _range(self):
        if not self.loaded or self.pf.part:  # a part again stays on its part until "Whole lines instead"
            return
        self.pf.setRole(self.role_dd.selected_value)
        self.pf.setRange(self.from_dd.selected_value or None, self.to_dd.selected_value or None)

    @handle("role_dd", "change")
    def role_dd_change(self, **event_args):
        self._range()

    @handle("from_dd", "change")
    def from_dd_change(self, **event_args):
        self._range()

    @handle("to_dd", "change")
    def to_dd_change(self, **event_args):
        self._range()

    @handle("others_check", "change")
    def others_check_change(self, **event_args):
        self.pf.others = bool(self.others_check.checked)

    @handle("action_button", "click")
    def action_button_click(self, **event_args):
        self.pf.primary()

    @handle("cut_button", "click")
    def cut_button_click(self, **event_args):
        self.pf.cut()

    @handle("keep_button", "click")
    def keep_button_click(self, **event_args):
        self.pf.keep()

    @handle("retake_button", "click")
    def retake_button_click(self, **event_args):
        self.pf.retake()

    @handle("discard_button", "click")
    def discard_button_click(self, **event_args):
        self.pf.discard()

    @handle("cam_button", "click")
    def cam_button_click(self, **event_args):
        if not self.loaded:
            return
        if self.cam == "off":
            self.pf.camStart()
        else:
            self.pf.camStop()

    @handle("recenter_button", "click")
    def recenter_button_click(self, **event_args):
        self.pf.camRecenter()

    def _enter(self, ar):
        if self.cam != "off":
            self.pf.camStop()
        try:
            self.pf.enterVR(ar)
        except Exception as e:
            state.toast("The headset didn't start: %s" % e, "error")

    @handle("vr_button", "click")
    def vr_button_click(self, **event_args):
        self._enter(False)

    @handle("ar_button", "click")
    def ar_button_click(self, **event_args):
        self._enter(True)

    # ---------------------------------------------------------------- the director's calls
    @handle("poll_timer", "tick")
    def poll_timer_tick(self, **event_args):
        try:
            self._poll()
        except anvil.server.AppOfflineError:
            pass  # the headset's connection drops for a moment going in or out of VR: the next tick tries again

    def _poll(self):
        r = anvil.server.call_s("stage_poll", self.pid, vt.VT.ed.device())
        if not r.get("ok"):
            return
        self.pf.setNote(r.get("note") or "")
        rtc = r.get("rtc")
        if rtc and rtc.get("id") != self.rtc_id:
            self.rtc_id = rtc["id"]
            self._answer(rtc)
        self.live_label.visible = bool(vt.VT.liveActive())
        call = r.get("call")
        if call and call.get("id") != self.call_id:
            self.call_id = call["id"]
            self.call = call
            names = {i: n for n, i in [(c["name"], c["id"]) for c in vt.cast_rows(self.doc)]}
            rows = {b["id"]: b["n"] for b in vt.beats(self.doc, self.takes)}
            span = ""
            if call.get("from") or call.get("to"):
                span = ", lines %s to %s" % (rows.get(call.get("from"), 1), rows.get(call.get("to"), "the end"))
            if call.get("part"):
                span = ", %s to %s again" % (vt.fmt(call["part"]["a"]), vt.fmt(call["part"]["b"]))
            self.call_label.text = "Director's call: %s%s" % (names.get(call["actor"], "?"), span)
            self.call_box.visible = True
        if int(r.get("rev") or 0) > self.rev and self.pf.state == "ready":
            fresh = anvil.server.call_s("stage_get", self.pid)
            if fresh.get("ok"):
                self.rev = fresh["production"]["rev"]
                vt.takes(fresh["production"]["takes"], self.takes)
                if self.pf.replaceDoc(fresh["production"]["data"]):
                    self._pickers()
                    self._range()

    def _answer(self, rtc):
        """The director's computer wants to watch: answer its WebRTC offer (the picture goes straight to it)."""
        try:
            sdp = vt.VT.liveAnswer(self.pf, rtc["offer"], {})  # a JS promise: Anvil waits for the answer
        except Exception as e:
            print("live view: %s" % e)
            return
        anvil.server.call_s("stage_rtc_reply", self.pid, rtc["id"], sdp)

    @handle("take_call_button", "click")
    def take_call_button_click(self, **event_args):
        c = self.call or {}
        self.pf.setPart(None)
        self.role_dd.selected_value = c.get("actor")
        self.from_dd.selected_value = c.get("from") or ""
        self.to_dd.selected_value = c.get("to") or ""
        self._range()
        part = c.get("part")
        self.want_part = (part["a"], part["b"]) if part else None
        if part:
            self._part(part["a"], part["b"], part.get("voice"))
        self.call_box.visible = False
