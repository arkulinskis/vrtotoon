from anvil import *

from ._anvil_designer import DeviceRowTemplate
from ... import state, vt


class DeviceRow(DeviceRowTemplate):
    """A device on the public list. item = DeviceReports.device_list() row: only confirmed results say more than its name."""

    def __init__(self, **properties):
        super().__init__(**properties)
        it = self.item
        if not it["tested"]:
            self.state_label.text = "Not tested yet"
            self.detail.visible = False
            return
        names = {c["id"]: c["label"].lower() for c in vt.py(vt.VT.CHECKS)}
        good = [names[k] for k in names if it["tests"].get(k) == "ok"]
        bad = [names[k] for k in names if it["tests"].get(k) == "no"]
        skip = [names[k] for k in names if it["tests"].get(k) == "skip"]
        self.state_label.text = "Tested %s" % state.short_date(it["when"])
        self.state_label.role = ["badge", "badge-warn" if bad else "badge-good"]
        bits = ["Works: %s." % ", ".join(good)] if good else []
        if bad:
            bits.append("Doesn't work: %s." % ", ".join(bad))
        if skip:
            bits.append("Not seen in the test: %s." % ", ".join(skip))
        if it["fps"]:
            bits.append("%d pictures a second in %s." % (it["fps"], it["browser"] or "its browser"))
        self.detail.text = " ".join(bits)
