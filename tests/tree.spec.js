// The file tree draws only the rows in view: a compare of two big folders lists tens of thousands of files
import {test, expect} from './fixture.js'

test('a tree of 90,000 files draws the rows in view, opens and closes a folder at once, and scrolls to a file', async ({page}) => {
    await page.goto('/')
    const r = await page.evaluate(async () => {
        const {FileTree} = await import('/js/tree.js')
        const el = document.createElement('div')
        el.className = 'tree'
        el.style.cssText = 'position:fixed;top:0;left:0;width:300px;height:600px;z-index:9;background:#222'
        document.body.append(el)
        const files = []
        for (let a = 0; a < 30; a++) for (let b = 0; b < 30; b++) for (let c = 0; c < 100; c++)
            files.push({path: `d${a}/e${b}/f${c}.php`, status: 'modified'})
        const tree = new FileTree(el, {onSelect: () => {}})
        window.bigTree = tree
        let t = performance.now()
        tree.setFiles(files)
        const build = performance.now() - t
        const drawn = el.querySelectorAll('.tr').length
        t = performance.now()
        el.querySelector('[data-dir^="d0|"]').click()
        const toggle = performance.now() - t
        const afterClose = el.querySelector('.tree-rows').offsetHeight
        tree.select('d29/e29/f99.php')
        return {build, drawn, toggle, afterClose, rows: tree.list.length}
    })
    expect(r.drawn).toBeLessThan(200)
    expect(r.toggle).toBeLessThan(250)
    // d0 closed: its 30 folders and 3,000 files are not listed
    expect(r.rows).toBe(1 + 30 + 900 + 90000 - 30 - 3000)
    const last = page.locator('.tree .tr-file.sel')
    await expect(last).toHaveAttribute('data-file', 'd29/e29/f99.php')
    await expect(last).toBeInViewport()
    // scrolled back to the top, the first rows are drawn again
    await page.evaluate(() => { window.bigTree.el.scrollTop = 0 })
    await expect(page.locator('.tree [data-dir^="d1|"]')).toBeVisible()
})
