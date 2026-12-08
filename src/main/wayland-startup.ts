import type { App } from 'electron'
import { SDR_COMPATIBILITY_SWITCH } from '../shared/desktop-identity'

type Switches = Pick<App['commandLine'], 'appendSwitch' | 'getSwitchValue' | 'hasSwitch'>
const WAYLAND_COLOR_MANAGER = 'WaylandWpColorManagerV1'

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

  if (switches.hasSwitch(SDR_COMPATIBILITY_SWITCH)) {
    switches.appendSwitch('force-color-profile', 'srgb')
    addFeatures(switches, 'disable-features', WAYLAND_COLOR_MANAGER)
  }
  // v0.3.1 shortcuts supplied this pair directly. Either switch alone is not the SDR policy.
  return (
    switches.getSwitchValue('force-color-profile') === 'srgb' &&
    switches
      .getSwitchValue('disable-features')
      .split(',')
      .some((feature) => feature.trim() === WAYLAND_COLOR_MANAGER)
  )
}
