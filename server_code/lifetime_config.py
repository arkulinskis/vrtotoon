"""What lifetime access means in THIS app (Lifetime.py is the same in every app; this file is the app's own).

    APP_NAME   shown on the offer and on the Stripe receipt
    FREE       what everyone gets (shown on the offer, so people see what they keep)
    PAID       what $34 unlocks (shown on the offer); keep each line short
    CAPS       fair-use limits for lifetime buyers per month, e.g. {"scans": 20} (check with Lifetime.within_cap)
    FREE_CAPS  the same limits for free users, e.g. {"scans": 3}
Written by tools/lifetime_rollout.py from APP_MAKER/money/lifetime/plan.json; edit freely afterwards.
"""
APP_NAME = "VRtoToon"
FREE = [
    "The studio: write, perform, direct and edit",
    "Six characters: Max, Rosie, Biscuit, Baron, Granny and Boo, plus your wardrobe",
    "Widescreen (16:9) films",
    "Video in the smaller size, Blender kit, .glb, subtitles, sound and script",
]
PAID = [
    "Full HD video export",
    "Every character in the cast",
    "The face booth (act a take's face on camera)",
    "All canvas sizes (vertical, square, cinema and more)",
]
CAPS = {}
FREE_CAPS = {}
