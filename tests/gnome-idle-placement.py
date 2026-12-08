"""Opt-in local test operator for GNOME's two per-window monitor-move bindings.

The private pipe is owned by the physical HDR test. This is not a daemon, a
remote-desktop session, or a general input tool. Never open a physical input
device. Closing this process removes its four-key virtual device.
"""

import os
from pathlib import Path
import select
import socket
import struct
import subprocess
import sys
import time

import libevdev
from gi.repository import Gio, GLib


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def read_command(timeout):
    if not select.select([sys.stdin], [], [], timeout)[0]:
        raise RuntimeError("The placement request expired.")
    return sys.stdin.readline(32).strip()


def physical_seat():
    """uinput belongs to seat0. Never use a nested display's focus/idle as its witness."""
    uid = os.geteuid()
    runtime = Path(f"/run/user/{uid}")
    require(Path(os.environ["XDG_RUNTIME_DIR"]).resolve() == runtime, "Not the real user runtime.")
    display = os.environ["WAYLAND_DISPLAY"]
    require(Path(display).name == display and display.startswith("wayland-"), "Not a local display socket.")
    flags = Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION
    bus = Gio.DBusConnection.new_for_address_sync(f"unix:path={runtime}/bus", flags, None, None)
    require(bus.get_guid() == Gio.bus_get_sync(Gio.BusType.SESSION, None).get_guid(),
            "The application is not using the native user bus.")
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as peer:
        peer.settimeout(1)
        peer.connect(str(runtime / display))
        pid, peer_uid, _ = struct.unpack("3i", peer.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
    for service in ("org.gnome.Shell", "org.gnome.Mutter.IdleMonitor", "org.gnome.Mutter.DisplayConfig"):
        owner = bus.call_sync(
            "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
            "GetConnectionUnixProcessID", GLib.Variant("(s)", (service,)), None,
            Gio.DBusCallFlags.NO_AUTO_START, 1000, None,
        ).unpack()[0]
        require(peer_uid == uid and pid == owner, "Wayland and the desktop guard belong to different compositors.")
    system = Gio.DBusConnection.new_for_address_sync("unix:path=/run/dbus/system_bus_socket", flags, None, None)

    def active_session():
        return system.call_sync(
            "org.freedesktop.login1", "/org/freedesktop/login1/seat/seat0", "org.freedesktop.DBus.Properties",
            "Get", GLib.Variant("(ss)", ("org.freedesktop.login1.Seat", "ActiveSession")), None,
            Gio.DBusCallFlags.NO_AUTO_START, 1000, None,
        ).unpack()[0][1]

    session = active_session()

    def check_seat():
        require(active_session() == session, "The active physical session changed.")
        props = system.call_sync(
            "org.freedesktop.login1", session, "org.freedesktop.DBus.Properties", "GetAll",
            GLib.Variant("(s)", ("org.freedesktop.login1.Session",)), None,
            Gio.DBusCallFlags.NO_AUTO_START, 1000, None,
        ).unpack()[0]
        require(props["Active"] and not props["Remote"] and not props["LockedHint"]
                and props["Seat"][0] == "seat0" and props["User"][0] == uid and props["Type"] == "wayland",
                "The local user does not own an active unlocked Wayland seat.")

    check_seat()
    return bus, check_seat


def run():
    require(
        os.environ.get("IRODORI_TEST_WINDOW_PLACEMENT") == "gnome-idle"
        and os.environ.get("IRODORI_TEST_UI_MODE") == "foreground"
        and os.environ.get("XDG_SESSION_TYPE") == "wayland"
        and "GNOME" in os.environ.get("XDG_CURRENT_DESKTOP", "").upper().split(":")
        and os.environ.get("WAYLAND_DISPLAY")
        and os.geteuid() != 0,
        "Idle placement requires an explicitly authorized local GNOME Wayland test.",
    )
    bus, check_seat = physical_seat()

    def query(service, path, interface, method):
        return bus.call_sync(
            service, path, interface, method, None, None,
            Gio.DBusCallFlags.NO_AUTO_START, 1000, None,
        ).unpack()[0]

    def last_activity():
        check_seat()
        require(not query(
            "org.gnome.ScreenSaver", "/org/gnome/ScreenSaver",
            "org.gnome.ScreenSaver", "GetActive",
        ), "The desktop is locked; refusing placement.")
        idle = query(
            "org.gnome.Mutter.IdleMonitor", "/org/gnome/Mutter/IdleMonitor/Core",
            "org.gnome.Mutter.IdleMonitor", "GetIdletime",
        ) / 1000
        return time.monotonic() - idle

    bindings = Gio.Settings.new("org.gnome.desktop.wm.keybindings")
    focus = Gio.Settings.new("org.gnome.desktop.wm.preferences")
    keys = libevdev.EV_KEY
    arrows = {"left": keys.KEY_LEFT, "right": keys.KEY_RIGHT}

    def check_binding(direction):
        required = "<Super><Shift>" + direction.capitalize()
        require(required in bindings.get_strv("move-to-monitor-" + direction),
                "The GNOME monitor-move shortcut is not configured; no keys sent.")

    for direction in arrows:
        check_binding(direction)
    last_allowed = last_activity()
    require(time.monotonic() - last_allowed >= 10, "The desktop has not been idle for ten seconds.")

    def check_idle():
        # Millisecond idle clock sampled across a local D-Bus call.
        require(focus.get_string("focus-mode") == "click", "Pointer-following focus is not supported.")
        require(last_activity() <= last_allowed + 0.1, "Desktop activity resumed; stopping placement.")

    check_idle()
    device = libevdev.Device()
    device.name = "Irodori isolated monitor-move test"
    modifiers = [keys.KEY_LEFTMETA, keys.KEY_LEFTSHIFT]
    for key in [*modifiers, *arrows.values()]:
        device.enable(key)
    keyboard = device.create_uinput_device()
    subprocess.run(
        ["/usr/bin/udevadm", "wait", "--initialized=yes", "--timeout=3", keyboard.devnode],
        check=True, timeout=4, stdout=subprocess.DEVNULL,
    )
    check_idle()
    print("idle", flush=True)
    moves = 0
    while True:
        command = read_command(65)
        if not command or command == "close":
            return
        check_idle()
        if command == "check":
            print("idle", flush=True)
            continue
        # Initial placement, SDR rehearsal in both directions, and at most one
        # correction per physical stage (including a relocation during a modeset).
        require(command in arrows and moves < 8, "Invalid or excessive placement request.")
        check_binding(command)
        print("armed", flush=True)
        # The parent must recheck native window identity, focus and placement now.
        if read_command(2) != "move":
            return
        check_idle()
        chord = [*modifiers, arrows[command]]
        sync = libevdev.InputEvent(libevdev.EV_SYN.SYN_REPORT, 0)
        try:
            keyboard.send_events([*(libevdev.InputEvent(k, 1) for k in chord), sync])
        finally:
            keyboard.send_events([*(libevdev.InputEvent(k, 0) for k in reversed(chord)), sync])
        moves += 1
        # Allow delivery of this single chord; future unrelated activity cancels the session.
        last_allowed = time.monotonic() + 0.15
        print("sent", flush=True)


if __name__ == "__main__":
    try:
        run()
    except Exception as error:
        print("Idle placement stopped:", error, file=sys.stderr)
        sys.exit(1)
