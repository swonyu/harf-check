import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ context, baseURL }) => {
  const origin = new URL(baseURL!).origin
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    return route.abort()
  })
})

async function downloadJson(page: Page) {
  await page.getByRole('button', { name: 'Export JSON' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export JSON' })
  const downloadPromise = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download JSON' }).click()
  const download = await downloadPromise
  const path = await download.path()
  if (!path) throw new Error('Download unavailable')
  const data: unknown = JSON.parse(await readFile(path, 'utf8'))
  await expect(dialog.getByText('Download requested')).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  return { data, name: download.suggestedFilename() }
}

async function pastePair(page: Page, source: string, target: string) {
  await page.getByRole('button', { name: 'Import JSON' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import JSON' })
  await dialog.getByRole('textbox', { name: 'English source' }).fill(source)
  await dialog.getByRole('textbox', { name: 'Arabic translation' }).fill(target)
  await dialog.getByRole('button', { name: 'Start review' }).click()
  await expect(dialog).toHaveCount(0)
}

test('local sample fix is reviewed, saved, undone and downloaded', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'delivery.estimate' })).toBeVisible()
  const progress = page.getByRole('progressbar', { name: 'Checks passed' })
  await expect(progress).toHaveAttribute('value', '10')
  await expect(progress).toHaveAttribute('max', '16')
  await page.getByRole('button', { name: 'Suggest with AI' }).click()
  const dialog = page.getByRole('dialog', { name: 'Suggest a translation' })
  await dialog.getByRole('button', { name: 'Try sample fix' }).click()
  await expect(dialog.getByText('Sample fix', { exact: true })).toBeVisible()
  await expect(page.locator('#translation')).toHaveValue('سيصل طلبك يوم')
  await dialog.getByRole('button', { name: 'Use in editor' }).click()
  await expect(page.locator('#translation')).toHaveValue('سيصل طلبك يوم {date}')
  await page.getByRole('button', { name: 'Save & next' }).click()
  await expect(progress).toHaveAttribute('value', '11')
  expect((await downloadJson(page)).data).toMatchObject({ delivery: { estimate: 'سيصل طلبك يوم {date}' } })
  await page.getByRole('button', { name: 'Undo save' }).click()
  await expect(progress).toHaveAttribute('value', '10')
  await expect(page.getByRole('heading', { name: 'delivery.estimate' })).toBeVisible()
  const exported = await downloadJson(page)
  expect(exported.name).toBe('ar.reviewed.json')
  expect(exported.data).toMatchObject({ delivery: { estimate: 'سيصل طلبك يوم' } })
})

test('paste and file import keep literal keys, nested edits and Arabic-only entries', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Import JSON' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import JSON' })
  await dialog.getByRole('textbox', { name: 'English source' })
    .fill('{"a.b":"Hello {name}","a":{"b":"Welcome"},"cart":{"title":"Cart"}}')
  await dialog.locator('input[type="file"][aria-label="Arabic translation"]').setInputFiles({
    name: 'arabic.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"a.b":"مرحبًا","a":{"b":"أهلًا"},"cart":{"title":"السلة"},"only":"إضافي"}'),
  })
  await expect(dialog.getByText('arabic.json')).toBeVisible()
  await dialog.getByRole('button', { name: 'Start review' }).click()
  await expect(page.getByRole('heading', { name: '["a.b"]' })).toBeVisible()
  await page.locator('#translation').fill('مرحبًا يا {name}')
  await page.getByRole('button', { name: /All strings/ }).click()
  await page.getByRole('button', { name: 'Next string' }).click()
  await expect(page.getByRole('heading', { name: 'a.b', exact: true })).toBeVisible()
  await expect(page.locator('#translation')).toHaveValue('أهلًا')
  await page.getByRole('button', { name: 'Export JSON' }).click()
  const exportDialog = page.getByRole('dialog', { name: 'Export JSON' })
  await expect(exportDialog.getByText('Save or discard each edit before exporting.')).toBeVisible()
  await expect(exportDialog.getByRole('button', { name: 'Download JSON' })).toHaveCount(0)
  await exportDialog.getByRole('button', { name: 'Review unsaved edit' }).click()
  await expect(page.getByRole('heading', { name: '["a.b"]' })).toBeVisible()
  await page.getByRole('button', { name: 'Save & next' }).click()
  await expect(page.getByRole('heading', { name: 'a.b', exact: true })).toBeVisible()
  await page.locator('#translation').fill('أهلًا بك')
  await page.getByRole('button', { name: 'Save & next' }).click()
  const exported = await downloadJson(page)
  expect(exported.name).toBe('arabic.reviewed.json')
  expect(exported.data).toEqual({
    'a.b': 'مرحبًا يا {name}',
    a: { b: 'أهلًا بك' },
    cart: { title: 'السلة' },
    only: 'إضافي',
  })
})

test('invalid imports explain the problem and recover without losing the review', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Import JSON' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import JSON' })
  const source = dialog.getByRole('textbox', { name: 'English source' })
  await source.fill('{"title":"First","title":"Second"}')
  await dialog.getByRole('textbox', { name: 'Arabic translation' }).fill('{"title":"عنوان"}')
  await dialog.getByRole('button', { name: 'Start review' }).click()
  await expect(dialog.getByRole('alert')).toContainText('duplicate key')
  await source.fill('{"title":["First"]}')
  await dialog.getByRole('button', { name: 'Start review' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Lists, numbers and null are not supported')
  await source.fill('{"title":')
  await dialog.getByRole('button', { name: 'Start review' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Check the JSON syntax')
  await source.fill('{"title":"Title"}')
  await dialog.getByRole('button', { name: 'Start review' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'title' })).toBeVisible()
  await expect(page.locator('#translation')).toHaveValue('عنوان')
})

test('Arabic persists and mobile navigation supports a meaningful edit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(page.getByRole('heading', { name: 'مراجعة الترجمة' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar')
  await page.getByRole('button', { name: 'اختيار نص' }).click()
  const dialog = page.getByRole('dialog', { name: 'اختيار نص' })
  await dialog.getByRole('textbox', { name: 'ابحث في المفاتيح والنصوص' }).fill('cart.discount')
  await dialog.getByRole('button', { name: /cart\.discount/ }).click()
  await expect(page.getByRole('heading', { name: 'cart.discount' })).toBeVisible()
  await page.locator('#translation').fill('وفّرت {{amount}}')
  await page.getByRole('button', { name: 'حفظ التعديل' }).click()
  await expect(page.getByText('حُفظ التعديل في علامة التبويب هذه')).toBeVisible()
  await expect(page.getByRole('button', { name: 'اختيار نص' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'التبديل إلى الإنجليزية' }).click()
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  await page.getByRole('button', { name: 'Choose a string' }).click()
  const englishDialog = page.getByRole('dialog', { name: 'Choose a string' })
  await englishDialog.getByRole('combobox', { name: 'Filter by issue' }).selectOption('all')
  await englishDialog.getByRole('textbox', { name: 'Search keys or text' }).fill('cart.discount')
  await englishDialog.getByRole('button', { name: /cart\.discount/ }).click()
  await expect(page.locator('#translation')).toHaveValue('وفّرت {{amount}}')
})

test('filters, search and edits reach the all checks complete state', async ({ page }) => {
  await page.goto('/')
  await pastePair(page, '{"greeting":"Hello {name}","bye":"Goodbye","ok":"Welcome"}',
    '{"greeting":"مرحبًا","bye":"Goodbye","ok":"أهلًا"}')
  const filters = page.getByRole('combobox', { name: 'Filter by issue' })
  await filters.selectOption('tokens')
  await expect(page.getByRole('heading', { name: 'greeting' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Search keys or text' }).fill('no matching key')
  await expect(page.getByRole('heading', { name: 'No matching strings' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear search' }).click()
  await filters.selectOption('untranslated')
  await expect(page.getByRole('heading', { name: 'bye' })).toBeVisible()
  await page.locator('#translation').fill('وداعًا')
  await page.getByRole('button', { name: 'Save edit' }).click()
  await page.getByRole('button', { name: /Needs review/ }).click()
  await expect(page.getByRole('heading', { name: 'greeting' })).toBeVisible()
  await page.locator('#translation').fill('مرحبًا يا {name}')
  await page.getByRole('button', { name: 'Save edit' }).click()
  await expect(page.getByRole('heading', { name: 'All checks passed' })).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Checks passed' })).toHaveAttribute('value', '3')
  await page.getByRole('button', { name: 'See all strings' }).last().click()
  await expect(page.getByRole('heading', { name: 'greeting' })).toBeVisible()
})

test('intentional names require review and undo keeps the original file intact', async ({ page }) => {
  await page.goto('/')
  await pastePair(page, '{"brand":"North","greeting":"Hello"}', '{"brand":"North","greeting":"Goodbye"}')
  const count = page.getByRole('progressbar', { name: 'Checks passed' })
  await expect(count).toHaveAttribute('value', '0')
  await page.getByRole('button', { name: 'Keep as written' }).click()
  await expect(count).toHaveAttribute('value', '1')
  await expect(page.getByRole('heading', { name: 'greeting' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo save' }).click()
  await expect(count).toHaveAttribute('value', '0')
  expect((await downloadJson(page)).data).toEqual({ brand: 'North', greeting: 'Goodbye' })
})

test('keyboard skip and hidden character checks work before a manual save', async ({ page }) => {
  await page.goto('/')
  const skip = page.getByRole('button', { name: 'Skip to translation' })
  await skip.focus()
  await page.keyboard.press('Enter')
  const input = page.locator('#translation')
  await expect(input).toBeFocused()
  await input.fill('طلبك جاهز \u202e{date}')
  await expect(page.locator('#validation')).toContainText('Hidden control character')
  await expect(page.locator('.save')).toBeDisabled()
  await input.fill('طلبك جاهز {date}')
  await expect(page.locator('.matched-tokens')).toHaveText('{date}')
  await expect(page.locator('.save')).toBeEnabled()
})

test('shared origin web account is left alone and local samples remain usable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('aiconnect:web-account', 'synthetic-marker'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Suggest with AI' }).click()
  await expect(page.getByRole('alert')).toContainText('separate origin')
  await page.getByRole('button', { name: 'Try sample fix' }).click()
  await page.getByRole('button', { name: 'Use in editor' }).click()
  await expect(page.locator('#translation')).toHaveValue('سيصل طلبك يوم {date}')
  expect(await page.evaluate(() => localStorage.getItem('aiconnect:web-account'))).toBe('synthetic-marker')
})
test('the next editor keeps focus when a reviewer moves there immediately after saving', async ({ page }) => {
  await page.goto('/')
  await page.locator('#translation').fill('سيصل طلبك يوم {date}')
  // Focus the next field as soon as it appears, before the next animation frame.
  await page.evaluate(() => {
    const before = document.querySelector('#translation')
    const observer = new MutationObserver(() => {
      const next = document.querySelector<HTMLTextAreaElement>('#translation')
      if (next && next !== before) {
        observer.disconnect()
        next.focus()
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  await page.getByRole('button', { name: 'Save & next' }).click()
  await expect(page.getByRole('heading', { name: 'delivery.instructions' })).toBeVisible()
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('translation')
  await page.keyboard.insertText('تعليمات التوصيل')
  await expect(page.locator('#translation')).toHaveValue('تعليمات التوصيل')
})
