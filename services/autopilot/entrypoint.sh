#!/bin/sh
set -e
mkdir -p /app/data/reports /app/data/evidence /app/data/uploads

# Virtual display so Chromium runs headed (sites score headless browsers as bots).
if [ "${BROWSER_HEADLESS:-0}" != "1" ]; then
    rm -f /tmp/.X99-lock
    Xvfb :99 -screen 0 1366x900x24 -nolisten tcp >/dev/null 2>&1 &
    export DISPLAY=:99
else
    unset DISPLAY
fi

# A stale lock from a crashed browser blocks the persistent profile.
rm -f /app/data/browser-profile/SingletonLock /app/data/browser-profile/SingletonSocket /app/data/browser-profile/SingletonCookie

exec python /app/autopilot/main.py
