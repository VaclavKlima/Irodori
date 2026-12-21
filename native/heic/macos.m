#import <CoreImage/CoreImage.h>
#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>
#include "system.h"

int system_capabilities(void) {
    @autoreleasepool {
        NSArray *readers = CFBridgingRelease(CGImageSourceCopyTypeIdentifiers());
        NSArray *writers = CFBridgingRelease(CGImageDestinationCopyTypeIdentifiers());
        return ([readers containsObject:@"public.heic"] ? CAN_READ : 0) |
               ([writers containsObject:@"public.heic"] ? CAN_WRITE : 0);
    }
}

bool system_decode(const uint8_t *input, size_t len, uint32_t item,
                   int width, int height, int edge, bool display, uint8_t *rgba) {
    @autoreleasepool {
        NSData *bytes = [NSData dataWithBytesNoCopy:(void *)input length:len freeWhenDone:NO];
        if (item) {
            // Core Image selects the ISO auxiliary before Apple's legacy one.
            // Gain values are data, not colors. Never ask the OS to tone-map them.
            CIImage *map = [CIImage imageWithData:bytes options:@{
                kCIImageAuxiliaryHDRGainMap: @YES, kCIImageApplyOrientationProperty: @YES
            }];
            if (!map || !CGRectEqualToRect(map.extent, CGRectMake(0, 0, width, height))) return false;
            CIContext *context = [CIContext contextWithOptions:@{
                kCIContextWorkingColorSpace: [NSNull null], kCIContextUseSoftwareRenderer: @YES
            }];
            if (!context) return false;
            [context render:map toBitmap:rgba rowBytes:width * 4 bounds:map.extent
                     format:kCIFormatRGBA8 colorSpace:nil];
            return true;
        }

        CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)bytes, NULL);
        if (!source) return false;
        NSDictionary *options = @{
            (__bridge NSString *)kCGImageSourceDecodeRequest: (__bridge NSString *)kCGImageSourceDecodeToSDR,
            (__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
            (__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform: @YES,
            (__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize: @(MAX(width, height))
        };
        // Always derive from the indicated primary, never the first item or a
        // camera thumbnail. At full size only the orientation transform applies.
        size_t index = CGImageSourceGetPrimaryImageIndex(source);
        CGImageRef image = CGImageSourceCreateThumbnailAtIndex(
            source, index, (__bridge CFDictionaryRef)options);
        CFRelease(source);
        if (!image) return false;
        bool matches = labs((long)CGImageGetWidth(image) - width) <= (edge ? 1 : 0) &&
                       labs((long)CGImageGetHeight(image) - height) <= (edge ? 1 : 0);
        CGColorSpaceRef space = display ? CGColorSpaceCreateWithName(kCGColorSpaceSRGB)
                                        : CGColorSpaceRetain(CGImageGetColorSpace(image));
        CGContextRef context = matches && space ? CGBitmapContextCreate(
            rgba, width, height, 8, width * 4, space,
            kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big) : NULL;
        if (context) {
            CGContextDrawImage(context, CGRectMake(0, 0, width, height), image);
            CGContextRelease(context);
            // The worker contract is straight RGBA.
            for (size_t i = 0; i < (size_t)width * height * 4; i += 4) {
                unsigned a = rgba[i + 3];
                if (a && a < 255)
                    for (int c = 0; c < 3; c++)
                        rgba[i + c] = MIN(255u, (rgba[i + c] * 255u + a / 2) / a);
            }
        }
        CGColorSpaceRelease(space);
        CGImageRelease(image);
        return context != NULL;
    }
}

bool system_encode(const uint8_t *rgb, int width, int height, int quality, void *output) {
    @autoreleasepool {
        CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        CGDataProviderRef data = CGDataProviderCreateWithData(NULL, rgb, (size_t)width * height * 3, NULL);
        CGImageRef image = CGImageCreate(width, height, 8, 24, width * 3, space,
            (CGBitmapInfo)kCGImageAlphaNone, data, NULL, false, kCGRenderingIntentDefault);
        CGDataProviderRelease(data);
        CGColorSpaceRelease(space);
        if (!image) return false;
        NSMutableData *encoded = [NSMutableData data];
        CGImageDestinationRef dest = CGImageDestinationCreateWithData(
            (__bridge CFMutableDataRef)encoded, CFSTR("public.heic"), 1, NULL);
        bool ok = false;
        if (dest) {
            CGImageDestinationAddImage(dest, image, (__bridge CFDictionaryRef)@{
                (__bridge NSString *)kCGImageDestinationLossyCompressionQuality: @(quality / 100.0)
            });
            ok = CGImageDestinationFinalize(dest) && append_encoded(output, encoded.bytes, encoded.length);
            CFRelease(dest);
        }
        CGImageRelease(image);
        return ok;
    }
}
