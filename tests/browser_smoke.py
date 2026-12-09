"""Run against a running demo workspace: python tests/browser_smoke.py [URL]."""

import os, sys
from playwright.sync_api import sync_playwright, expect

base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3000"
with sync_playwright() as p:
    browser = p.chromium.launch(channel=os.getenv("BROWSER_CHANNEL") or None)
    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base)
    expect(page.get_by_text("Network topology", exact=True)).to_be_visible(
        timeout=60000
    )
    page.get_by_role("button", name="Guided demo").click()
    expect(page.get_by_text("Transaction ledger", exact=True)).to_be_visible()
    page.get_by_role("button", name="Close guide").click()
    page.get_by_label("Flagged only").check()
    page.locator("tbody button").first.click()
    expect(page.get_by_role("dialog")).to_contain_text("TreeSHAP")
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Network Intelligence", exact=True).click()
    expect(page.locator("canvas").first).to_be_visible()
    page.get_by_role("button", name="Open case", exact=True).click()
    expect(page.get_by_role("heading", name="Risk explanation")).to_be_visible()
    page.get_by_role("button", name="Ask copilot").click()
    page.get_by_role("button", name="Show transaction evidence").click()
    expect(page.locator(".evidence .textbtn").first).to_be_visible(timeout=120000)
    page.locator(".evidence .textbtn").first.click()
    expect(page.get_by_role("dialog")).to_be_visible()
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Model Evaluation", exact=True).click()
    expect(page.get_by_role("heading", name="Confusion matrices")).to_be_visible()
    page.get_by_role("button", name="Governance & Audit", exact=True).click()
    expect(page.get_by_text("Chain verified", exact=True)).to_be_visible()
    page.get_by_role("button", name="Investigation Cases").click()
    page.get_by_placeholder("Search case or account").fill("absent-case")
    expect(page.get_by_text("No cases match these filters.")).to_be_visible()
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_label("Toggle navigation").click()
    page.get_by_role("button", name="Command Centre", exact=True).click()
    expect(
        page.get_by_role("heading", name="Command Centre", exact=True)
    ).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert not errors, errors
    print(
        "Passed dashboard, replay navigation, transaction evidence, network, case, copilot citations, evaluation, audit, case search and mobile layout."
    )
    browser.close()
