import base from './playwright.config';
export default { ...base, testDir: './e2e-shots', testMatch: /shots\.spec\.ts/ };
