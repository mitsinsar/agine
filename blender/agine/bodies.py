"""The bodies a character can have, and what the rest of the app needs to know about each."""
from types import SimpleNamespace as Body
from . import motion, quadruped, rig

BODIES = {
    "humanoid": Body(ranges=rig.RANGES, measure=rig.measure, skeleton=rig.skeleton, clips=motion.CLIPS, animate=motion.animate,
                     ends={"left foot": ("foot.L", "shin.L"), "right foot": ("foot.R", "shin.R")}),
    "quadruped": Body(ranges=quadruped.RANGES, measure=quadruped.measure, skeleton=quadruped.skeleton, clips=quadruped.CLIPS, animate=quadruped.animate,
                      ends={"left front foot": ("hand.L", "forearm.L"), "right front foot": ("hand.R", "forearm.R"), "left back foot": ("foot.L", "shin.L"), "right back foot": ("foot.R", "shin.R")}),
}
ATTACK_FRAMES = {"attack_one_handed": (0, 14, 18, 21), "attack_heavy": (0, 22, 27, 30), "attack_bow": (0, 12, 34, 41), "attack_unarmed": (0, 8, 12, 17), "attack_bite": (0, 9, 14, 20)}

def of(meta): return BODIES[meta.get("body") or "humanoid"]
def attack_of(meta): return "attack_bite" if meta.get("body") == "quadruped" else motion.ATTACK_FOR[meta["weapon_type"]]
