import anvil.js
from anvil import *
from anvil.js import window

from ._anvil_designer import LandingTemplate
from ... import state, vt

# The app's video on the Addanapp YouTube channel (APP_MAKER/youtube/manifest.json), shown in the Watch section.
YT_VIDEO = "S0pKCv_PFUg"
# The step-by-step how-to video (APP_MAKER/youtube/watch_both.py), the second frame in the Watch section.
YT_HOWTO = "1SL-EBYw_Co"

TOONS = ["max", "rosie", "biscuit", "zorp", "mittens"]
FEELS = {"happy": "Happy", "laugh": "Laugh", "angry": "Angry", "surprised": "Surprised", "sad": "Sad", "smug": "Smug"}
WALL = ["max", "rosie", "duke", "vera", "biscuit", "mittens", "bolt", "baron", "nightshade", "zorp", "boo", "tux"]


class Landing(LandingTemplate):
    """#landing: the hero is a toon inside a marquee that copies the visitor's mouse or finger right away (a try-out, nothing
    recorded); then the three screen tests (#try), the one-actor relay, how a picture gets made, the headset + computer
    co-work, the live stage, a cast wall and the FAQ."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        me = state.me()
        self.guest_cta.visible = not me
        self.member_cta.visible = bool(me)
        self.feel = ""
        self.toon.options(pad=self.dom_nodes["screen"])
        self.toon.add_event_handler("state", self._toon_state)
        self.feel_panel.add_event_handler("x-chip", self._feel)
        self._feels()
        self._toons()
        self.dom_nodes["yt_cover"].addEventListener("click", self._play)
        self.dom_nodes["yt_cover_howto"].addEventListener("click", self._play_howto)
        cat = {c["id"]: c for c in vt.cast_catalog()}
        self.cast_panel.items = [dict(cat[k], mini=True) for k in WALL if k in cat]

    # ---------------------------------------------------------------- the try-out
    def _feels(self):
        self.feel_panel.items = [{"id": f, "label": FEELS.get(f, f), "emoji": vt.emoji(f), "kind": "feel", "on": f == self.feel} for f in vt.py(vt.VT.FEELS)]

    def _feel(self, chip_id=None, **event_args):
        if self.toon.live is not None:
            self.toon.live.feel(None if chip_id == self.feel else chip_id)

    def _toon_state(self, **event_args):
        info = event_args["info"]
        if (info.get("feel") or "") != self.feel:
            self.feel = info.get("feel") or ""
            self._feels()

    def _toons(self):
        """The toons to try, as round portrait buttons."""
        names = {c["id"]: c["name"] for c in vt.cast_catalog()}
        self.toon_buttons = []
        for ref in TOONS:
            b = window.document.createElement("button")
            b.setAttribute("type", "button")
            b.className = "lp-toon" + (" on" if ref == TOONS[0] else "")
            b.setAttribute("aria-label", names[ref])
            b.setAttribute("aria-pressed", "true" if ref == TOONS[0] else "false")
            img = window.document.createElement("img")
            img.setAttribute("alt", "")
            img.setAttribute("src", vt.portrait(ref, "happy", 160))
            b.appendChild(img)
            b.addEventListener("click", anvil.js.report_exceptions(self._picker(ref)))
            self.dom_nodes["toons"].appendChild(b)
            self.toon_buttons.append((b, ref))

    def _picker(self, ref):
        def pick(event):
            for b, r in self.toon_buttons:
                b.classList.toggle("on", r == ref)
                b.setAttribute("aria-pressed", "true" if r == ref else "false")
            self.toon.char = ref
        return pick

    def _play(self, event):
        """Swap the video's cover for YouTube's player (privacy-enhanced); nothing loads from YouTube before this click."""
        self.dom_nodes["yt_frame"].innerHTML = (
            '<iframe src="https://www.youtube-nocookie.com/embed/' + YT_VIDEO + '?autoplay=1&rel=0&playsinline=1" '
            'title="VRtoToon video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen '
            'referrerpolicy="strict-origin-when-cross-origin"></iframe>')


    def _play_howto(self, event):
        """Swap the how-to video's cover for YouTube's player (privacy-enhanced); nothing loads from YouTube before this click."""
        self.dom_nodes["yt_frame_howto"].innerHTML = (
            '<iframe src="https://www.youtube-nocookie.com/embed/' + YT_HOWTO + '?autoplay=1&rel=0&playsinline=1" '
            'title="VRtoToon how-to video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen '
            'referrerpolicy="strict-origin-when-cross-origin"></iframe>')