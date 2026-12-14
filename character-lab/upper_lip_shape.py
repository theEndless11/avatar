"""Bounded outer upper-lip corrective in identity-local landmark coordinates."""
import math


def smoothstep(low, high, value):
    amount = max(0., min(1., (value - low) / (high - low)))
    return amount * amount * (3 - 2 * amount)


def edge_lift(point, edge, border, half_width, upper_weight):
    span = border[1] - edge[1]
    if span <= 0 or half_width <= 0:
        raise ValueError('Upper-lip landmarks must define positive height and width')
    if not all(math.isfinite(value) for value in [*point, *edge, *border, half_width, upper_weight]):
        raise ValueError('Upper-lip inputs must be finite')
    height = (point[1] - edge[1]) / span
    depth = (point[2] - edge[2]) / span
    vertical = smoothstep(-.7, -.2, height) * (1 - smoothstep(.3, 1., height))
    front = smoothstep(-.65, -.15, depth)
    lateral = 1 - smoothstep(.35, .9, abs(point[0] - edge[0]) / half_width)
    trough_fill = math.exp(-((height - .23) / .2) ** 2)
    return (.0006 + .0004 * trough_fill) * vertical * front * lateral * max(0., min(1., upper_weight))
