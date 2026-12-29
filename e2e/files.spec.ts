import { expect, test } from '@playwright/test'

test.beforeEach(async ({ context, baseURL }) => {
  const origin = new URL(baseURL!).origin
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
})

test('import input survives dismissal, sample selection and a failed file read', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Import JSON' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import JSON' })
  const source = dialog.getByRole('textbox', { name: 'English source' })
  const target = dialog.getByRole('textbox', { name: 'Arabic translation' })
  const english = '{"title":"Title {name}"}'
  const arabic = '{"title":"عنوان {name}"}'
  await source.fill(english)
  await target.fill(arabic)
  expect(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true)

  await page.keyboard.press('Escape')
  await expect(dialog.getByRole('alert')).toContainText('Discard the JSON')
  await dialog.getByRole('button', { name: 'Keep editing' }).click()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await dialog.getByRole('button', { name: 'Keep editing' }).click()
  await page.mouse.click(2, 2)
  await dialog.getByRole('button', { name: 'Keep editing' }).click()
  await dialog.getByRole('button', { name: 'Load sample' }).click()
  await dialog.getByRole('button', { name: 'Keep editing' }).click()
  await expect(source).toHaveValue(english)
  await expect(target).toHaveValue(arabic)

  await dialog.locator('input[type="file"][aria-label="English source"]').setInputFiles({
    name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from([0xff]),
  })
  await dialog.getByRole('button', { name: 'Discard input' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Could not read this file')
  await expect(source).toHaveValue(english)
  await expect(target).toHaveValue(arabic)
  await dialog.getByRole('button', { name: 'Start review' }).click()
  await expect(page.getByRole('heading', { name: 'title' })).toBeVisible()
  await expect(page.locator('#translation')).toHaveValue('عنوان {name}')
})

test('download request leaves edits protected until the user acknowledges a saved copy', async ({ page }) => {
  await page.goto('/')
  await page.locator('#translation').fill('سيصل طلبك يوم {date}')
  await page.getByRole('button', { name: 'Save & next' }).click()
  await page.getByRole('button', { name: 'Export JSON' }).click()
  const exportDialog = page.getByRole('dialog', { name: 'Export JSON' })
  const downloading = page.waitForEvent('download')
  await exportDialog.getByRole('button', { name: 'Download JSON' }).click()
  await downloading
  await expect(exportDialog.getByRole('status')).toContainText('Download requested')
  await exportDialog.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Import JSON' }).click()
  const importDialog = page.getByRole('dialog', { name: 'Import JSON' })
  await importDialog.getByRole('button', { name: 'Load sample' }).click()
  await expect(importDialog.getByRole('alert')).toContainText('Replacing this review')
  await importDialog.getByRole('button', { name: 'Cancel' }).click()
  await importDialog.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Export JSON' }).click()
  const secondDownload = page.waitForEvent('download')
  await exportDialog.getByRole('button', { name: 'Download JSON' }).click()
  await secondDownload
  await exportDialog.getByRole('button', { name: 'I saved a copy' }).click()
  await expect(exportDialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Import JSON' }).click()
  await importDialog.getByRole('button', { name: 'Load sample' }).click()
  await expect(importDialog).toHaveCount(0)
})
