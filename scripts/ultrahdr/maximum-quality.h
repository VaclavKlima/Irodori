// Irodori's quality-100 RGB gain-map policy for the pinned libultrahdr encoder.
#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace irodori_gain_map {

constexpr bool maximumQuality(bool rgbGainMap, int quality) {
  return rgbGainMap && quality == 100;
}

// ISO gain offsets are expressed relative to SDR white, not in nits.
constexpr float kOffset = 1.0f / 64.0f;

// Map channels share a log-gain scale, not a value or a quantization error.
// Diffuse only the gain-code rounding residual; never dither the photo itself.
inline void writeSmoothRgb(const float* gains, unsigned width, unsigned height,
                           float minGain, float maxGain, float gamma,
                           std::uint8_t* output, unsigned outputStride) {
  using RgbErrors = std::array<float, 3>;
  // One guard pixel at either end absorbs error leaving the image.
  std::vector<RgbErrors> current(width + 2), next(width + 2);
  const auto targetCode = [=](float logGain) {
    const float gain = std::clamp((logGain - minGain) / (maxGain - minGain), 0.f, 1.f);
    return 255.f * (gamma == 1.f ? gain : std::pow(gain, gamma));
  };
  const auto unityCode = static_cast<std::uint8_t>(std::floor(targetCode(0.f) + 0.5f));
  for (unsigned y = 0; y < height; ++y) {
    const int direction = (y & 1) ? -1 : 1;
    const int end = direction == 1 ? static_cast<int>(width) : -1;
    const float* row = gains + static_cast<std::size_t>(y) * width * 3;
    std::uint8_t* dest = output + static_cast<std::size_t>(y) * outputStride * 3;
    for (int x = direction == 1 ? 0 : static_cast<int>(width) - 1; x != end; x += direction) {
      const int i = x + 1;
      const float* pixel = row + 3 * x;
      for (int c = 0; c < 3; ++c) {
        const float value = targetCode(pixel[c]) + current[i][c];
        const int code = std::clamp(static_cast<int>(std::floor(value + 0.5f)), 0, 255);
        dest[3 * x + c] = static_cast<std::uint8_t>(code);

        // Serpentine Floyd–Steinberg: error crosses row boundaries, so do not quantize in stripes.
        const float error = std::clamp(value - code, -1.f, 1.f) / 16.f;
        current[i + direction][c] += 7 * error;
        next[i - direction][c] += 3 * error;
        next[i][c] += 5 * error;
        next[i + direction][c] += error;
      }
      // An unchanged RGB pixel must not acquire a tint from its neighbors.
      // Override only its stored codes, not the diffusion that follows it.
      if (pixel[0] == 0.f && pixel[1] == 0.f && pixel[2] == 0.f)
        std::fill_n(dest + 3 * x, 3, unityCode);
    }
    current.swap(next);
    std::fill(next.begin(), next.end(), RgbErrors{});
  }
}

}  // namespace irodori_gain_map
