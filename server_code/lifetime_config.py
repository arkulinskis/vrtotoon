"""What lifetime access means in THIS app (Lifetime.py is the same in every app; this file is the app's own).

    APP_NAME   shown on the offer and on the Stripe receipt
    FREE       what everyone gets (shown on the offer, so people see what they keep)
    PAID       what the one-time price unlocks (shown on the offer); keep each line short
    PRICE      the one-time price in US dollars
    CAPS       fair-use limits for lifetime buyers per month, e.g. {"scans": 20} (check with Lifetime.within_cap)
    FREE_CAPS  the same limits for free users, e.g. {"scans": 3}
Written by tools/lifetime_rollout.py from APP_MAKER/money/lifetime/plan.json; edit freely afterwards.
"""
APP_NAME = "VRtoToon"
FREE = [
    "Acting with the mouse, a webcam or a headset, and the whole studio",
    "Video export with no watermark, green screen, Blender and Godot",
    "The live stage for streams, small GIF stickers, screening links and embeds",
]
PAID = [
    "See-through video and PNG frames for your own edits",
    "Large GIF stickers with no name on them",
    "Your own VRM characters in your films",
    "Embeds without the VRtoToon line",
]
PRICE = 19
CAPS = {}
FREE_CAPS = {}
