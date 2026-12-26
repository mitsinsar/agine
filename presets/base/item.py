"""A finished weapon: a short sword with a gold guard and a red gem."""
from agine.mesh import R, T

META = {"name": "Guard's sword", "tags": ["sword", "blade", "guard"], "kind": "weapon", "weapon_type": "one_handed"}

def item(m):
    grip, metal, edge, gem = "leather_dark", "gold", "steel", "cloth_red"
    # the grip, a little thicker where the palm closes around z = 0
    m.loft([(-.085, .020, .023), (0, .024, .027), (.075, .020, .023)], grip, "item", sides=8)
    for z in (-.05, -.015, .02, .055): m.loft([(z - .006, .026, .029), (z + .006, .026, .029)], "leather", "item", sides=8)
    m.loft([(-.135, .012, .014), (-.115, .030, .033), (-.09, .028, .030), (-.075, .016, .018)], metal, "item", sides=8)
    # the guard runs along Y, like the blade: the cutting edge faces -Y
    m.block((.050, .16, .040), metal, "item", T(0, 0, .092), c=.012)
    for s in (1, -1): m.block((.056, .055, .060), metal, "item", T(0, s * .095, .098) @ R(-s * 14, "X"), c=.016, top=(.8, .7))
    m.loft([(-.036, .008, .008), (0, .019, .019), (.036, .008, .008)], gem, "item", sides=6, M=T(0, 0, .092) @ R(90, "Y"))
    # a blade with a flat middle, four sides with p=1 make a diamond
    m.loft([(.10, .017, .050), (.30, .016, .047), (.52, .015, .044), (.60, .013, .036), (.69, .003, .004)], edge, "item", sides=4, p=1.0)
    m.block((.040, .018, .34), "steel_dark", "item", T(0, 0, .28), c=.006, top=(.8, .5))
