"""Opens the Streamlit app in a headless browser, so that Streamlit Community Cloud counts a visit.

Community Cloud puts an app to sleep after 12 hours without traffic, and a plain HTTP request is not a visit: the
app only counts a browser session. If the app is asleep anyway (a delayed or skipped scheduled run), the script
clicks the wake-up button and waits until the app runs again. Exits with 1 if the app does not come up.

Usage:  python3 .github/scripts/keep_awake.py https://<your-app>.streamlit.app
Needs:  pip install playwright   (uses the installed Google Chrome; no browser download)
"""
import re
import sys
import time

from playwright.sync_api import sync_playwright

WAKE = re.compile(r"get this app back up", re.I)   # the button on the page of a sleeping app
APP = '[data-testid="stApp"]'                      # the running app (Community Cloud shows it in an iframe)


def find(page, make):
    """The first frame of the page in which make(frame) finds something, or None."""
    for frame in page.frames:
        try:
            if make(frame).count():
                return frame
        except Exception:   # a frame that is navigating or gone
            pass
    return None


def main(url):
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page()
        page.goto(url, wait_until="domcontentloaded", timeout=120_000)
        woke, deadline = False, time.time() + 300
        while time.time() < deadline:
            if find(page, lambda f: f.locator(APP)):
                page.wait_for_timeout(20_000)   # stay a moment, so the session is counted
                print("The app is awake." if not woke else "The app was asleep and is awake again.")
                return 0
            frame = None if woke else find(page, lambda f: f.get_by_role("button", name=WAKE))
            if frame:
                print("The app is asleep: clicking the wake-up button.")
                frame.get_by_role("button", name=WAKE).first.click()
                woke = True
            page.wait_for_timeout(5_000)
        print(f"The app did not come up within 5 minutes: {url}")
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
