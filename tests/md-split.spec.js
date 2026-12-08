import {test, expect, ready, fakePr, fakeBranch, PR_BRANCH} from './fixture.js'

// Markdown's three modes, as IntelliJ's Markdown editor has them: Code, Code and Preview, Preview

const doc = (n, changed = -1) => Array.from({length: n}, (_, i) => [`## Section ${i}`, '', `The text of section ${i}${i === changed ? ', changed' : ''}.`, ''].join('\n')).join('\n')
const mode = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('jd.mdMode')))
const side = (page) => page.locator('#md-side')

test('a changed Markdown file as Code, Code and Preview, and Preview; the mode is kept', async ({page}) => {
    const {url} = fakePr(page.github, 961, [{filename: 'docs/guide.md', old: doc(8), new: doc(8, 2)}])
    await page.goto(url)
    await ready(page)
    // Preview by default
    await expect(page.locator('#btn-md-preview')).toHaveClass(/\bon\b/)
    await expect(page.locator('.mdp.two')).toBeVisible()
    await expect(side(page)).toBeHidden()
    expect(await page.locator('#seg-md .tb-btn').evaluateAll((bs) => bs.map((b) => b.title))).toEqual(['Code', 'Code and Preview', 'Preview'])

    await page.locator('#btn-md-split').click()
    await ready(page)
    await expect(page.locator('#btn-md-split')).toHaveClass(/\bon\b/)
    // the code in one column, the unified view, whichever viewer is chosen; the preview beside it, with the change marked
    await expect(page.locator('#view-unified')).toHaveClass(/\bactive\b/)
    await expect(page.locator('#uni-head')).not.toHaveClass(/\baligned\b/)
    expect(await page.evaluate(() => document.querySelector('#view-unified .editor.modified').clientWidth / document.querySelector('#view-unified').clientWidth)).toBeGreaterThan(0.8)
    await expect(page.locator('#seg-view')).toBeHidden()
    await expect(side(page)).toBeVisible()
    await expect(page.locator('#md-split-div')).toBeVisible()
    await expect(side(page).locator('h2')).toHaveCount(8)
    await expect(side(page).locator('.md-mod ins.mdw')).toHaveText(', changed')
    const [code, preview] = await page.evaluate(() => [document.querySelector('#view-unified').clientWidth, document.querySelector('#md-side').clientWidth])
    expect(Math.abs(code - preview)).toBeLessThan(4)
    expect(await mode(page)).toBe('split')

    // kept: a reload shows it again
    await page.reload()
    await ready(page)
    await expect(side(page).locator('h2')).toHaveCount(8)

    await page.locator('#btn-md-code').click()
    await ready(page)
    await expect(side(page)).toBeHidden()
    await expect(page.locator('#seg-view')).toBeVisible()
    await expect(page.locator('.sbs-right .view-lines')).toBeVisible()
    expect(await mode(page)).toBe('code')

    // the gear menu has the three, as Search Everywhere does
    await page.locator('#btn-settings').click()
    await expect(page.locator('.menu .menu-item', {hasText: 'Code and Preview'})).toBeVisible()
    await page.locator('.menu .menu-item:has(.menu-label:text-is("Preview"))').click()
    await ready(page)
    await expect(page.locator('.mdp.two')).toBeVisible()
    expect(await mode(page)).toBe('preview')
})

test('Code and Preview: typing updates the preview, the preview follows the code\'s top line, a click in it puts the caret there', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('jd.mdMode', '"split"'))
    const {url} = fakePr(page.github, 962, [{filename: 'docs/guide.md', old: doc(80), new: doc(80, 1)}])
    await page.goto(url)
    await ready(page)
    await expect(side(page).locator('h2')).toHaveCount(80)
    const body = side(page).locator('.mdp-body')

    // typing, in the new side: the preview shows it, marked as added, where it was scrolled
    await page.locator('#view-unified .editor.modified .view-line', {hasText: 'The text of section 0.'}).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' Typed here')
    await expect(side(page).locator('ins.mdw', {hasText: 'Typed here'})).toBeVisible()
    await expect(side(page).locator('h2')).toHaveCount(80)

    // the code scrolled: the preview's top is the block of the code's top line
    const editor = page.locator('#view-unified .editor.modified')
    await editor.hover()
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 300)
    await expect.poll(() => body.evaluate((b) => b.scrollTop)).toBeGreaterThan(500)
    await expect.poll(async () => {
        const top = await page.evaluate(() => {
            const ed = document.querySelector('#view-unified .editor.modified')
            const box = ed.getBoundingClientRect()
            const nums = [...ed.querySelectorAll('.line-numbers')].map((n) => ({n: +n.textContent, y: n.getBoundingClientRect().top})).filter((x) => x.n && x.y >= box.top - 2)
            return Math.min(...nums.map((x) => x.n))
        })
        const shown = await body.evaluate((b) => {
            const y = b.getBoundingClientRect().top + parseFloat(getComputedStyle(b).paddingTop)
            const at = [...b.querySelectorAll('[data-sl]')].find((e) => e.getBoundingClientRect().bottom > y + 1)
            return +at.dataset.sl
        })
        return Math.abs(shown - top)
    }).toBeLessThanOrEqual(3)

    // a click on a heading in the preview: the caret at its line
    const h = side(page).locator('h2', {hasText: 'Section 79'})
    await h.scrollIntoViewIfNeeded()
    await h.click()
    const line = await h.getAttribute('data-sl')
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest('.editor.modified') !== null)).toBe(true)
    await page.keyboard.type('X')
    await expect(page.locator('#view-unified .editor.modified .view-line', {hasText: 'X## Section 79'})).toBeVisible()
    expect(+line).toBe(80 * 4 - 3)
})

test('a branch\'s Markdown file as Code and Preview: its editor and the preview, no diff', async ({page}) => {
    fakeBranch(page.github, {text: {'README.md': '# threepipe\n\nA 3D viewer framework.\n\n![logo](logo.png)\n'}})
    await page.addInitScript(() => localStorage.setItem('jd.mdMode', '"split"'))
    await page.goto(`./?branch=repalash/threepipe/${PR_BRANCH}&file=README.md`)
    await expect(page.locator('#view-file')).toHaveClass(/\bactive\b/)
    await expect(page.locator('#view-file .view-lines')).toContainText('A 3D viewer framework.')
    await expect(side(page).locator('h1')).toHaveText('threepipe')
    await expect(side(page).locator('.mdp-legend')).toHaveCount(0)
    // a relative image as in Preview: the branch's file on GitHub
    await expect(side(page).locator('img')).toHaveAttribute('src', /github\.com\/repalash\/threepipe\/raw\/[0-9a-f]{40}\/logo\.png$/)
    await expect(page.locator('#btn-md-split')).toHaveClass(/\bon\b/)

    // typed into, the file shows as a diff against the branch's head, the preview beside it marking the edit
    await page.locator('#view-file .view-line', {hasText: 'A 3D viewer framework.'}).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' Edited.')
    await expect(page.locator('#view-unified')).toHaveClass(/\bactive\b/)
    await expect(side(page).locator('ins.mdw', {hasText: 'Edited.'})).toBeVisible()

    // a file made here: its one editor and its preview, as it is typed
    await page.locator('#btn-new-file').click()
    await page.locator('#nf-path').fill('NOTES.md')
    await page.locator('#nf-go').click()
    await expect(page.locator('.sbs-head-right .tag-add')).toBeVisible()
    await page.keyboard.type('# Notes')
    await expect(side(page).locator('h1')).toHaveText('Notes')
    await expect(page.locator('#btn-md-split')).toHaveClass(/\bon\b/)
})

test('Code and Preview of a long file waits to be asked, as Preview does', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('jd.mdMode', '"split"'))
    const {url} = fakePr(page.github, 965, [{filename: 'docs/guide.md', old: doc(760), new: doc(760, 1)}])
    await page.goto(url)
    await ready(page)
    await expect(page.locator('.md-long:visible')).toHaveText('too long to preview')
    await expect(page.locator('#btn-md-code')).toHaveClass(/\bon\b/)
    await expect(side(page)).toBeHidden()
    await page.locator('#btn-md-split').click()
    await expect(side(page).locator('h2')).toHaveCount(760, {timeout: 20000})
    await expect(page.locator('#btn-md-split')).toHaveClass(/\bon\b/)
})

test('a phone has no Code and Preview: Preview there @phone', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('jd.mdMode', '"split"'))
    const {url} = fakePr(page.github, 963, [{filename: 'docs/guide.md', old: doc(4), new: doc(4, 1)}])
    await page.goto(url)
    await ready(page)
    await expect(page.locator('#btn-md-split')).toBeHidden()
    await expect(page.locator('#btn-md-preview')).toHaveClass(/\bon\b/)
    await expect(page.locator('.mdp')).toBeVisible()
    await expect(side(page)).toBeHidden()
    expect(await mode(page)).toBe('split')
})

test('a stored mode that is not one reads as Preview', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('jd.mdMode', 'true'))
    const {url} = fakePr(page.github, 964, [{filename: 'docs/guide.md', old: doc(4), new: doc(4, 1)}])
    await page.goto(url)
    await ready(page)
    await expect(page.locator('#btn-md-preview')).toHaveClass(/\bon\b/)
    await expect(page.locator('.mdp')).toBeVisible()
})
