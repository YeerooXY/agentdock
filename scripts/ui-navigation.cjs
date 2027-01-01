'use strict';
const settings = new Set(['appearance', 'console-settings', 'agent-settings', 'account-settings', 'task-settings', 'project-settings', 'devices', 'api-settings', 'tools', 'instructions', 'previews', 'general-settings']);
async function openPage(page, target) {
  // Add tools is the last section of Tools & skills.
  if (target === 'add-tools') {
    await openPage(page, 'tools');
    await page.locator('#add-tools').scrollIntoViewIfNeeded();
    return;
  }
  if (target === 'settings') {
    await page.locator('.sidebar-bottom [data-page=settings]').click();
    return;
  }
  if (settings.has(target) && !await page.locator(`.settings-navigation [data-page="${target}"]`).isVisible()) {
    await page.locator('.sidebar-bottom [data-page=settings]').click();
  }
  if (!settings.has(target) && await page.locator('body[data-settings-open]').count()) {
    await page.keyboard.press('Escape');
    await page.locator('body[data-settings-open]').waitFor({ state: 'detached' });
  }
  if (target === 'tasks') {
    await page.locator('.sidebar [data-page="projects"]').click();
    const back = page.locator('[data-project-back]'); if (await back.count()) await back.click();
    await page.locator('[data-tasks-button]').click();
    return;
  }
  await page.locator(`nav [data-page="${target}"]`).click();
}
module.exports = { openPage };
