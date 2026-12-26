// Everything here is plain data in, plain data out: no page, no network.
// Loaded by index.html as window.Weather, and by the tests with require().
(function (root) {
    'use strict';

    const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
    const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
    const DAYS = 5;
    const HOURS = 24;
    const MAX_RECENT = 6;

    // WMO weather codes, as listed at https://open-meteo.com/en/docs
    // code: [text, icon by day, icon by night]
    const CODES = {
        0: ['Clear sky', 'sunny.png', 'clear-night.svg'],
        1: ['Mostly clear', 'sunny.png', 'clear-night.svg'],
        2: ['Partly cloudy', 'cloudy.png', 'partly-cloudy-night.svg'],
        3: ['Overcast', 'overcast.svg'],
        45: ['Fog', 'haze.png', 'fog-night.svg'],
        48: ['Freezing fog', 'haze.png', 'fog-night.svg'],
        51: ['Light drizzle', 'rainy.png'],
        53: ['Drizzle', 'rainy.png'],
        55: ['Heavy drizzle', 'rainy.png'],
        56: ['Light freezing drizzle', 'rainy.png'],
        57: ['Freezing drizzle', 'rainy.png'],
        61: ['Light rain', 'rainy.png'],
        63: ['Rain', 'rainy.png'],
        65: ['Heavy rain', 'rainy.png'],
        66: ['Light freezing rain', 'rainy.png'],
        67: ['Freezing rain', 'rainy.png'],
        71: ['Light snow', 'snow.png'],
        73: ['Snow', 'snow.png'],
        75: ['Heavy snow', 'snow.png'],
        77: ['Snow grains', 'snow.png'],
        80: ['Light showers', 'rainy.png'],
        81: ['Showers', 'rainy.png'],
        82: ['Violent showers', 'rainy.png'],
        85: ['Light snow showers', 'snow.png'],
        86: ['Heavy snow showers', 'snow.png'],
        95: ['Thunderstorm', 'thunderstorm.png'],
        96: ['Thunderstorm with hail', 'thunderstorm.png'],
        97: ['Heavy thunderstorm', 'thunderstorm.png'],
        99: ['Thunderstorm with heavy hail', 'thunderstorm.png']
    };

    function describe(code, isDay = true) {
        const entry = Object.hasOwn(CODES, code) ? CODES[code] : null;
        if (!entry) return { text: 'Unknown conditions', icon: 'icons/default.svg' };
        return { text: entry[0], icon: 'icons/' + (isDay ? entry[1] : entry[2] || entry[1]) };
    }

    function isNumber(value) {
        return typeof value === 'number' && Number.isFinite(value);
    }

    // ---- Places ----

    function geocodeUrl(name) {
        const query = new URLSearchParams({ name: name.trim(), count: '8', language: 'en', format: 'json' });
        return `${GEOCODE_URL}?${query}`;
    }

    // The service leaves "results" out when nothing matches.
    function parsePlaces(json) {
        const results = json && Array.isArray(json.results) ? json.results : [];
        const places = results.map(cleanPlace).filter(Boolean);
        // Two places can share city, region and country. Add the county to tell them apart.
        const seen = new Map();
        for (const place of places) seen.set(placeLabel(place), (seen.get(placeLabel(place)) || 0) + 1);
        return places.map((place, i) => {
            const county = results.find((r) => r.id === place.id)?.admin2;
            if (seen.get(placeLabel(place)) < 2 || typeof county !== 'string' || !county) return place;
            return { ...place, region: place.region ? `${county}, ${place.region}` : county };
        });
    }

    // Also used on whatever comes back out of localStorage, so it trusts nothing.
    function cleanPlace(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const { latitude, longitude } = raw;
        if (!isNumber(latitude) || Math.abs(latitude) > 90) return null;
        if (!isNumber(longitude) || Math.abs(longitude) > 180) return null;
        if (typeof raw.name !== 'string' || !raw.name) return null;
        const text = (value) => (typeof value === 'string' ? value : '');
        return {
            id: isNumber(raw.id) ? raw.id : null,
            name: raw.name,
            region: text(raw.region) || text(raw.admin1),
            country: text(raw.country),
            latitude,
            longitude
        };
    }

    function placeDetail(place) {
        return [place.region, place.country].filter((part) => part && part !== place.name).join(', ');
    }

    function placeLabel(place) {
        const detail = placeDetail(place);
        return detail ? `${place.name}, ${detail}` : place.name;
    }

    function samePlace(a, b) {
        if (a.id !== null && b.id !== null) return a.id === b.id;
        return a.latitude === b.latitude && a.longitude === b.longitude;
    }

    function addRecent(list, place) {
        return [place, ...list.filter((other) => !samePlace(other, place))].slice(0, MAX_RECENT);
    }

    function readRecent(text) {
        try {
            const list = JSON.parse(text);
            return Array.isArray(list) ? list.map(cleanPlace).filter(Boolean).slice(0, MAX_RECENT) : [];
        } catch {
            return [];
        }
    }

    // ---- Forecast ----

    // Always asks for Celsius and km/h. The unit switch converts here, with no new request.
    // One extra day so the next 24 hours are covered late in the evening.
    function forecastUrl(place) {
        const query = new URLSearchParams({
            latitude: String(place.latitude),
            longitude: String(place.longitude),
            current: 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day',
            hourly: 'temperature_2m,precipitation_probability,weather_code,is_day',
            daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code',
            timezone: 'auto',
            forecast_days: String(DAYS + 1)
        });
        return `${FORECAST_URL}?${query}`;
    }

    function parseForecast(json) {
        const { current, hourly, daily } = json || {};
        if (!current || typeof current.time !== 'string' || !isNumber(current.temperature_2m) ||
            !Array.isArray(hourly?.time) || !Array.isArray(daily?.time)) {
            throw new Error('The weather service sent an answer this page does not understand.');
        }
        const at = (series, i) => (Array.isArray(series) && isNumber(series[i]) ? series[i] : null);

        // Times are local to the place and written as 2026-12-26T14:15, so they compare as text.
        const thisHour = current.time.slice(0, 13);
        const today = current.time.slice(0, 10);

        const hours = hourly.time
            .map((time, i) => ({
                time,
                temp: at(hourly.temperature_2m, i),
                rain: at(hourly.precipitation_probability, i),
                code: at(hourly.weather_code, i),
                isDay: at(hourly.is_day, i) !== 0
            }))
            .filter((hour) => hour.time.slice(0, 13) >= thisHour)
            .slice(0, HOURS);

        const days = daily.time
            .map((date, i) => ({
                date,
                high: at(daily.temperature_2m_max, i),
                low: at(daily.temperature_2m_min, i),
                rain: at(daily.precipitation_probability_max, i),
                code: at(daily.weather_code, i)
            }))
            .filter((day) => day.date >= today)
            .slice(0, DAYS);

        return {
            zone: typeof json.timezone_abbreviation === 'string' ? json.timezone_abbreviation : '',
            now: {
                time: current.time,
                temp: current.temperature_2m,
                feels: at([current.apparent_temperature], 0),
                humidity: at([current.relative_humidity_2m], 0),
                wind: at([current.wind_speed_10m], 0),
                code: at([current.weather_code], 0),
                isDay: current.is_day !== 0
            },
            hours,
            days
        };
    }

    // ---- Formatting ----

    // "+ 0" turns a rounded -0 into 0, so nobody sees "-0°".
    function formatTemp(celsius, unit) {
        if (!isNumber(celsius)) return '--';
        return `${Math.round(unit === 'F' ? celsius * 9 / 5 + 32 : celsius) + 0}°`;
    }

    function formatWind(kmh, unit) {
        if (!isNumber(kmh)) return '--';
        return unit === 'F' ? `${Math.round(kmh / 1.609344)} mph` : `${Math.round(kmh)} km/h`;
    }

    function formatPercent(value) {
        return isNumber(value) ? `${Math.round(value)}%` : '--';
    }

    // Read the clock from the text itself. new Date(text) would use the visitor's zone.
    function formatHour(time) {
        const hour = Number(time.slice(11, 13));
        return `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
    }

    function formatClock(time) {
        return formatHour(time).replace(' ', `:${time.slice(14, 16)} `);
    }

    function formatDay(date, today) {
        if (date === today) return 'Today';
        const [year, month, day] = date.split('-').map(Number);
        return new Date(Date.UTC(year, month - 1, day))
            .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    }

    const Weather = {
        describe, geocodeUrl, parsePlaces, cleanPlace, placeDetail, placeLabel, addRecent, readRecent,
        forecastUrl, parseForecast, formatTemp, formatWind, formatPercent, formatHour, formatClock, formatDay
    };

    if (typeof module === 'object' && module.exports) module.exports = Weather;
    else root.Weather = Weather;
})(globalThis);
