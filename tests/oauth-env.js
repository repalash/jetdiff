// What the tests' Worker (playwright.config.js) and the sign-in tests share: the key that seals the MCP connector's
// tokens, and the fake GitHub (tests/fake-github.mjs) that stands in for github.com and api.github.com.
export const TEST_PORT = +(process.env.TEST_PORT || 4173)
export const FAKE_GITHUB = `http://127.0.0.1:${TEST_PORT + 5}`
export const TEST_KEY = Buffer.alloc(32, 7).toString('base64')
export const OLD_KEY = Buffer.alloc(32, 9).toString('base64')
// the token the fake GitHub's API takes for the user, and its GitHub App
export const GITHUB_TOKEN = 'ghu_tests'
export const CLIENT = {id: 'test-client', secret: 'test-secret'}
// the tests' MCP client, in place of Claude's (MCP_TEST_CLIENTS)
export const TEST_CLIENT_ID = `${FAKE_GITHUB}/client.json`
export const TEST_REDIRECT = `${FAKE_GITHUB}/callback`
export const TEST_CLIENTS = JSON.stringify({[TEST_CLIENT_ID]: {redirects: [TEST_REDIRECT]}, [`${FAKE_GITHUB}/loopback.json`]: {loopback: true}})
