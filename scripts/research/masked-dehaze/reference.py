#!/usr/bin/env python3
"""Generate frozen procedural Dehaze references with scalar Float64 arithmetic.

The only inputs are the small arrays below. The oracle has no photograph decoder,
production imports, or alternate rendering backend.
"""

import json
import math
import struct


POLICY = "masked-dehaze-dark-channel-v1"
LUMINANCE = {
    "srgb": (0.2126390058715103, 0.715168678767756, 0.0721923153607337),
    "rec2020": (0.2627002120112671, 0.6779980715188708, 0.059301716469862),
}


def f32(value):
    return struct.unpack("<f", struct.pack("<f", value))[0]


def clamp(value, low, high):
    return min(max(value, low), high)


def dot(left, right):
    return sum(a * b for a, b in zip(left, right))


def read(grid, x, y):
    return grid[clamp(y, 0, len(grid) - 1)][clamp(x, 0, len(grid[0]) - 1)]


def window(grid, x, y, radius):
    return [
        read(grid, x + dx, y + dy)
        for dy in range(-radius, radius + 1)
        for dx in range(-radius, radius + 1)
    ]


def map_grid(grid, transform):
    return [
        [transform(x, y) for x in range(len(grid[0]))]
        for y in range(len(grid))
    ]


def spatial_mean(values):
    return sum(values) / len(values)


def coarse_rgb(pixels):
    def average_cell(x, y):
        samples = [
            pixel[:3]
            for dy in range(4)
            for dx in range(4)
            if (pixel := read(pixels, 4 * x + dx, 4 * y + dy))[3] != 0
        ]
        if not samples:
            return (0.0, 0.0, 0.0)
        return tuple(spatial_mean(channel) for channel in zip(*samples))

    return [
        [average_cell(x, y) for x in range((len(pixels[0]) + 3) // 4)]
        for y in range((len(pixels) + 3) // 4)
    ]


def positive_luma(rgb, weights):
    return dot([max(channel, 0.0) for channel in rgb], weights)


def atmospheric_light(coarse, weights):
    dark = [[max(0.0, min(rgb)) for rgb in row] for row in coarse]
    candidates = [
        (min(window(dark, x, y, 7)), positive_luma(rgb, weights), -y, -x, rgb)
        for y, row in enumerate(coarse)
        for x, rgb in enumerate(row)
    ]
    airlight = max(candidates)[-1]
    if not all(math.isfinite(channel) and channel > 0 for channel in airlight):
        raise ValueError("Invalid atmospheric light")
    return airlight


def guided_coefficients(coarse, airlight, weights):
    normalized_dark = [
        [min(max(channel, 0.0) / light for channel, light in zip(rgb, airlight))
         for rgb in row]
        for row in coarse
    ]
    transmission = map_grid(coarse, lambda x, y: (
        1.0 - 0.95 * clamp(min(window(normalized_dark, x, y, 7)), 0.0, 1.0)
    ))
    airlight_luma = dot(airlight, weights)
    guide = [[positive_luma(rgb, weights) / airlight_luma for rgb in row] for row in coarse]

    def fit_at(x, y):
        source = window(guide, x, y, 8)
        target = window(transmission, x, y, 8)
        mean_source = spatial_mean(source)
        mean_target = spatial_mean(target)
        centered = [value - mean_source for value in source]
        variance = spatial_mean([value * value for value in centered])
        covariance = spatial_mean([
            value * (sample - mean_target)
            for value, sample in zip(centered, target)
        ])
        slope = covariance / (variance + 0.001)
        return (slope, mean_target - slope * mean_source)

    fit = map_grid(coarse, fit_at)
    return map_grid(fit, lambda x, y: tuple(
        spatial_mean(channel) for channel in zip(*window(fit, x, y, 8))
    ))


def interpolate_coefficients(coefficients, x, y):
    center_x = (x + 0.5) / 4 - 0.5
    center_y = (y + 0.5) / 4 - 0.5
    left = math.floor(center_x)
    top = math.floor(center_y)
    phase_x = center_x - left
    phase_y = center_y - top
    taps = [
        ((1 - phase_x) * (1 - phase_y), read(coefficients, left, top)),
        (phase_x * (1 - phase_y), read(coefficients, left + 1, top)),
        ((1 - phase_x) * phase_y, read(coefficients, left, top + 1)),
        (phase_x * phase_y, read(coefficients, left + 1, top + 1)),
    ]
    return tuple(sum(weight * values[index] for weight, values in taps) for index in (0, 1))


def apply(pixels, coverage, weights, airlight, coefficients, amount):
    strength = amount / 100
    result = []
    for y, row in enumerate(pixels):
        for x, pixel in enumerate(row):
            mask = coverage[y][x]
            if amount == 0 or mask == 0 or pixel[3] == 0:
                result.extend(pixel)
                continue
            if amount < 0:
                result.extend(
                    source + mask * 0.35 * abs(strength) * (light - source)
                    for source, light in zip(pixel[:3], airlight)
                )
            else:
                slope, intercept = interpolate_coefficients(coefficients, x, y)
                guide = positive_luma(pixel[:3], weights) / dot(airlight, weights)
                transmission = clamp(slope * guide + intercept, 0.5, 1.0)
                result.extend(
                    source + mask * strength * (source - light) * (1 / transmission - 1)
                    for source, light in zip(pixel[:3], airlight)
                )
            result.append(pixel[3])
    return result


def make_case(identifier, width, height, primaries, pixel, mask):
    weights = LUMINANCE[primaries]
    pixels = [[tuple(map(f32, pixel(x, y))) for x in range(width)] for y in range(height)]
    coverage = [[f32(mask(x, y)) for x in range(width)] for y in range(height)]
    coarse = coarse_rgb(pixels)
    airlight = atmospheric_light(coarse, weights)
    coefficients = guided_coefficients(coarse, airlight, weights)
    return {
        "id": identifier,
        "width": width,
        "height": height,
        "primaries": primaries,
        "input": [channel for row in pixels for sample in row for channel in sample],
        "coverage": [value for row in coverage for value in row],
        "airlight": airlight,
        "probes": [
            {"amount": amount, "expected": apply(
                pixels, coverage, weights, airlight, coefficients, amount
            )}
            for amount in (-100, -25, 0, 25, 100)
        ],
    }


def constant_grid_pixel(x, y):
    # Every 4x4 average is exactly RGB (.75,.75,.75) while native pixels differ.
    return (0.25, 0.5, 2.0, 1.0) if (x + y) % 2 == 0 else (1.25, 1.0, -0.5, 1.0)


def edge_pixel(x, y):
    if x < 4 and y < 4:
        return (8.0, -0.0, 4.0, -0.0)
    variation = ((x + 2 * y) % 4) / 128
    if x < 29 + y // 3:
        return (-0.125 + variation, 0.25 + variation, 0.125, 0.5 if y % 3 == 0 else 1.0)
    if x % 9 == 0 and y % 3 == 0:
        return (1.75, 0.875, 0.5, 1.0)
    return (0.875 + variation, 0.875, 0.75 + variation, 1.0)


def edge_mask(x, y):
    if x < 4 and y < 4:
        return 1.0
    if x < 4 or y >= 11:
        return 0.0
    return (0.25, 0.5, 0.75, 1.0)[(x + y // 2) % 4]


def check_closed_form(case):
    # Known constant coarse airlight and transmission: .75 RGB and t = .5.
    assert tuple(case["airlight"]) == (0.75, 0.75, 0.75)
    for probe in case["probes"]:
        amount = probe["amount"]
        strength = amount / 100
        for i, mask in enumerate(case["coverage"]):
            original = case["input"][4 * i:4 * i + 4]
            result = probe["expected"][4 * i:4 * i + 4]
            scale = strength if amount >= 0 else 0.35 * strength
            check = [channel + mask * scale * (channel - 0.75) for channel in original[:3]]
            assert all(abs(actual - expected) < 1e-12 for actual, expected in
                       zip(result[:3], check))
            assert result[3] == original[3]


def main():
    constant = make_case("constant-coarse-srgb", 8, 8, "srgb", constant_grid_pixel,
                         lambda x, y: (0.0, 0.25, 0.5, 1.0)[(x + y) % 4])
    check_closed_form(constant)
    cases = [
        constant,
        make_case("partial-cells-edge-and-alpha-rec2020", 69, 13, "rec2020",
                  edge_pixel, edge_mask),
        make_case("airlight-luminance-tie-srgb", 12, 1, "srgb",
                  lambda x, _y: ((0.5, 0.5, 0.25, 1.0),
                                (0.25, 0.75, 0.375, 1.0),
                                (0.75, 0.25, 0.5, 1.0))[x // 4],
                  lambda x, _y: 1.0 if x % 2 == 0 else -0.0),
    ]
    assert tuple(cases[-1]["airlight"]) == (0.25, 0.75, 0.375)
    print(json.dumps({
        "version": 1,
        "policy": POLICY,
        "tolerance": {"absolute": 0.000002, "relative": 0.00002, "airlightAbsolute": 0.000002},
        "cases": cases,
    }, separators=(",", ":"), allow_nan=False))


if __name__ == "__main__":
    main()
