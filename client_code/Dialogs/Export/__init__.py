import anvil.js
from anvil import *
from anvil.js import window

from ._anvil_designer import ExportTemplate
from ... import lifetime, vt

KEYS = [("The set (the finished film)", ""), ("Green screen", "#00b140"), ("Blue screen", "#0047bb"), ("Magenta screen (for green characters)", "#ff00ff")]

class Export(ExportTemplate):
    """Exports of the picture on `stage` (the editor's JS stage): video, Blender kit, .glb, motion for Godot, subtitles, sound, script.
    "Export as" picks the canvas for the video and the Blender kit: the picture's own, or any other shape (the stage's
    aspectOverride while exporting: the camera reframes every shot), so one picture becomes a reel, a square and a
    widescreen film without changing it."""

    def __init__(self, stage, title="film", **properties):
        super().__init__(**properties)
        self.stage = stage
        self.name = vt.slug(title)
        self.own = vt.aspect(str(stage.doc.d.look.aspect or "16:9"))["id"]
        self.canvas_pick.value = self.own
        self._sizes()
        self.subs_check.checked = bool(vt.py(stage.doc.d.look.subs))
        self.bg_dd.items = KEYS
        self.bg_dd.selected_value = ""
        self.progress.visible = self.cut_progress.visible = False
        self.spans = {x["id"]: x for x in vt.rows(vt.VT.ed.spans(stage.doc, stage.takes))}
        lines = [(x["label"], x["id"]) for x in self.spans.values()]
        self.part_dd.items = lines + [("The whole film", "")]
        self.part_dd.selected_value = lines[0][1] if lines else ""
        self.solo_dd.items = [("Everyone, as the film shows them", "")] + [("Only %s, whole body" % c["name"].title(), c["id"]) for c in vt.cast_rows(stage.doc)]
        self.solo_dd.selected_value = self.solo_dd.items[-1][1] if len(self.solo_dd.items) == 2 else self._speaker()
        lock = " (%s)" % lifetime.badge() if lifetime.badge() else ""
        for b in (self.gif_big_button, self.alpha_button, self.png_button):
            b.text = str(b.text) + lock
        self.cut_note.text = "GIF stickers run up to %d seconds. PNG frames stop after %d pictures." % (vt.VT.GIF_MAX, vt.VT.MAX_FRAMES)
        self.alpha_ok = bool(vt.VT.alphaMime())
        if not self.alpha_ok:
            self.cut_note.text += " See-through video needs Chrome or Edge."
            self.alpha_button.enabled = False
        if not vt.VT.videoMime():
            self.video_button.enabled = False
            self.video_button.text = "This browser can't record video"

    def _speaker(self):
        """Who says the chosen line: a sticker is usually one character."""
        rows = {b["id"]: b["who"] for b in vt.beats(self.stage.doc, self.stage.takes)}
        return rows.get(self.part_dd.selected_value or "", "")

    @handle("part_dd", "change")
    def part_dd_change(self, **event_args):
        self.solo_dd.selected_value = self._speaker()

    def _sizes(self):
        a = vt.aspect(self.canvas_pick.value)
        biggest = max(w * h for w, h in a["sizes"])
        self.size_dd.items = [("%d x %d (%s)" % (w, h, "full HD" if w * h == biggest else "smaller file, quicker"), "%dx%d" % (w, h))
                              for w, h in a["sizes"]]
        self.size_dd.selected_value = "%dx%d" % tuple(a["sizes"][0])
        if a["id"] == self.own:
            self.canvas_note.text = "The picture's own canvas: %s (%s)." % (a["label"], a["use"])
        else:
            self.canvas_note.text = "%s (%s). The picture stays %s: only this export is reframed." % (a["label"], a["use"], vt.aspect(self.own)["label"])

    @handle("bg_dd", "change")
    def bg_dd_change(self, **event_args):
        key = self.bg_dd.selected_value
        self.bg_note.visible = bool(key)
        self.bg_note.text = ("Just the characters on a flat colour, with the film look and the full sound: no set, floor or title "
                             "cards. Key it out in OBS, CapCut, Premiere, DaVinci Resolve or Blender (Chroma Key) and put the "
                             "toons over any footage. Pick blue or magenta when a character is green.")

    @handle("canvas_pick", "change")
    def canvas_pick_change(self, value=None, **event_args):
        self._sizes()

    def _shape(self, on):
        """Export in the chosen canvas (on) or go back to the picture's own (off)."""
        pick = self.canvas_pick.value
        self.stage.aspectOverride = pick if on and pick != self.own else vt.NULL
        self.canvas_pick.enabled = not on

    def _say(self, text):
        self.message.text, self.message.visible = text, bool(text)

    def _busy(self, on):
        self.bg_dd.enabled = self.part_dd.enabled = self.solo_dd.enabled = not on
        for b in (self.gif_button, self.gif_big_button, self.png_button):
            b.enabled = not on
        self.alpha_button.enabled = not on and self.alpha_ok
        for b in (self.video_button, self.blender_button, self.glb_button, self.godot_button, self.srt_button, self.wav_button, self.txt_button, self.close_button):
            b.enabled = not on

    @handle("video_button", "click")
    def video_button_click(self, **event_args):
        w, h = [int(x) for x in self.size_dd.selected_value.split("x")]
        self._busy(True)
        self.progress.visible = True
        self.cancel_video_button.visible = True
        self._say("Rolling... the film plays through once while it records (%s)." % vt.fmt(self.stage.total))
        self._shape(True)
        try:
            key = self.bg_dd.selected_value or ""
            opts = {"w": w, "h": h, "subs": bool(self.subs_check.checked), "fps": 30}
            if key:
                opts["key"] = key
            r = vt.VT.ed.exportVideo(self.stage, opts, self.dom_nodes["bar"])
            name = self.name + ("-greenscreen" if key == "#00b140" else "-bluescreen" if key == "#0047bb" else "-magentascreen" if key else "")
            vt.download(r.blob, "%s.%s" % (name, r.ext))
            self._say("Done: %s.%s (%.1f MB) is in your downloads." % (name, r.ext, r.blob.size / 1e6))
        except Exception as e:
            self._say("The recording stopped: %s" % (str(e) if "cancel" not in str(e) else "cancelled."))
        finally:
            self._shape(False)
            self._busy(False)
            self.cancel_video_button.visible = False

    @handle("cancel_video_button", "click")
    def cancel_video_button_click(self, **event_args):
        vt.VT.ed.cancelExport()

    # ---------------------------------------------------------------- stickers and see-through pictures
    def _cut(self, kind, name, big=False):
        """Run one see-through export. kind: "gif", "png" or "alpha" (video)."""
        solo = self.solo_dd.selected_value or ""
        part = self.spans.get(self.part_dd.selected_value or "")
        opts = {"subs": False}
        if part:
            opts.update({"from": part["from"], "to": part["to"] + 0.25})
        if solo:
            opts["solo"] = solo
        r = 1.0 if solo else vt.aspect(self.canvas_pick.value)["r"]
        longest = {"gif": 480 if big else 240, "png": 1080, "alpha": 1080 if solo else 1280}[kind]
        w, h = (longest, longest / r) if r >= 1 else (longest * r, longest)
        opts.update(w=int(w / 2) * 2, h=int(h / 2) * 2)
        self._busy(True)
        self._shape(not solo)
        self.cut_progress.visible = self.cancel_cut_button.visible = True
        self._say("Making it, picture by picture. Keep this tab open.")
        ed = vt.VT.ed
        try:
            if kind == "gif":
                opts.update(clear=True, fps=12)
                if not big:
                    opts["credit"] = "vrtotoon"
                r = ed.runJob(vt.VT.exportGif(self.stage, ed.withBar(opts, self.dom_nodes["cut_bar"])))
                ext = "gif"
            elif kind == "png":
                r = ed.runJob(vt.VT.exportFrames(self.stage, ed.withBar(dict(opts, fps=24), self.dom_nodes["cut_bar"])))
                ext = "zip"
            else:
                r = ed.exportVideo(self.stage, dict(opts, key="clear", fps=30), self.dom_nodes["cut_bar"])
                ext = r.ext
            vt.download(r.blob, "%s-%s.%s" % (self.name, name, ext))
            size = r.blob.size / 1e6
            self._say("Done: %s-%s.%s (%.1f MB) is in your downloads.%s" % (self.name, name, ext, size,
                      " The film was longer than the limit, so only the first part is in it." if kind == "png" and r.cut else ""))
        except Exception as e:
            self._say("It stopped: %s" % (str(e) if "cancel" not in str(e) else "cancelled."))
        finally:
            self._shape(False)
            self._busy(False)
            self.cut_progress.visible = self.cancel_cut_button.visible = False

    @handle("gif_button", "click")
    def gif_button_click(self, **event_args):
        self._cut("gif", "sticker")

    @handle("gif_big_button", "click")
    def gif_big_button_click(self, **event_args):
        if lifetime.gate("The large GIF sticker"):
            self._cut("gif", "sticker-large", big=True)

    @handle("alpha_button", "click")
    def alpha_button_click(self, **event_args):
        if lifetime.gate("See-through video"):
            self._cut("alpha", "see-through")

    @handle("png_button", "click")
    def png_button_click(self, **event_args):
        if lifetime.gate("PNG frames"):
            self._cut("png", "frames")

    @handle("cancel_cut_button", "click")
    def cancel_cut_button_click(self, **event_args):
        vt.VT.ed.cancelExport()

    def _toons(self, on):
        """3D files hold the toons only: a person's own VRM model never leaves their device inside an export file."""
        return vt.VT.own.plain(self.stage, on)

    def _own_note(self, n):
        return " Your own model stays out of 3D files: its stand-in toon is in there instead." if n else ""

    @handle("blender_button", "click")
    def blender_button_click(self, **event_args):
        own = self._toons(True)
        self._busy(True)
        self._say("Baking every frame for Blender...")
        self._shape(True)
        try:
            z = vt.VT.blenderKit(self.stage, {"fps": 24})
            vt.download(z, self.name + "-blender.zip")
            self._say("Done: %s-blender.zip. Unzip it, open import_vrtotoon.py in Blender's Scripting tab and press Run Script.%s" % (self.name, self._own_note(own)))
        finally:
            self._toons(False)
            self._shape(False)
            self._busy(False)

    @handle("glb_button", "click")
    def glb_button_click(self, **event_args):
        own = self._toons(True)
        self._busy(True)
        self._shape(True)
        try:
            g = vt.VT.exportGLB(self.stage, {"fps": 24})
            vt.download(g.blob, self.name + ".glb")
            self._say("Done: %s.glb (%d frames, %d animated channels).%s" % (self.name, g.info.frames, g.info.channels, self._own_note(own)))
        finally:
            self._toons(False)
            self._shape(False)
            self._busy(False)

    @handle("godot_button", "click")
    def godot_button_click(self, **event_args):
        self._toons(True)
        self._busy(True)
        self._say("Baking every character's moves for Godot...")
        try:
            r = vt.VT.exportGodot(self.stage, {"fps": 30})
            vt.download(r.blob, self.name + "-godot.zip")
            self._say("Done: %s-godot.zip (%d characters, %d frames at 30 fps). Unzip it into your Godot project: README.txt "
                      "shows how to put the moves on your own characters." % (self.name, r.info.actors, r.info.frames))
        except Exception as e:
            self._say("The Godot export stopped: %s" % e)
        finally:
            self._toons(False)
            self._busy(False)

    @handle("srt_button", "click")
    def srt_button_click(self, **event_args):
        blob = anvil.js.new(window.Blob, [vt.VT.srt(self.stage)], {"type": "text/plain"})
        vt.download(blob, self.name + ".srt")

    @handle("wav_button", "click")
    def wav_button_click(self, **event_args):
        self._busy(True)
        try:
            buf = vt.VT.mixdown(self.stage)
            vt.download(vt.VT.wav(buf), self.name + ".wav")
        finally:
            self._busy(False)

    @handle("txt_button", "click")
    def txt_button_click(self, **event_args):
        text = vt.py(self.stage.doc.d.title) + "\n\n" + vt.script_text(self.stage.doc) + "\n"
        vt.download(anvil.js.new(window.Blob, [text], {"type": "text/plain"}), self.name + "-script.txt")

    @handle("close_button", "click")
    def close_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)
