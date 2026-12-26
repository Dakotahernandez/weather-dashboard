// Drives the real page in Chrome, with Open-Meteo answered from fixtures/open-meteo.js.
// Needs playwright-core and an installed Chrome:
//   npm install --no-save playwright-core@1.63.0
//   node browser/check-page.js [folder for screenshots]
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const fixtures = require('../fixtures/open-meteo.js');

const root = path.join(__dirname, '..');
const shots = process.argv[2];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

// Like GitHub Pages: the site sits in a folder named after the repo.
const server = http.createServer((request, response) => {
    const name = new URL(request.url, 'http://x').pathname.replace(/^\/weather-dashboard\//, '') || 'index.html';
    const file = path.join(root, name);
    if (!request.url.startsWith('/weather-dashboard/') || !file.startsWith(root) || !fs.existsSync(file)) {
        response.writeHead(404).end();
        return;
    }
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' }).end(fs.readFileSync(file));
});

const json = (body, status = 200) => ({
    status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body)
});

async function main() {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = `http://127.0.0.1:${server.address().port}/weather-dashboard/`;
    const browser = await chromium.launch({ channel: 'chrome' });
    let failed = 0;

    async function check(name, options, steps) {
        const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1000, height: 900 }, colorScheme: 'light', ...options });
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        const problems = [];
        const mock = { asked: [], geocode: null, forecast: null };
        page.on('pageerror', (error) => problems.push(error.message));
        await context.route(/open-meteo\.com\/v1/, async (route) => {
            const url = new URL(route.request().url());
            mock.asked.push(url);
            const kind = url.host.startsWith('geocoding') ? 'geocode' : 'forecast';
            if (mock[kind]) return mock[kind](route, url);
            if (kind === 'forecast') return route.fulfill(json(fixtures.forecast()));
            const query = url.searchParams.get('name').toLowerCase();
            return route.fulfill(json(query.startsWith('sp') ? fixtures.springfields
                : query.startsWith('wa') ? fixtures.waco : fixtures.nothing));
        });
        try {
            await steps(page, mock, context);
            assert.deepEqual(problems, [], 'script errors');
            console.log(`ok   ${name}`);
        } catch (error) {
            failed++;
            console.log(`FAIL ${name}\n${error.stack}`);
        }
        await context.close();
    }

    const shot = async (page, name) => {
        if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
    };
    const text = (page, selector) => page.locator(selector).innerText();
    const search = async (page, name) => {
        await page.fill('#city-input', name);
        await page.press('#city-input', 'Enter');
    };
    const noSidewaysScroll = async (page) =>
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page scrolls sideways');

    for (const [name, url] of [['Pages subpath', address], ['opened from disk', pathToFileURL(path.join(root, 'index.html')).href]]) {
        await check(`${name}: search, forecast, units, theme, reload`, {}, async (page, mock) => {
            await page.goto(url);
            assert.equal(mock.asked.length, 0, 'nothing is requested before a search');
            await search(page, 'Waco');
            await page.waitForSelector('#results:not([hidden])');
            assert.match(await text(page, '#weather-info'), /Waco[\s\S]*Texas, United States[\s\S]*10:15 PM[\s\S]*54°F[\s\S]*Partly cloudy[\s\S]*50°[\s\S]*9 mph[\s\S]*71%/);
            assert.equal(await page.locator('#hours li').count(), 24);
            assert.equal(await page.locator('#forecast li').count(), 5);
            assert.match(await text(page, '#forecast li:nth-child(2)'), /Thu, Dec 31[\s\S]*66°[\s\S]*49°[\s\S]*80% rain/);
            assert.match(await text(page, '#forecast li:nth-child(4)'), /60% snow/);
            assert.ok(await page.evaluate(() => [...document.images].every((img) => img.complete && img.naturalWidth > 0)), 'icons load');
            await shot(page, `${name === 'Pages subpath' ? 'desktop' : 'disk'}-light`);

            const before = mock.asked.length;
            await page.click('#unit-toggle');
            assert.match(await text(page, '#weather-info'), /12°C[\s\S]*15 km\/h/);
            assert.equal(mock.asked.length, before, 'switching units asks for nothing');
            await page.click('#theme-toggle');
            await shot(page, `${name === 'Pages subpath' ? 'desktop' : 'disk'}-dark`);
            await page.reload();
            await page.waitForSelector('#results:not([hidden])');
            assert.match(await text(page, '#weather-info'), /Waco[\s\S]*12°C/);
            assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
        });
    }

    await check('suggestions work from the keyboard', {}, async (page) => {
        await page.goto(address);
        await page.focus('#city-input');
        await page.keyboard.type('Springf');
        await page.waitForSelector('#suggestions li');
        assert.equal(await page.getAttribute('#city-input', 'aria-expanded'), 'true');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        assert.equal(await page.getAttribute('#city-input', 'aria-activedescendant'), 'option-1');
        await shot(page, 'suggestions');
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#suggestions').isVisible(), false);
        await page.keyboard.press('Enter'); // several matches: asks which one
        await page.waitForSelector('#option-0[aria-selected="true"]');
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('Enter');
        await page.waitForSelector('#results:not([hidden])');
        assert.match(await text(page, '#weather-info'), /Bucks, Pennsylvania/);
        assert.match(await text(page, '#status'), /Showing weather for Springfield/);
    });

    await check('suggestions work with a click, and leaving the box closes them', {}, async (page) => {
        await page.goto(address);
        await page.fill('#city-input', 'spr');
        await page.click('#option-1');
        await page.waitForSelector('#results:not([hidden])');
        assert.match(await text(page, '#weather-info'), /Massachusetts/);
        await page.fill('#city-input', 'spr');
        await page.waitForSelector('#suggestions li');
        await page.keyboard.press('Tab');
        assert.equal(await page.locator('#suggestions').isVisible(), false);
    });

    await check('recent cities: listed, chosen, cleared', {}, async (page) => {
        await page.goto(address);
        await search(page, 'Waco');
        await page.waitForSelector('#recent-list li');
        await search(page, 'Spring');
        await page.click('#option-0');
        await page.waitForFunction(() => document.querySelectorAll('#recent-list li').length === 2);
        await page.click('#recent-list li:nth-child(2) button');
        await page.waitForFunction(() => document.querySelector('#place-name').textContent === 'Waco');
        await page.click('#recent-clear');
        assert.equal(await page.locator('#recent').isVisible(), false);
        await page.reload();
        assert.equal(await page.locator('#results').isVisible(), false);
    });

    await check('errors: no match, outage, retry, odd answers', {}, async (page, mock) => {
        await page.goto(address);
        await search(page, '<img src=x onerror=alert(1)>');
        await page.waitForSelector('#error:not([hidden])');
        assert.match(await text(page, '#error-text'), /No place found for "<img src=x/);
        assert.equal(await page.locator('#error img').count(), 0);

        await search(page, 'Waco');
        await page.waitForSelector('#results:not([hidden])');
        mock.forecast = (route) => route.abort();
        await search(page, 'Waco');
        await page.waitForSelector('#error:not([hidden])');
        assert.match(await text(page, '#error-text'), /Could not reach/);
        assert.equal(await page.locator('#results').isVisible(), false, 'old weather is hidden');
        await shot(page, 'error');

        mock.forecast = (route) => route.fulfill(json({ error: true, reason: 'x' }, 429));
        await page.click('#retry');
        await page.waitForFunction(() => /too many requests/.test(document.querySelector('#error-text').textContent));
        mock.forecast = (route) => route.fulfill(json({ hello: 1 }));
        await page.click('#retry');
        await page.waitForFunction(() => /does not understand/.test(document.querySelector('#error-text').textContent));
        mock.forecast = null;
        await page.click('#retry');
        await page.waitForSelector('#results:not([hidden])');
        assert.equal(await page.locator('#error').isVisible(), false);
    });

    await check('a slow answer for the first city does not replace the second', {}, async (page, mock) => {
        await page.goto(address);
        let release;
        const gate = new Promise((resolve) => { release = resolve; });
        mock.forecast = async (route) => { await gate; await route.fulfill(json(fixtures.forecast())).catch(() => {}); };
        await search(page, 'Waco');
        await page.waitForFunction(() => /Loading weather for Waco/.test(document.querySelector('#status').textContent));
        mock.forecast = null;
        await search(page, 'Spring');
        await page.click('#option-0');
        await page.waitForFunction(() => document.querySelector('#place-name')?.textContent === 'Springfield');
        release();
        await page.waitForTimeout(200);
        assert.equal(await text(page, '#place-name'), 'Springfield');
    });

    await check('names from the service are shown as text', {}, async (page, mock) => {
        const place = { ...fixtures.waco.results[0], name: '<b id=bad>Waco</b>', admin1: '<img src=x>' };
        mock.geocode = (route) => route.fulfill(json({ results: [place] }));
        await page.goto(address);
        await search(page, 'Waco');
        await page.waitForSelector('#results:not([hidden])');
        assert.equal(await page.locator('#bad, #weather-info .place-detail img').count(), 0);
    });

    await check('location: only after the button, rounded, not stored',
        { geolocation: { latitude: 31.549333, longitude: -97.146669 }, permissions: ['geolocation'] }, async (page, mock) => {
            await page.goto(address);
            await page.waitForTimeout(200);
            assert.equal(mock.asked.length, 0);
            await page.click('#locate');
            await page.waitForSelector('#results:not([hidden])');
            assert.equal(mock.asked[0].searchParams.get('latitude'), '31.55');
            assert.match(await text(page, '#weather-info'), /Your location/);
            assert.equal(await page.evaluate(() => localStorage.getItem('weather.recent')), null);
        });

    await check('location refused', { permissions: [] }, async (page) => {
        await page.addInitScript(() => {
            navigator.geolocation.getCurrentPosition = (ok, bad) => bad({ code: 1 });
        });
        await page.goto(address);
        await page.click('#locate');
        await page.waitForSelector('#error:not([hidden])');
        assert.match(await text(page, '#error-text'), /Location is blocked/);
    });

    for (const width of [320, 390]) {
        await check(`phone, ${width} wide`, { viewport: { width, height: 800 }, colorScheme: 'dark', hasTouch: true }, async (page) => {
            await page.goto(address);
            assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
            await noSidewaysScroll(page);
            await search(page, 'Spring');
            await page.waitForSelector('#suggestions li');
            await noSidewaysScroll(page);
            await page.click('#option-0');
            await page.waitForSelector('#results:not([hidden])');
            await noSidewaysScroll(page);
            await shot(page, `phone-${width}`);
        });
    }

    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
