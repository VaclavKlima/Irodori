#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// Synchronous one-shot worker ABI. Rust validates dimensions, owns the
// buffers, and assembles the HEIF container. No filenames cross this ABI.
enum { CAN_READ = 1, CAN_WRITE = 2 };
int system_capabilities(void);
// Item 0 selects the primary, otherwise the validated gain-map item.
// The output is top-down RGBA8, in the primary's own space for HDR inputs.
bool system_decode(const uint8_t *input, size_t len, uint32_t item,
                   int width, int height, int edge, bool display, uint8_t *rgba);
bool system_encode(const uint8_t *rgb, int width, int height, int quality, void *output);
bool append_encoded(void *output, const void *data, size_t len);
