// The start page's link field
import {test, expect, ready, PR} from './fixture.js'

test('typing a link, the field completes https://github.com/ and then the repositories opened before; Tab takes it', async ({page}) => {
    await page.goto('./')
    const input = page.locator('#open-input')
    await input.click()
    await page.keyboard.type('h')
    await expect(input).toHaveValue('https://github.com/')
    // the completion is selected: typing goes on over it
    await page.keyboard.type('tt')
    await expect(input).toHaveValue('https://github.com/')
    expect(await input.evaluate((el) => [el.selectionStart, el.selectionEnd])).toEqual([3, 19])
    await page.keyboard.press('Tab')
    await expect(input).toBeFocused()
    expect(await input.evaluate((el) => el.selectionStart)).toBe(19)
    const [owner, repo, number] = PR.split('/')
    await page.keyboard.type(`${owner}/${repo}/pull/${number}`)
    await page.keyboard.press('Enter')
    await ready(page)

    await page.goto('./')
    await input.click()
    await page.keyboard.type('github.com/r')
    await expect(input).toHaveValue(`github.com/${owner}/${repo}`)
    // a deletion is left as it is
    await page.keyboard.press('Backspace')
    await expect(input).toHaveValue('github.com/r')
    // a shorthand that is no prefix of a link is not completed
    await input.fill('')
    await page.keyboard.type(`${owner}/`)
    await expect(input).toHaveValue(`${owner}/`)
})
