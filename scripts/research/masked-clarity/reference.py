#!/usr/bin/env python3
"""Independent scalar Float64 oracle for the frozen masked Clarity candidate.

Only the procedural arrays declared here are supported. This is a numerical
reference generator, never a photograph processor or production CPU fallback.
The finite six-level, alpha-weighted signed-asinh construction intentionally
shares the frozen Texture mathematical conventions, selecting bands 3 and 4.
"""

import json
import math
from pathlib import Path
import struct


POLICY = "masked-clarity-llf-residual-v1"
LEVELS = 6
SELECTED_BANDS = (3, 4)
SUPPORT_PIXELS = 128
PUBLICATION_CAP_BYTES = 5_000_000
LUMINANCE = {
    "srgb": (87098 / 409605, 175762 / 245763, 12673 / 175545),
    "rec2020": (26158966 / 99577255, 472592308 / 697040785, 8267143 / 139408157),
}


def f32(value):
    return struct.unpack("<f", struct.pack("<f", value))[0]


def validate_dimensions(width, height):
    small = 0 < width <= 33 and 0 < height <= 25
    strip = 0 < min(width, height) <= 9 and max(width, height) <= 513
    if not (small or strip) or width * height > 513 * 9:
        raise ValueError("The numeric oracle refuses non-procedural/full-frame dimensions")


def grid(width, height, values):
    if width * height != len(values):
        raise ValueError("Grid dimensions do not match its values")
    return width, height, values


def read(image, x, y):
    width, height, values = image
    return values[min(max(y, 0), height - 1) * width + min(max(x, 0), width - 1)]


def norm(pair):
    return pair[0] / pair[1] if pair[1] > 0 else 0.0


def reduce_axis(image, axis):
    width, height, _ = image
    out_width = (width + 1) // 2 if axis == 0 else width
    out_height = (height + 1) // 2 if axis == 1 else height
    values = []
    for y in range(out_height):
        for x in range(out_width):
            samples = [
                read(image, 2 * x + offset if axis == 0 else x,
                     2 * y + offset if axis == 1 else y)
                for offset in (-1, 0, 1, 2)
            ]
            # Centered arithmetic preserves a constant weighted plane exactly.
            values.append(tuple(samples[1][c] + (
                (samples[0][c] - samples[1][c])
                + 3 * (samples[2][c] - samples[1][c])
                + (samples[3][c] - samples[1][c])
            ) / 8 for c in (0, 1)))
    return grid(out_width, out_height, values)


def down(image):
    return reduce_axis(reduce_axis(image, 1), 0)


def up(image, width, height):
    # Mathematical floor and the fixed Halide phase also apply at coordinate 0.
    def horizontal(x, y):
        a = read(image, (x + 1) // 2, y)
        b = read(image, (x - 1) // 2, y)
        t = ((x % 2) * 2 + 1) / 4
        return tuple(a[c] + (b[c] - a[c]) * t for c in (0, 1))

    values = []
    for y in range(height):
        t = ((y % 2) * 2 + 1) / 4
        for x in range(width):
            a = horizontal(x, (y + 1) // 2)
            b = horizontal(x, (y - 1) // 2)
            values.append(tuple(a[c] + (b[c] - a[c]) * t for c in (0, 1)))
    return grid(width, height, values)


def pyramid(base):
    levels = [base]
    for _ in range(LEVELS - 1):
        levels.append(down(levels[-1]))
    return levels


def residual(rgba, width, height, primaries):
    """Return the selected-band residual and unchanged-domain luminance."""
    validate_dimensions(width, height)
    if primaries not in LUMINANCE or len(rgba) != width * height * 4:
        raise ValueError("Invalid primaries or RGBA dimensions")
    features, luminance = [], []
    coefficients = LUMINANCE[primaries]
    for offset in range(0, len(rgba), 4):
        red, green, blue, alpha = rgba[offset:offset + 4]
        if not all(math.isfinite(v) for v in (red, green, blue, alpha)) or not 0 <= alpha <= 1:
            raise ValueError("Expected finite RGBA with alpha in [0,1]")
        value = sum(channel * weight for channel, weight in zip(
            (red, green, blue), coefficients)) if alpha else 0.0
        feature = math.asinh(value / 0.18)
        if abs(feature) > 6:
            raise ValueError("Luminance exceeds the frozen signed-asinh domain")
        features.append((feature * alpha, alpha))
        luminance.append(value)
    source = pyramid(grid(width, height, features))
    accumulated = {j: [0.0] * len(source[j][2]) for j in SELECTED_BANDS}
    for k in range(97):
        anchor = -6 + k * 0.125
        remapped = []
        for weighted, alpha in features:
            distance = norm((weighted, alpha)) - anchor
            value = distance * math.exp(-0.5 * (distance / 0.2) ** 2)
            remapped.append((alpha * value, alpha))
        filtered = pyramid(grid(width, height, remapped))
        for j in SELECTED_BANDS:
            expanded = up(filtered[j + 1], source[j][0], source[j][1])
            for index, sample in enumerate(source[j][2]):
                interpolation = max(0.0, 1 - abs((norm(sample) + 6) / 0.125 - k))
                accumulated[j][index] += interpolation * (
                    norm(filtered[j][2][index]) - norm(expanded[2][index])
                )
    # Bands below 3 have zero delta. Reconstruct through each native pyramid
    # level, normalizing and reweighting with that source level's alpha. A direct
    # coarse-to-full resize would implement a different transparency operator.
    reconstructed = grid(source[4][0], source[4][1], [
        (value * sample[1], sample[1])
        for value, sample in zip(accumulated[4], source[4][2])
    ])
    for j in range(3, 0, -1):
        expanded = up(reconstructed, source[j][0], source[j][1])
        selected = accumulated[j] if j in accumulated else [0.0] * len(source[j][2])
        reconstructed = grid(source[j][0], source[j][1], [
            ((detail + norm(coarse)) * original[1], original[1])
            for detail, coarse, original in zip(selected, expanded[2], source[j][2])
        ])
    full = up(reconstructed, width, height)
    return [norm(value) for value in full[2]], luminance


def apply(rgba, mask, width, height, primaries, amount):
    if not isinstance(amount, int) or isinstance(amount, bool) or not -100 <= amount <= 100:
        raise ValueError("Expected a signed integer amount from -100 to 100")
    if len(mask) != width * height or any(
            not math.isfinite(v) or not 0 <= v <= 1 for v in mask):
        raise ValueError("Expected matching coverage in [0,1]")
    delta, luminance = residual(rgba, width, height, primaries)
    output = list(rgba)
    for index, (coverage, y, value) in enumerate(zip(mask, luminance, delta)):
        offset = 4 * index
        if amount == 0 or coverage == 0 or rgba[offset + 3] == 0:
            continue
        d = amount / 100 * value
        change = 2 * y * math.sinh(d / 2) ** 2 + math.hypot(y, 0.18) * math.sinh(d)
        for channel in range(3):
            output[offset + channel] += coverage * change
    return output, delta


def make_case(name, width, height, pixel, amounts=(25,), primaries="srgb", mask=None):
    validate_dimensions(width, height)
    rgba = [f32(v) for y in range(height) for x in range(width) for v in pixel(x, y)]
    coverage = [f32(mask(x, y) if mask else 1) for y in range(height) for x in range(width)]
    current, final64, delta = rgba, rgba, []
    for amount in amounts:
        final64, delta = apply(current, coverage, width, height, primaries, amount)
        current = [f32(v) for v in final64]
    exact = [i for i in range(len(rgba)) if i % 4 == 3 or amounts == (0,)
             or coverage[i // 4] == 0 or rgba[(i // 4) * 4 + 3] == 0]
    if name == "constant-exact":
        exact = list(range(len(rgba)))
    if any(current[index] != rgba[index] for index in exact):
        raise AssertionError("An exact bypass/alpha/hidden-source invariant changed")
    probes = sorted({0, width - 1, width * (height // 2) + width // 2,
                     width * (height - 1), width * height - 1})
    return {
        "id": name, "width": width, "height": height, "primaries": primaries,
        "rgba": rgba, "mask": coverage, "passes": list(amounts),
        "expected": current,
        "float64Probes": [
            {"pixel": i, "rgba": final64[4 * i:4 * i + 4]} for i in probes
        ],
        "descriptive": {
            "fullDeltaRms": math.sqrt(sum(v * v for v in delta) / len(delta)),
            "fullDeltaMaxAbs": max(map(abs, delta)),
            "exactSourceWordIndices": exact,
        },
    }


def gray(value):
    return value, value, value, 1


def central_strip_indices(case):
    if max(case["width"], case["height"]) != 513 or min(case["width"], case["height"]) != 1:
        raise ValueError("Response statistics require the frozen 513-pixel strip")
    # [128,384) has exactly 256 samples, complete periods 2/4/8/16/32, and
    # excludes at least the complete 128-pixel support at both source edges.
    return list(range(128, 384))


def response_stats(case):
    coefficients = LUMINANCE[case["primaries"]]
    indices = central_strip_indices(case)

    def samples(values, feature):
        result = []
        for index in indices:
            y = sum(values[4 * index + c] * coefficients[c] for c in range(3))
            result.append(math.asinh(y / 0.18) if feature else y)
        return result

    def rms(values):
        mean = sum(values) / len(values)
        return math.sqrt(sum((v - mean) ** 2 for v in values) / len(values))

    for feature, key in ((False, "luminanceRmsGain"), (True, "featureRmsGain")):
        original = samples(case["rgba"], feature)
        output = samples(case["expected"], feature)
        case["descriptive"][key] = rms(output) / rms(original)
    case["descriptive"]["responseSampleIndices"] = indices


def fixtures():
    detail = lambda x, y: gray(0.4 + 0.04 * math.cos(x * math.pi / 8)
                              + 0.02 * math.sin(y * math.pi / 4))
    feather = lambda x, y: (0, 0.25, 0.5, 1)[(x + 2 * y) % 4]
    cases = [
        make_case("identity-zero", 7, 5, detail, (0,), mask=feather),
        make_case("constant-exact", 7, 5, lambda x, y: gray(0.375), (100,), mask=feather),
        make_case("mask-zero", 7, 5, detail, mask=lambda x, y: 0),
        make_case("odd-smooth-positive", 33, 9, lambda x, y: gray(0.2 + x / 80 + y / 160)),
        make_case("even-chromatic-negative", 32, 8, lambda x, y: (
            0.2 + x / 70, 0.5 + 0.06 * math.cos(x * math.pi / 8),
            0.1 + y / 60, 1), (-25,), "rec2020"),
        make_case("signed-hdr-partial", 33, 9, lambda x, y: gray(
            (-2, -0.01, 0, 0.18, 1, 4, 16, 0.5, -0.5)[x % 9]),
                  (-25,), "rec2020", feather),
        make_case("alpha-hidden-partial", 33, 9, lambda x, y: (
            (9999, -8888, 7777, 0) if (x + y) % 4 == 0 else
            (*detail(x, y)[:3], (0.125, 0.5, 1)[(x + y) % 3])), mask=feather),
        make_case("alpha-hidden-long-horizontal", 513, 9, lambda x, y: (
            (9999, -8888, 7777, 0) if (x + 3 * y) % 11 == 0 else
            (*detail(x, y)[:3], (0.125, 0.5, 1)[(x + y) % 3])), mask=feather),
        make_case("alpha-hidden-long-vertical", 9, 513, lambda x, y: (
            (9999, -8888, 7777, 0) if (y + 3 * x) % 11 == 0 else
            (*detail(y, x)[:3], (0.125, 0.5, 1)[(x + y) % 3])),
                  (-25,), "rec2020", feather),
        make_case("full-negative", 33, 9, detail, (-100,)),
        make_case("full-positive", 33, 9, detail, (100,)),
        make_case("overlap-positive-negative", 33, 9, detail, (25, -25), mask=feather),
        make_case("overlap-negative-positive", 33, 9, detail, (-25, 25), mask=feather),
    ]
    for axis in ("horizontal", "vertical"):
        width, height = (513, 1) if axis == "horizontal" else (1, 513)
        position = (lambda x, y: x) if axis == "horizontal" else (lambda x, y: y)
        for period in (2, 4, 8, 16, 32):
            for amount in (-25, 25):
                case = make_case(
                    f"period-{period}-{axis}-{'negative' if amount < 0 else 'positive'}",
                    width, height,
                    lambda x, y, p=period, pos=position: gray(
                        0.5 + 0.04 * math.cos(2 * math.pi * pos(x, y) / p)),
                    (amount,),
                )
                case["descriptive"]["sourcePeriodPixels"] = period
                case["descriptive"]["axis"] = axis
                response_stats(case)
                cases.append(case)
        noise = make_case(
            "flat-noise-" + axis, width, height,
            lambda x, y, pos=position: gray(0.5 + (
                ((pos(x, y) * 17 + pos(x, y) ** 2 * 7) % 31) - 15) / 15000),
        )
        noise["descriptive"]["axis"] = axis
        response_stats(noise)
        cases.append(noise)
        for amount in (-100, 100):
            step = make_case(
                f"step-stress-{axis}-{'negative' if amount < 0 else 'positive'}",
                width, height,
                lambda x, y, pos=position: gray(0.05 if pos(x, y) < 256 else 2),
                (amount,), "rec2020",
            )
            low, high = 0.05, 2.0
            values = step["expected"][::4]
            step["descriptive"].update({
                "axis": axis,
                "stepRange": [low, high],
                "normalizedOvershoot": max(0.0, low - min(values), max(values) - high) / (high - low),
            })
            cases.append(step)
        impulse = make_case(
            "support-impulse-" + axis, width, height,
            lambda x, y, pos=position: gray(0.51 if pos(x, y) == 256 else 0.5),
        )
        outside = [i for i in range(513) if abs(i - 256) > SUPPORT_PIXELS]
        impulse["descriptive"].update({
            "axis": axis,
            "impulsePixel": 256,
            "supportPixels": SUPPORT_PIXELS,
            "outsideSupportMaxChange": max(
                abs(impulse["expected"][4 * i + c] - impulse["rgba"][4 * i + c])
                for i in outside for c in range(3)
            ),
        })
        cases.append(impulse)
    return cases


def result():
    return {
        "version": 1, "policy": POLICY,
        "provenance": {
            "generator": "scripts/research/masked-clarity/reference.py",
            "arithmetic": "Independent Python scalar float64; inputs/masks and each pass output rounded to IEEE float32",
            "scope": "Declared bounded procedural arrays only; no photograph/full-frame CPU processing",
            "sources": [
                "https://github.com/halide/Halide/blob/main/apps/local_laplacian/local_laplacian_generator.cpp",
                "https://people.csail.mit.edu/sparis/publi/2011/siggraph/",
                "https://imagine.enpc.fr/~aubrym/projects/llf/index.html",
            ],
            "adaptations": "J6 finite-level clamp, alpha-weighted signed asinh luminance, 97 anchors, bands 3/4 only, normalized/reweighted reconstruction at every level, one mask blend after nonlinear reconstruction",
            "luminanceCoefficients": LUMINANCE,
        },
        "tolerance": {"absolute": 2e-6, "relative": 2e-5,
                      "exact": "amount0/mask0/alpha0 source words and every alpha word"},
        "gates": {
            "responseWindow": "513-pixel strips, indices [128,384), 256 complete-period samples",
            "mediumPeriodsPixels": [16, 32],
            "mediumPositiveMinimumGain": 1.02,
            "mediumNegativeMaximumGain": 0.98,
            "finePeriodsPixels": [2, 4, 8],
            "fineGainRange": [0.95, 1.05],
            "flatNoisePositiveMaximumGain": 1.1,
            "stepStressMaximumNormalizedOvershoot": 0.05,
            "supportPixels": SUPPORT_PIXELS,
            "gains": "signed-asinh feature RMS relative to source over the declared central window",
        },
        "cases": fixtures(),
    }


if __name__ == "__main__":
    reference = result()
    target = Path(__file__).resolve().parents[3] / "assets/tests/references/masked-clarity/reference.json"
    encoded = json.dumps(reference, separators=(",", ":"), allow_nan=False) + "\n"
    if len(encoded.encode()) >= PUBLICATION_CAP_BYTES:
        raise ValueError(f"Synthetic reference exceeds its bounded publication cap: {len(encoded.encode())}")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(encoded)
    print(f"Wrote {len(reference['cases'])} procedural cases, {len(encoded.encode())} bytes: {target}")
