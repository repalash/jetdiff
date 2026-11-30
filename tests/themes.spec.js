import {test, expect, ready, PR} from './fixture.js'
import {THEMES} from '../js/ide-themes.js'

const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`
const bg = (locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor)
const FILE = `./?pr=${PR}&file=plugins/cloud/src/auth/CloudAuth.ts`

// `class` as each source colors it: IntelliJ's keyword attributes, VS Code's storage.type
const KEYWORD = {
    'intellij-dark': '#cf8e6d', 'intellij-light': '#0033b3', 'intellij-high-contrast': '#ed864a',
    'vscode-dark-modern': '#569cd6', 'vscode-light-modern': '#0000ff',
}

test('IntelliJ Dark is the default theme', async ({page}) => {
    await page.goto(FILE)
    await ready(page)
    const t = THEMES.find((x) => x.id === 'intellij-dark')
    expect(await bg(page.locator('body'))).toBe(rgb(t.ui.bg))
    await expect(page.locator('.sbs-right .lines-content')).toHaveCSS('background-color', rgb(t.editor.bg))
})

for (const t of THEMES) {
    test(`${t.title} applies to the page, Monaco and the diff`, async ({page, context}) => {
        await context.addInitScript((id) => localStorage.setItem('jd.theme', JSON.stringify(id)), t.id)
        await page.goto(FILE)
        await ready(page)
        expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(t.dark ? 'dark' : 'light')
        expect(await bg(page.locator('body'))).toBe(rgb(t.ui.bg))
        await expect(page.locator('.tr.sel').first()).toHaveCSS('background-color', rgb(t.ui.table))

        await expect(page.locator('.sbs-right .lines-content')).toHaveCSS('background-color', rgb(t.editor.bg))
        const line = page.locator('.sbs-right .view-line', {hasText: 'export class CloudAuth'})
        await expect(line.locator('span span', {hasText: /^class$/})).toHaveCSS('color', rgb(KEYWORD[t.id]))

        // a modified block: its own color on both sides, or (VS Code) removed on the left and inserted on the right
        const d = t.diff
        await expect(page.locator('.sbs-left .view-overlays .dl-mod').first()).toHaveCSS('background-color', rgb(d.modified || d.deleted))
        await expect(page.locator('.sbs-right .view-overlays .dl-mod').first()).toHaveCSS('background-color', rgb(d.modified || d.inserted))
        await expect(page.locator('.sbs-right .dw-mod').first()).toHaveCSS('background-color', rgb(d.modifiedWord || d.insertedWord))
        await expect(page.locator('.sbs-right .view-overlays .dl-ins').first()).toHaveCSS('background-color', rgb(d.inserted))

        // the unified view: Monaco's diff editor
        await page.locator('#btn-unified').click()
        await expect(page.locator('.monaco-diff-editor .view-overlays .line-insert').first()).toHaveCSS('background-color', rgb(d.inserted))
        await expect(page.locator('.monaco-diff-editor .view-zones .line-delete').first()).toHaveCSS('background-color', rgb(d.deleted))
    })
}

test('the theme menu groups the themes by source; a theme chosen there stays', async ({page}) => {
    await page.goto(FILE)
    await ready(page)
    await page.locator('#btn-app').click()
    await page.locator('#menu .menu-item', {hasText: 'Theme: IntelliJ Dark ▸'}).click()
    await expect(page.locator('#menu .menu-html')).toHaveText(['IntelliJ', 'VS Code', 'Material Theme UI dark', 'Material Theme UI light'])
    await expect(page.locator('#menu .menu-item.checked .menu-label')).toHaveText('Dark')
    await page.locator('#menu .menu-item', {hasText: 'Light Modern'}).click()
    await expect(page.locator('#toasts')).toContainText('VS Code Light Modern')
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light')
    await page.reload()
    await ready(page)
    expect(await bg(page.locator('body'))).toBe(rgb(THEMES.find((x) => x.id === 'vscode-light-modern').ui.bg))

    // Search Everywhere names each theme with its source
    await page.locator('body').click({position: {x: 5, y: 5}})
    await page.keyboard.press('Shift')
    await page.keyboard.press('Shift')
    await page.keyboard.type('Theme: IntelliJ High Contrast')
    await page.keyboard.press('Enter')
    await expect(page.locator('#toasts')).toContainText('IntelliJ High Contrast')
    await expect.poll(() => bg(page.locator('body'))).toBe(rgb(THEMES.find((x) => x.id === 'intellij-high-contrast').ui.bg))
})
