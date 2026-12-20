#include "system.h"
#include <libheif/heif.h>
#include <stdlib.h>
#include <string.h>

int system_capabilities(void) {
    // Load the distribution's plugin directory, not sharp's private libvips.
    if (heif_get_version_number() < 0x01140000) return 0; // 1.20 security limits
    if (heif_init(NULL).code != heif_error_Ok) return 0;
    atexit(heif_deinit);
    return (heif_have_decoder_for_format(heif_compression_HEVC) ? CAN_READ : 0) |
           (heif_have_encoder_for_format(heif_compression_HEVC) ? CAN_WRITE : 0);
}

#define CHECK(call) do { if ((call).code != heif_error_Ok) goto done; } while (0)

bool system_decode(const uint8_t *input, size_t len, uint32_t item,
                   int width, int height, int edge, bool display, uint8_t *rgba) {
    (void)display; // libheif leaves RGB in the file's color space.
    bool ok = false;
    heif_context *context = heif_context_alloc();
    heif_image_handle *handle = NULL;
    heif_image *image = NULL;
    if (!context) return false;
    heif_security_limits *limits = heif_context_get_security_limits(context);
    if (!limits || limits->version < 2) goto done;
    const uint64_t max_pixels = (512ULL << 20) / (edge ? 4 : 16);
    if (!limits->max_image_size_pixels || limits->max_image_size_pixels > max_pixels)
        limits->max_image_size_pixels = max_pixels;
    if (!limits->max_total_memory || limits->max_total_memory > (2ULL << 30))
        limits->max_total_memory = 2ULL << 30;
    heif_context_set_max_decoding_threads(context, 1);
    CHECK(heif_context_read_from_memory_without_copy(context, input, len, NULL));
    if (item) CHECK(heif_context_get_image_handle(context, item, &handle));
    else CHECK(heif_context_get_primary_image_handle(context, &handle));
    CHECK(heif_decode_image(handle, &image, heif_colorspace_RGB, heif_chroma_interleaved_RGBA, NULL));
    int w = heif_image_get_primary_width(image), h = heif_image_get_primary_height(image);
    if (w != width || h != height) {
        if (!edge || w < width || h < height) goto done;
        heif_image *scaled = NULL;
        CHECK(heif_image_scale_image(image, &scaled, width, height, NULL));
        heif_image_release(image);
        image = scaled;
    }
    size_t stride = 0;
    const uint8_t *plane = heif_image_get_plane_readonly2(image, heif_channel_interleaved, &stride);
    if (!plane || stride < (size_t)width * 4 || heif_image_get_primary_width(image) != width ||
        heif_image_get_primary_height(image) != height) goto done;
    for (int y = 0; y < height; y++)
        memcpy(rgba + (size_t)y * width * 4, plane + (size_t)y * stride, width * 4);
    ok = true;
done:
    if (image) heif_image_release(image);
    if (handle) heif_image_handle_release(handle);
    heif_context_free(context);
    return ok;
}

static heif_error write_bytes(heif_context *ctx, const void *bytes, size_t size, void *output) {
    (void)ctx;
    if (append_encoded(output, bytes, size))
        return (heif_error){heif_error_Ok, heif_suberror_Unspecified, "OK"};
    return (heif_error){heif_error_Encoding_error, heif_suberror_Unspecified, "HEIC output too large"};
}

bool system_encode(const uint8_t *rgb, int width, int height, int quality, void *output) {
    bool ok = false;
    heif_context *context = heif_context_alloc();
    heif_encoder *encoder = NULL;
    heif_image *image = NULL;
    heif_color_profile_nclx *profile = heif_nclx_color_profile_alloc();
    heif_encoding_options *options = heif_encoding_options_alloc();
    if (!context || !profile || !options) goto done;
    CHECK(heif_context_get_encoder_for_format(context, heif_compression_HEVC, &encoder));
    CHECK(heif_encoder_set_lossy_quality(encoder, quality));
    CHECK(heif_image_create(width, height, heif_colorspace_RGB, heif_chroma_interleaved_RGB, &image));
    CHECK(heif_image_add_plane(image, heif_channel_interleaved, width, height, 8));
    size_t stride = 0;
    uint8_t *plane = heif_image_get_plane2(image, heif_channel_interleaved, &stride);
    if (!plane || stride < (size_t)width * 3) goto done;
    for (int y = 0; y < height; y++)
        memcpy(plane + (size_t)y * stride, rgb + (size_t)y * width * 3, width * 3);
    // Match the HEIF muxer's full-range BT.601/sRGB conversion.
    profile->color_primaries = 1;
    profile->transfer_characteristics = 13;
    profile->matrix_coefficients = 6;
    profile->full_range_flag = 1;
    options->output_nclx_profile = profile;
    CHECK(heif_image_set_nclx_color_profile(image, profile));
    CHECK(heif_context_encode_image(context, image, encoder, options, NULL));
    heif_writer writer = {1, write_bytes};
    CHECK(heif_context_write(context, &writer, output));
    ok = true;
done:
    if (options) heif_encoding_options_free(options);
    if (profile) heif_nclx_color_profile_free(profile);
    if (image) heif_image_release(image);
    if (encoder) heif_encoder_release(encoder);
    if (context) heif_context_free(context);
    return ok;
}
