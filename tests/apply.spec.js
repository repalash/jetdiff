import {test, expect, ready, fakePr, fakeBranch, clickArrow, sideText, PR_BRANCH} from './fixture.js'

// Applying a difference from one side to the other, as IntelliJ's diff viewer does: the arrows on the side-by-side
// viewer's divider (and in the unified view's gutter), the keys, and Undo, wherever a side is edited.

test.use({token: true})

const KEY = `repalash/threepipe:${PR_BRANCH}`
const storedEdit = (page, path) => page.evaluate(([k, p]) => JSON.parse(localStorage.getItem('jd.edits') || '{}')[k]?.files?.[p] ?? null, [KEY, path])

const OLD = 'x\none\ntwo\nthree\ny\nkeep\nend\n'
const NEW = 'x\nONE\nTWO\nTHREE\ny\nkeep\nadded\nend\n'

test('in a pull request in edit mode, an arrow reverts a change, Undo brings it back, and selected lines revert alone', async ({page}) => {
    const {url} = fakePr(page.github, 931, [{filename: 'src/a.ts', old: OLD, new: NEW}])
    await page.goto(url)
    await ready(page)
    // editable as it shows; the pencil turns editing off (no arrow), and on again
    const arrows = () => page.evaluate(() => document.querySelector('#view-sbs').classList.contains('editing') || document.querySelector('#viewer').classList.contains('editing'))
    await expect(page.locator('#btn-edit')).toHaveClass(/\bon\b/)
    await page.locator('#btn-edit').click()
    await expect(page.locator('#btn-edit')).not.toHaveClass(/\bon\b/)
    expect(await arrows()).toBe(false)
    await page.locator('#btn-edit').click()
    await expect(page.locator('#btn-edit')).toHaveClass(/\bon\b/)
    expect(await arrows()).toBe(true)
    await expect(page.locator('#diff-count')).toHaveText('2 differences')

    // the added line, reverted
    await clickArrow(page, 'R', 6)
    await expect(page.locator('#diff-count')).toHaveText('1 difference')
    expect(await sideText(page, 'R')).toBe('x\nONE\nTWO\nTHREE\ny\nkeep\nend\n')
    await expect.poll(() => storedEdit(page, 'src/a.ts')).toBe('x\nONE\nTWO\nTHREE\ny\nkeep\nend\n')
    // the editor's own Undo
    await page.keyboard.press('ControlOrMeta+z')
    await expect(page.locator('#diff-count')).toHaveText('2 differences')
    expect(await sideText(page, 'R')).toBe(NEW)

    // a line selected inside a change: only it goes back, as IntelliJ's partly included changes roll back
    await page.locator('.sbs-right .view-line', {hasText: 'TWO'}).click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await page.keyboard.press('Control+Alt+r')
    expect(await sideText(page, 'R')).toBe('x\nONE\nTHREE\ny\nkeep\nadded\nend\n')
    // and a line of the left side's, put in ahead of the right side's lines
    await page.locator('.sbs-left .view-line', {hasText: 'one'}).click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await page.keyboard.press('Control+Alt+r')
    expect(await sideText(page, 'R')).toBe('x\none\nONE\nTHREE\ny\nkeep\nadded\nend\n')
    // the caret alone: the whole change it is in
    await page.locator('.sbs-right .view-line', {hasText: 'THREE'}).click()
    await page.keyboard.press('Control+Alt+r')
    expect(await sideText(page, 'R')).toBe('x\none\ntwo\nthree\ny\nkeep\nadded\nend\n')
    await expect(page.locator('#tree .tr-file.edited')).toHaveAttribute('data-file', 'src/a.ts')

    // Search Everywhere has it, as IntelliJ names it here
    await page.locator('.sbs-right .view-line', {hasText: 'added'}).click()
    await page.locator('#btn-search').click()
    await page.locator('.pal-input input').fill('revert')
    await expect(page.locator('.pal-list')).toContainText('Revert')
    await page.keyboard.press('Enter')
    expect(await sideText(page, 'R')).toBe(OLD)
    await expect(page.locator('#diff-count')).toHaveText('No differences')
})

test('the unified view has IntelliJ\'s Revert buttons in its gutter, with no Append: Ctrl-click reverts too', async ({page}) => {
    const {url} = fakePr(page.github, 932, [{filename: 'src/a.ts', old: OLD, new: NEW}])
    await page.goto(url)
    await ready(page)
    await page.locator('#btn-unified').click()
    await expect(page.locator('#view-unified')).toHaveClass(/active/)
    await expect(page.locator('#uni-ed .jd-apply')).toHaveCount(2)
    await expect(page.locator('#uni-ed .jd-apply-revert')).toHaveCount(2)
    const text = () => page.evaluate(() => window.monaco.editor.getEditors().find((e) => e.getContainerDomNode().closest('#uni-ed .editor.modified')).getModel().getValue())
    await page.locator('#uni-ed .jd-apply').first().click({modifiers: ['Control']})
    await expect.poll(text).toBe('x\none\ntwo\nthree\ny\nkeep\nadded\nend\n')
    await expect(page.locator('#uni-ed .jd-apply')).toHaveCount(1)
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(text).toBe(NEW)
    await expect(page.locator('#uni-ed .jd-apply')).toHaveCount(2)
    await page.locator('#uni-ed .jd-apply').first().click()
    await expect.poll(text).toBe('x\none\ntwo\nthree\ny\nkeep\nadded\nend\n')
    await expect(page.locator('#uni-ed .jd-apply')).toHaveCount(1)
})

test('a branch file in edit mode: an arrow reverts a change, and selected lines of it alone', async ({page}) => {
    fakeBranch(page.github, {text: {'src/index.ts': 'export const version = 1\n'}})
    await page.goto(`./?branch=repalash/threepipe/${PR_BRANCH}&file=src/index.ts`)
    await expect(page.locator('#view-file')).toHaveClass(/active/, {timeout: 30000})
    // edited on its own, then shown against the head, the keys typed meanwhile following
    await page.locator('#view-file .view-line').first().click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('export const a = 1\nexport const b = 2')
    await expect(page.locator('#view-sbs')).toHaveClass(/active/)
    await expect(page.locator('#diff-count')).toHaveText('1 difference')
    // the switch done: the caret went on into the diff's new side
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.sbs-right'))).toBe(true)
    // the second line typed alone
    await page.locator('.sbs-right .view-line', {hasText: 'const b'}).click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await page.keyboard.press('Control+Alt+r')
    // an apply waits for the changes of the keys typed to be computed
    await expect.poll(() => sideText(page, 'R')).toBe('export const version = 1\nexport const a = 1\n')
    // the rest, with the arrow
    await clickArrow(page, 'R', 1)
    expect(await sideText(page, 'R')).toBe('export const version = 1\n')
    await expect(page.locator('#diff-count')).toHaveText('No differences')
    await expect(page.locator('#tree .tr-file[data-file="src/index.ts"]')).not.toHaveClass(/edited/)
})
