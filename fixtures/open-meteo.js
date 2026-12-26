// Made-up numbers in the response shape documented at open-meteo.com/en/docs.
'use strict';

const springfields = {
    results: [
        { id: 4409896, name: 'Springfield', latitude: 37.21533, longitude: -93.29824, elevation: 396, feature_code: 'PPLA2', country_code: 'US', timezone: 'America/Chicago', population: 166810, country: 'United States', admin1: 'Missouri', admin2: 'Greene' },
        { id: 4951788, name: 'Springfield', latitude: 42.10148, longitude: -72.58981, elevation: 21, feature_code: 'PPLA2', country_code: 'US', timezone: 'America/New_York', population: 154341, country: 'United States', admin1: 'Massachusetts', admin2: 'Hampden' },
        { id: 1, name: 'Springfield', latitude: 40.1, longitude: -75.3, country_code: 'US', country: 'United States', admin1: 'Pennsylvania', admin2: 'Delaware' },
        { id: 2, name: 'Springfield', latitude: 40.4, longitude: -75.2, country_code: 'US', country: 'United States', admin1: 'Pennsylvania', admin2: 'Bucks' }
    ],
    generationtime_ms: 0.7
};

const waco = {
    results: [{ id: 4739526, name: 'Waco', latitude: 31.54933, longitude: -97.14667, country_code: 'US', timezone: 'America/Chicago', country: 'United States', admin1: 'Texas', admin2: 'McLennan' }],
    generationtime_ms: 0.5
};

const nothing = { generationtime_ms: 0.4 };

// A place where it is 22:15 on 30 December, so 24 hours run past midnight and New Year is in the forecast.
function forecast({ start = '2026-12-30', now = '2026-12-30T22:15', days = 6 } = {}) {
    const dates = Array.from({ length: days }, (_, i) =>
        new Date(Date.parse(start + 'T00:00Z') + i * 86400000).toISOString().slice(0, 10));
    const times = dates.flatMap((date) =>
        Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, '0')}:00`));
    const codes = [2, 63, 95, 73, 0, 45];
    return {
        latitude: 31.55, longitude: -97.15, generationtime_ms: 0.1, utc_offset_seconds: -21600,
        timezone: 'America/Chicago', timezone_abbreviation: 'GMT-6', elevation: 144,
        current_units: { time: 'iso8601', interval: 'seconds', temperature_2m: '°C' },
        current: { time: now, interval: 900, temperature_2m: 12.3, apparent_temperature: 10.1, relative_humidity_2m: 71, wind_speed_10m: 14.8, weather_code: 2, is_day: 0 },
        hourly_units: { time: 'iso8601', temperature_2m: '°C' },
        hourly: {
            time: times,
            temperature_2m: times.map((_, i) => 10 + Math.round(60 * Math.sin((i % 24 - 9) / 24 * 2 * Math.PI)) / 10),
            precipitation_probability: times.map((_, i) => (i * 7) % 90),
            weather_code: times.map((_, i) => codes[Math.floor(i / 5) % codes.length]),
            is_day: times.map((_, i) => (i % 24 >= 7 && i % 24 < 18 ? 1 : 0))
        },
        daily_units: { time: 'iso8601', temperature_2m_max: '°C' },
        daily: {
            time: dates,
            temperature_2m_max: [16.2, 18.9, 14, 3.1, 9.4, 11].slice(0, days),
            temperature_2m_min: [4.4, 9.2, 6.6, -4.2, -0.3, 2].slice(0, days),
            precipitation_probability_max: [5, 80, 95, 60, null, 10].slice(0, days),
            weather_code: codes.slice(0, days)
        }
    };
}

module.exports = { springfields, waco, nothing, forecast };
