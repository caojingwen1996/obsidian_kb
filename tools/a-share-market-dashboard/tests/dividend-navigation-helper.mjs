export async function openDividendSignals(page) {
  const toggle = page.locator('#nav-toggle');
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  await page.locator('[data-tree-domain="strategy"]').click();
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  await page.locator('#tree-strategy [data-view="dividend-management-view"]').click();
  await page.locator('#dividend-management-view [data-dividend-view="dividend-signal-view"]').click();
}
