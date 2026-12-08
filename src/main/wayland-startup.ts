import type { App } from 'electron'
import { SDR_COMPATIBILITY_SWITCH } from '../shared/desktop-identity'

type Switches = Pick<App['commandLine'], 'appendSwitch' | 'getSwitchValue' | 'hasSwitch'>

function addFeatures(
  switches: Switches,
  key: 'enable-features' | 'disable-features',
  ...features: string[]
) {
  const existing = switches.getSwitchValue(key).split(',').filter(Boolean)
  switches.appendSwitch(key, [...new Set([...existing, ...features])].join(','))
}

/** Configure the whole window before Chromium starts. Photo preview preferences are independent. */
export function configureWaylandGraphics(
  switches: Switches,
  platform: NodeJS.Platform,
  waylandDisplay: string | undefined,
): boolean {
  if (platform !== 'linux' || !waylandDisplay) return false
  switches.appendSwitch('ozone-platform', 'wayland')
  // Share ANGLE's Vulkan device with the compositor in both launch modes.
  addFeatures(switches, 'enable-features', 'Vulkan', 'DefaultANGLEVulkan', 'VulkanFromANGLE')
  switches.appendSwitch('enable-unsafe-webgpu')

  if (!switches.hasSwitch(SDR_COMPATIBILITY_SWITCH)) return false
  // Forcing sRGB alone still lets Electron tag the Wayland surface.
  switches.appendSwitch('force-color-profile', 'srgb')
  addFeatures(switches, 'disable-features', 'WaylandWpColorManagerV1')
  return true
}
