a finished car with four wheels and two doors that open.
---
## Vehicles

- META needs `"wheels"`: how many wheels it stands on and rolls with, 4 for a car, 2 for a cart or a motorbike, 0 for a boat, a sledge or a spaceship. A spare wheel or a steering wheel does not count.
- A car is 3.6 to 4.6 m long, 1.7 to 1.9 m wide and 1.4 to 1.7 m high, a truck 6 to 9 m long, a cart 2 to 3 m, a rowing boat 3 to 4 m. It drives to -Y, so it is long along Y and narrow along X. Games like cars a little short and high, with large wheels.
- Every wheel is a part of its own: `with m.part("wheel_front_left", at=(.8, -1.1, .34), move="roll")`. `at` is the middle of the wheel, and its height is the radius, so that the wheel touches z = 0. Draw it around (0, 0, 0) with lofts turned by `R(90, "Y")`, at least 10 sides, the same distance from the axle all around. The app turns it about X and works out the speed.
- Left is +X. Names: `wheel_front_left`, `wheel_rear_right`; `wheel_left` and `wheel_right` for two beside each other, `wheel_front` and `wheel_rear` for two in a row.
- What does not look the same all around, such as spokes or bolts, goes on the outside of the wheel: that shows that it turns.
- Leave room for the wheels. Build the body from pieces around them, with an arch over each, and hold them with an axle that belongs to the body. Glass is a dark blue or near-black body inside posts and a roof.
- What stands on the floor is the wheels. Without wheels it is the hull or the feet.
- Put a propeller or rotor in a part with `"spin"`, a flag or sail in one with `"sway"`, a turret in one with `"aim"`. Doors open when they are part of the wish or of what the thing is for.
- A seat, a steering wheel or handlebars show where the driver goes.
