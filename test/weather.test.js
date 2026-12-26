'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const W = require('../weather.js');
const fixtures = require('../fixtures/open-meteo.js');

const root = path.join(__dirname, '..');
const place = W.cleanPlace(fixtures.waco.results[0]);

test('city names are escaped in the search address', () => {
    const url = new URL(W.geocodeUrl(' São Paulo & x=1#<b> '));
    assert.equal(url.host, 'geocoding-api.open-meteo.com');
    assert.equal(url.searchParams.get('name'), 'São Paulo & x=1#<b>');
    assert.equal(url.searchParams.has('x'), false);
    assert.equal(url.hash, '');
});

test('every icon the page can ask for exists', () => {
    for (let code = 0; code < 100; code++) {
        for (const isDay of [true, false]) {
            assert.ok(fs.existsSync(path.join(root, W.describe(code, isDay).icon)), `code ${code}`);
        }
    }
});

test('unknown weather codes get the default icon', () => {
    for (const code of [null, undefined, 42, 'constructor', '__proto__']) {
        assert.deepEqual(W.describe(code), { text: 'Unknown conditions', icon: 'icons/default.svg' });
    }
});

test('clear nights do not show a sun', () => {
    assert.equal(W.describe(0, true).icon, 'icons/sunny.png');
    assert.equal(W.describe(0, false).icon, 'icons/clear-night.svg');
    assert.equal(W.describe(63, false).icon, 'icons/rainy.png');
});

test('places with the same name can be told apart', () => {
    assert.deepEqual(W.parsePlaces(fixtures.springfields).map(W.placeLabel), [
        'Springfield, Missouri, United States',
        'Springfield, Massachusetts, United States',
        'Springfield, Delaware, Pennsylvania, United States',
        'Springfield, Bucks, Pennsylvania, United States'
    ]);
});

test('no match and broken answers give an empty list', () => {
    for (const json of [fixtures.nothing, null, {}, { results: 'x' }, { results: [null, {}, { name: 'A' }] }]) {
        assert.deepEqual(W.parsePlaces(json), []);
    }
});

test('a city state does not repeat its own name', () => {
    const singapore = W.cleanPlace({ id: 1, name: 'Singapore', country: 'Singapore', latitude: 1.29, longitude: 103.85 });
    assert.equal(W.placeLabel(singapore), 'Singapore');
});

test('the forecast address asks for the place in its own time zone', () => {
    const query = new URL(W.forecastUrl(place)).searchParams;
    assert.equal(query.get('latitude'), '31.54933');
    assert.equal(query.get('timezone'), 'auto');
    assert.match(query.get('daily'), /temperature_2m_max.*precipitation_probability_max/);
});

test('five days start today, and 24 hours start with the current hour', () => {
    const { days, hours, now } = W.parseForecast(fixtures.forecast());
    assert.deepEqual(days.map((d) => d.date), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    assert.deepEqual([days[1].high, days[1].low, days[1].rain], [18.9, 9.2, 80]);
    assert.equal(days[4].rain, null);
    assert.equal(hours.length, 24);
    assert.equal(hours[0].time, '2026-12-30T22:00');
    assert.equal(hours[23].time, '2026-12-31T21:00');
    assert.equal(now.isDay, false);
});

test('an answer without the needed parts is an error, missing series are not', () => {
    for (const json of [null, {}, { error: true, reason: 'x' }, { current: {}, hourly: {}, daily: {} }]) {
        assert.throws(() => W.parseForecast(json), /does not understand/);
    }
    const partial = fixtures.forecast();
    delete partial.hourly.precipitation_probability;
    assert.equal(W.parseForecast(partial).hours[0].rain, null);
});

test('temperatures and wind convert, and never read -0', () => {
    assert.equal(W.formatTemp(0, 'F'), '32°');
    assert.equal(W.formatTemp(-40, 'F'), '-40°');
    assert.equal(W.formatTemp(-0.3, 'C'), '0°');
    assert.equal(W.formatTemp(null, 'C'), '--');
    assert.equal(W.formatWind(16.09344, 'F'), '10 mph');
    assert.equal(W.formatWind(16.09344, 'C'), '16 km/h');
});

test('times read the place clock, not the visitor clock', () => {
    assert.equal(W.formatHour('2026-12-30T00:00'), '12 AM');
    assert.equal(W.formatHour('2026-12-30T12:00'), '12 PM');
    assert.equal(W.formatClock('2026-12-30T22:05'), '10:05 PM');
    assert.equal(W.formatDay('2027-01-01', '2026-12-30'), 'Fri, Jan 1');
    assert.equal(W.formatDay('2026-12-30', '2026-12-30'), 'Today');
});

test('recent cities: newest first, no repeats, six at most', () => {
    let list = [];
    for (let i = 0; i < 9; i++) list = W.addRecent(list, W.cleanPlace({ id: i, name: `City ${i}`, latitude: i, longitude: i }));
    assert.deepEqual(list.map((p) => p.id), [8, 7, 6, 5, 4, 3]);
    list = W.addRecent(list, list[3]);
    assert.deepEqual(list.map((p) => p.id), [5, 8, 7, 6, 4, 3]);
});

test('recent cities survive a round trip, and damaged storage is ignored', () => {
    assert.deepEqual(W.readRecent(JSON.stringify([place])), [place]);
    for (const text of [null, '', '{', '{"a":1}', '[1,null,{"name":"x"}]', '[{"name":"x","latitude":900,"longitude":0}]']) {
        assert.deepEqual(W.readRecent(text), []);
    }
});

test('the page credits Open-Meteo and loads nothing from other sites', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert.match(html, /<a href="https:\/\/open-meteo\.com\/">/);
    for (const [, target] of html.matchAll(/(?:src|<link[^>]*href)="([^"]+)"/g)) {
        assert.ok(!/^(\/|https?:)/.test(target), `${target} must be a relative path to work under a subpath`);
        assert.ok(fs.existsSync(path.join(root, target)), target);
    }
});
