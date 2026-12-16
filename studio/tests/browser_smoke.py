"""Exercise Studio against a running local server. See README for prerequisites."""

import os
import shutil
import sys

from playwright.sync_api import expect, sync_playwright


def exercise(browser, url):
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    spec = page.get_by_label("Network specification", exact=True)

    def click(label):
        page.get_by_text(label, exact=True).first.click()

    def button(name):
        return page.get_by_role("button", name=name, exact=True).first

    def valid():
        expect(page.get_by_text("Valid network", exact=True)).to_be_visible()

    def fit():
        assert page.evaluate("document.body.scrollWidth <= window.innerWidth")

    valid()
    fit()
    click("New")
    click("Add your first node")
    button("Add repression").click()
    button("Node X").click()
    button("Node X").click()
    expect(spec).to_have_value("X : ~X")
    button("Undo").click()
    expect(spec).to_have_value("X :")
    button("Redo").click()
    valid()
    spec.fill("X : ~Z")
    expect(page.locator(".invalid")).to_contain_text("Unknown input Z")
    expect(button("Configure computation")).to_be_disabled()

    click("EMT 6D")
    expect(page.get_by_text("21,563,136", exact=True)).to_be_visible()
    click("Configure computation")
    expect(button("One parameter")).to_have_attribute("aria-pressed", "true")
    click("Full graph")
    expect(page.locator(".run-summary .alert")).to_be_visible()
    expect(button("Run computation")).to_be_disabled()
    click("Edit network")
    click("Mixed-2")
    valid()
    page.get_by_label("All nodes essential").check()
    expect(page.get_by_text("196", exact=True)).to_be_visible()
    page.get_by_label("All nodes essential").uncheck()
    expect(page.get_by_text("1,600", exact=True)).to_be_visible()
    click("Configure computation")
    click("Custom IDs")
    page.get_by_label("Parameter IDs").fill("oops")
    click("Full graph")
    expect(page.locator(".summary-count")).to_contain_text("1,600 parameters")
    click("Custom IDs")
    page.get_by_label("Parameter IDs").fill("27, 47")
    click("Connection matrices")
    click("Sheaf cohomology")
    expect(page.locator(".summary-count")).to_contain_text("2 parameters")
    fit()
    click("Run computation")
    graph = page.locator(".native-morse .node")
    expect(graph).to_have_count(3, timeout=60000)
    graph.nth(2).click()
    expect(page.locator('.phase-view [aria-pressed="true"]')).to_have_count(1)
    click("Clear selection")
    expect(page.locator('.phase-view [aria-pressed="true"]')).to_have_count(0)
    page.get_by_label("Parameter notation").select_option(label="Inequalities")
    expect(page.locator(".order-table pre")).not_to_be_empty()
    click("Compare")
    expect(page.get_by_text("Parameter #47")).to_be_visible()
    expect(page.locator(".crossing")).to_contain_text("Inequality change")
    expect(page.locator(".chips")).to_contain_text("M0 + M2")
    click("Swap")
    expect(page.get_by_label("Parameter ID", exact=True)).to_have_value("47")
    click("GF(2) matrices")
    expect(page.locator(".tables table")).to_have_count(2)
    click("Matrix")
    expect(page.locator(".matrix-body")).to_contain_text("generators")
    click("Workspace")
    click("Export")
    with page.expect_download() as pending:
        page.get_by_text("Native Conley–Morse graph").click()
    assert "<svg" in pending.value.path().read_text()
    click("Export")
    with page.expect_download(timeout=30000) as pending:
        page.get_by_text("Interactive results").click()
    report = browser.new_page()
    report.context.set_offline(True)
    report.on("pageerror", lambda error: errors.append(str(error)))
    report.set_content(pending.value.path().read_text())
    expect(report.get_by_label("Parameter ID", exact=True)).to_have_value("47")
    report.get_by_text("Compare", exact=True).click()
    expect(report.get_by_text("Parameter #27")).to_be_visible()
    report.close()
    page.reload()
    valid()
    click("Runs")
    page.locator(".history-item").filter(has_text="Mixed-2").filter(has_text="subset").first.click()
    expect(graph).to_have_count(3)
    fit()
    page.set_viewport_size({"width": 390, "height": 844})
    fit()
    click("Compare")
    expect(page.get_by_text("Parameter #47")).to_be_visible()
    fit()
    click("Settings")
    expect(button("Run computation")).to_be_enabled()
    fit()
    click("Edit network")
    valid()
    fit()
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        executable = os.getenv("CHROMIUM") or shutil.which("chromium")
        browser = pw.chromium.launch(executable_path=executable)
        exercise(browser, sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3000")
        browser.close()
    print("Studio browser smoke test passed")
