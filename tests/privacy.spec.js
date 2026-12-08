import {test, expect} from './fixture.js'
import {CONTENT_SECURITY_POLICY} from '../worker/headers.js'

test('the privacy policy: at /privacy, under the policy, in the theme chosen, linked from the start page', async ({page}) => {
    const problems = []
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()) })
    const res = await page.goto('./privacy')
    expect(res.status()).toBe(200)
    expect(res.headers()['content-security-policy']).toBe(CONTENT_SECURITY_POLICY)
    await expect(page).toHaveTitle('Privacy · jetdiff')
    await expect(page.locator('.updated')).toHaveText(/^Last updated: /)
    for (const h of ['jetdiff.com, the app', 'Sign in with GitHub', 'The jetdiff connector for Claude', 'jetdiff\'s server and its host', 'Changes and contact'])
        await expect(page.locator('h2', {hasText: h})).toBeVisible()
    await expect(page.locator('a[href="mailto:palash@shaders.app"]')).toBeVisible()
    // no theme chosen: the device's; a theme chosen in jetdiff: its own, light or dark
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(await bg()).toBe('rgb(247, 248, 250)')
    await page.emulateMedia({colorScheme: 'dark'})
    expect(await bg()).toBe('rgb(43, 45, 48)')
    await page.evaluate(() => localStorage.setItem('jd.theme', '"intellij-light"'))
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    expect(await bg()).toBe('rgb(247, 248, 250)')
    await page.emulateMedia({colorScheme: 'light'})
    await page.evaluate(() => localStorage.setItem('jd.theme', '"intellij-dark"'))
    await page.reload()
    expect(await bg()).toBe('rgb(43, 45, 48)')
    expect(problems).toEqual([])

    await page.goto('./')
    await page.locator('#land-tab-learn').click()
    await page.locator('.land-link', {hasText: 'Privacy'}).click()
    await expect(page).toHaveURL(/\/privacy$/)
})
