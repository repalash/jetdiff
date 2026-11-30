import {test, expect, ready, fakePr} from './fixture.js'

// Collapse Unchanged Fragments in the side-by-side viewer, as IntelliJ's diff folds the unchanged lines
// (FoldingModelSupport): 4 lines of context around each change, both editors folded together, a wave in place of each
// fold, and the divider following the lines that show.

const lines = (n, f = (i) => `line ${i}`) => Array.from({length: n}, (_, i) => f(i + 1)).join('\n') + '\n'
const changedAt = (...at) => lines(200, (i) => at.includes(i) ? `changed ${i}` : `line ${i}`)
let number = 9700

/** A pull request of a.ts (200 lines, changed at lines 40 and 90, or `files`), open, Collapse Unchanged Fragments on. */
async function open(page, files = [{filename: 'a.ts', old: lines(200), new: changedAt(40, 90)}]) {
    await page.addInitScript(() => localStorage.setItem('jd.collapseUnchanged', 'true'))
    const pr = fakePr(page.github, ++number, files)
    await page.goto(pr.url)
    await ready(page)
}

const zones = (page, side) => page.locator(`.sbs-${side} .view-zones .sbs-fold`)
/** The 1-based numbers of the lines an editor shows, from their text (`line N`, `changed N`). */
const shown = (page, side) => page.locator(`.sbs-${side} .view-line`).evaluateAll((els) => els
    .map((e) => +e.textContent.match(/(\d+)\)*$/)?.[1]).filter((n) => n).sort((a, b) => a - b))
const range = (a, b) => Array.from({length: b - a + 1}, (_, i) => a + i)
/** The top of the line `text` of an editor, in the page (Monaco writes its spaces as no-break spaces). */
const lineY = (page, side, text) => page.locator(`.sbs-${side} .view-line`).evaluateAll((els, t) =>
    els.find((e) => e.textContent.replace(/\u00a0/g, ' ') === t)?.getBoundingClientRect().y, text)
const caretLine = (page) => page.evaluate(() => window.monaco.editor.getEditors().find((e) => e.hasTextFocus()).getPosition().lineNumber)
/** The colour of the divider at (x, y) of the page: [r, g, b]. */
const dividerPixel = (page, x, y) => page.evaluate(([x, y]) => {
    const cv = document.querySelector('#view-sbs .sbs-divider'), r = cv.getBoundingClientRect(), k = cv.width / r.width
    return [...cv.getContext('2d').getImageData(Math.round((x - r.left) * k), Math.round((y - r.top) * k), 1, 1).data.slice(0, 3)]
}, [x, y])

test('the unchanged lines fold in both editors at the same places, 4 lines around each change; the toolbar\'s toggle', async ({page}) => {
    await open(page)
    // as IntelliJ: before the first change, between the two, and after the last
    await expect(zones(page, 'left')).toHaveCount(3)
    await expect(zones(page, 'right')).toHaveCount(3)
    const around = [...range(36, 44), ...range(86, 94)]
    await expect.poll(() => shown(page, 'left')).toEqual(around)
    await expect.poll(() => shown(page, 'right')).toEqual(around)
    for (let i = 0; i < 3; i++) {
        const [a, b] = [await zones(page, 'left').nth(i).boundingBox(), await zones(page, 'right').nth(i).boundingBox()]
        expect(a.y).toBe(b.y)
        expect(a.height).toBe(20)
    }
    expect(await lineY(page, 'left', 'line 90')).toBe(await lineY(page, 'right', 'changed 90'))
    // the toolbar's toggle is on, and the settings menu has it on in this view too
    await expect(page.locator('#btn-collapse-unchanged')).toHaveClass(/\bon\b/)
    await page.locator('#btn-settings').click()
    const item = page.locator('.menu-item', {hasText: 'Collapse Unchanged Fragments'})
    await expect(item).toBeEnabled()
    await expect(item).toHaveClass(/checked/)
    await page.keyboard.press('Escape')
    // the toggle shows all the lines, and folds them again
    await page.locator('#btn-collapse-unchanged').click()
    await expect(zones(page, 'left')).toHaveCount(0)
    await expect(page.locator('#btn-collapse-unchanged')).not.toHaveClass(/\bon\b/)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('jd.collapseUnchanged')))).toBe(false)
    await page.locator('#btn-collapse-unchanged').click()
    await expect(zones(page, 'right')).toHaveCount(3)
})

test('a click on a fold, in either editor or on the divider, expands both sides a level: 8 lines of context, then 16, then all', async ({page}) => {
    // tall enough to show all the lines of the two changes
    await page.setViewportSize({width: 1440, height: 1600})
    await open(page)
    const middle = (side) => zones(page, side).nth(1).boundingBox()
    let z = await middle('left')
    await page.mouse.move(z.x + 60, z.y + 10)
    // as IntelliJ: the waves of the fold under the pointer bolder, on both sides
    await expect(zones(page, 'right').nth(1)).toHaveClass(/hover/)
    await page.mouse.click(z.x + 60, z.y + 10)
    await expect.poll(() => shown(page, 'right')).toEqual([...range(36, 48), ...range(82, 94)])
    await expect.poll(() => shown(page, 'left')).toEqual([...range(36, 48), ...range(82, 94)])
    z = await middle('right')
    await page.mouse.click(z.x + 60, z.y + 10)
    await expect.poll(() => shown(page, 'left')).toEqual([...range(36, 56), ...range(74, 94)])
    // the fold's row on the divider
    const box = await page.locator('#view-sbs .sbs-divider').boundingBox()
    z = await middle('left')
    await page.mouse.click(box.x + 20, z.y + 10)
    await expect.poll(() => shown(page, 'right')).toEqual(range(36, 94))
    await expect(zones(page, 'left')).toHaveCount(2)
    expect(await lineY(page, 'left', 'line 60')).toBe(await lineY(page, 'right', 'line 60'))
})

test('a step goes to the change among the folds; a caret moved into a fold expands it (Go to Line)', async ({page}) => {
    await open(page)
    await page.keyboard.press('F7')
    await expect(page.locator('#st-pos')).toHaveText('Difference 2 of 2')
    const ed = page.locator('.sbs-right')
    await expect(ed.locator('textarea')).toBeFocused()
    await expect(ed.locator('.cursor')).toBeVisible()
    expect(Math.abs((await ed.locator('.cursor').boundingBox()).y - await lineY(page, 'right', 'changed 90'))).toBeLessThan(2)
    await page.keyboard.press('Shift+F7')
    await expect(page.locator('#st-pos')).toHaveText('Difference 1 of 2')
    // Go to Line, into the fold after the last change: it expands, on both sides
    await page.keyboard.press('Control+g')
    await page.keyboard.type('150')
    await page.keyboard.press('Enter')
    await expect.poll(() => shown(page, 'right')).toContain(150)
    await expect.poll(() => shown(page, 'left')).toContain(150)
    await expect(zones(page, 'right')).toHaveCount(2)
    expect(await caretLine(page)).toBe(150)
})

test('Go to Declaration into a fold expands it', async ({page}) => {
    const body = (v) => lines(200, (i) => i === 1 ? 'import os' : i === 2 ? 'def helper(x):' : i === 3 ? '    return x' : i === 150 ? `print(helper(${v}))` : `value_${i} = ${i}`)
    await open(page, [{filename: 'app/main.py', old: body(1), new: body(2)}])
    await expect(zones(page, 'right')).toHaveCount(2)
    await page.locator('.sbs-right .view-line', {hasText: 'print(helper'}).locator('span span', {hasText: 'helper'}).first().click()
    await page.keyboard.press('Control+B')
    await expect.poll(() => caretLine(page)).toBe(2)
    await expect(page.locator('.sbs-right .view-line', {hasText: 'def helper'})).toBeVisible()
    await expect(page.locator('.sbs-left .view-line', {hasText: 'def helper'})).toBeVisible()
})

test('scrolling keeps the sides together through folds of different line numbers', async ({page}) => {
    // ten lines added after line 40, and a line changed every 30 from line 100: the right side's lines past the ten are
    // ten further down
    const old = lines(1500), now = old.split('\n').flatMap((l, i) => i === 40 ? [...'abcdefghij'].map((c) => `new ${c}`).concat(l) : [l])
        .map((l, i) => i > 100 && i % 30 === 0 ? l.replace('line', 'changed') : l).join('\n')
    await open(page, [{filename: 'a.ts', old, new: now}])
    await expect(zones(page, 'left')).toHaveCount(49)
    // either side scrolled as the user scrolls it
    for (const [side, top] of [['right', 2000], ['right', 5010], ['left', 3000]]) {
        await page.evaluate(([s, t]) => window.monaco.editor.getEditors().find((e) => e.getContainerDomNode().closest(`.sbs-${s}`)).setScrollTop(t), [side, top])
        // the folds in the middle of the view, at the same height on both sides
        await expect.poll(() => page.evaluate(() => {
            const ys = (side) => [...document.querySelectorAll(`.sbs-${side} .view-zones .sbs-fold`)].map((z) => z.getBoundingClientRect())
                .filter((r) => r.height && r.y > 300 && r.y < 700).map((r) => r.y)
            return JSON.stringify(ys('left')) === JSON.stringify(ys('right')) && ys('left').length > 0
        })).toBe(true)
    }
})

test.describe('editing', () => {
    test.use({token: true})

    test('the folds follow the edits, one expanded staying so; the arrows and the connectors line up with the lines past a fold', async ({page}) => {
        await open(page)
        await page.locator('#btn-edit').click()
        await expect(zones(page, 'right')).toHaveCount(3)
        // a fold's zone right below the line `text` of a side
        const below = async (side, i, text) => expect((await zones(page, side).nth(i).boundingBox()).y).toBe(await lineY(page, side, text) + 20)

        // the middle fold expanded, then lines typed in the change above it
        const z = await zones(page, 'right').nth(1).boundingBox()
        await page.mouse.click(z.x + 60, z.y + 10)
        await expect.poll(() => shown(page, 'right')).toContain(48)
        await page.locator('.sbs-right .view-line', {hasText: 'changed 40'}).click()
        await page.keyboard.press('End')
        await page.keyboard.type('\nadded a\nadded b')
        // the folds stay on their lines, while the changes wait to be computed again and once they are, and the
        // expanded one stays expanded
        await below('right', 1, 'line 48')
        await expect(page.locator('#diff-count')).toHaveText('2 differences')
        await expect.poll(() => shown(page, 'left')).toEqual([...range(36, 48), ...range(82, 94)])
        await expect.poll(() => shown(page, 'right')).toEqual([...range(36, 48), ...range(82, 94)])
        for (const side of ['left', 'right']) {
            await below(side, 1, 'line 48')
            await below(side, 2, 'line 94')
        }
        // a line edited among those the expanded fold shows makes a change of it: the fold after it is a new one, which
        // the expanded fold holds (expanded) and the collapsed one in it too (collapsed), as IntelliJ's FoldingCache has it
        await page.locator('.sbs-right .view-line').filter({hasText: /^line.47$/}).click()
        await page.keyboard.press('End')
        await page.keyboard.type(' edited')
        await expect(page.locator('#diff-count')).toHaveText('3 differences')
        await expect(zones(page, 'right')).toHaveCount(3)
        for (const side of ['left', 'right']) await below(side, 1, 'line 55')

        // the band of the change at line 90 on the divider, by the left line numbers, and none on the lines around it
        const box = await page.locator('#view-sbs .sbs-divider').boundingBox()
        const y90 = await lineY(page, 'left', 'line 90')
        const plain = await dividerPixel(page, box.x + 30, y90 - 10)
        expect(await dividerPixel(page, box.x + 30, y90 + 10)).not.toEqual(plain)
        expect(await dividerPixel(page, box.x + 30, y90 + 30)).toEqual(plain)
        // its arrow, on its line, reverts it, the caret going there: the lines around the caret stay shown, as IntelliJ
        // keeps the folds around the caret of the editor with the focus open
        await page.mouse.move(box.x + 9, y90 + 10)
        await page.mouse.click(box.x + 9, y90 + 10)
        await expect(page.locator('#diff-count')).toHaveText('2 differences')
        expect(await caretLine(page)).toBe(92)
        await expect(zones(page, 'left')).toHaveCount(1)
    })
})

test('on a phone, a tap on a fold expands it @phone', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('jd.view', '"sbs"'))
    await open(page)
    await expect(zones(page, 'left')).toHaveCount(3)
    const z = await zones(page, 'right').nth(1).boundingBox()
    await page.touchscreen.tap(z.x + 40, z.y + 9)
    await expect.poll(() => shown(page, 'left')).toContain(48)
    await expect.poll(() => shown(page, 'right')).toContain(48)
})

test('a 19,000-line file folds on a phone without freezing it, and a fold expands at once @phone', async ({page}) => {
    test.setTimeout(120000)
    await page.addInitScript(() => localStorage.setItem('jd.view', '"sbs"'))
    // changed every 50 lines
    const code = (v) => lines(19000, (i) => i % 50 === 7 ? `changed ${v} ${i}` : `line ${i}`)
    await open(page, [{filename: 'small.ts', old: 'a\n', new: 'b\n'}, {filename: 'big.ts', old: code('a'), new: code('b')}])
    const longest = async (fn) => {
        await page.evaluate(() => {
            window.jdLongest = 0
            window.jdTasks = new PerformanceObserver((l) => { for (const e of l.getEntries()) window.jdLongest = Math.max(window.jdLongest, e.duration) })
            window.jdTasks.observe({type: 'longtask'})
        })
        await fn()
        return page.evaluate(() => { window.jdTasks.disconnect(); return window.jdLongest })
    }
    const opening = await longest(async () => {
        await page.locator('#btn-drawer').click()
        await page.locator('#tree .tr-file[data-file="big.ts"]').click()
        await ready(page)
        await expect(page.locator('#diff-count')).toHaveText('380 differences')
        await expect(zones(page, 'left').first()).toBeVisible()
    })
    expect(opening).toBeLessThan(2000)
    const expanding = await longest(async () => {
        const z = await zones(page, 'right').first().boundingBox()
        await page.touchscreen.tap(z.x + 40, z.y + 9)
        await expect.poll(() => shown(page, 'right')).toContain(3)
    })
    expect(expanding).toBeLessThan(500)
})
