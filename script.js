(function () {
    'use strict';

    const W = window.Weather;
    const $ = (id) => document.getElementById(id);
    const REQUEST_TIMEOUT = 15000;
    const TYPING_PAUSE = 250;

    const input = $('city-input');
    const list = $('suggestions');

    let recent = W.readRecent(load('recent'));
    let unit = load('unit') === 'C' ? 'C' : 'F';
    let shown = null;       // { place, forecast } on screen
    let options = [];       // places in the suggestion list
    let active = -1;        // highlighted suggestion
    let typingTimer = 0;
    let searchRequest = null;
    let forecastRequest = null;
    let retry = null;
    let locating = false;   // waiting for the browser to share a location

    // Storage can be missing or blocked, for example in private windows.
    function load(key) {
        try { return localStorage.getItem('weather.' + key); } catch { return null; }
    }
    function save(key, value) {
        try { localStorage.setItem('weather.' + key, value); } catch { /* the page works without it */ }
    }

    // Builds an element. Text always goes in as text, never as HTML.
    function el(tag, props = {}, ...children) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(props)) {
            if (key === 'text') node.textContent = value;
            else if (key === 'onclick') node.addEventListener('click', value);
            else node.setAttribute(key, value);
        }
        node.append(...children);
        return node;
    }

    // ---- Network ----

    async function getJson(url, controller) {
        const timer = setTimeout(() => controller.abort('timeout'), REQUEST_TIMEOUT);
        try {
            const response = await fetch(url, { signal: controller.signal });
            if (response.status === 429) {
                throw new Error('The weather service is getting too many requests. Try again in a minute.');
            }
            if (!response.ok) throw new Error(`The weather service answered with an error (${response.status}).`);
            return await response.json();
        } catch (error) {
            if (controller.signal.reason === 'timeout') throw new Error('The weather service took too long to answer.');
            if (error instanceof TypeError) throw new Error('Could not reach the weather service. Check your connection.');
            if (error instanceof SyntaxError) throw new Error('The weather service sent an answer this page does not understand.');
            throw error;
        } finally {
            clearTimeout(timer);
        }
    }

    // ---- Messages ----

    function say(text) {
        $('status').textContent = text;
    }

    function showError(text, again) {
        say('');
        retry = again || null;
        $('error-text').textContent = text;
        $('retry').hidden = !again;
        $('error').hidden = false;
    }

    function clearError() {
        $('error').hidden = true;
        $('error-text').textContent = '';
    }

    // ---- City search ----

    function cancelSearch() {
        clearTimeout(typingTimer);
        searchRequest?.abort('replaced');
        searchRequest = null;
    }

    function closeSuggestions() {
        options = [];
        active = -1;
        list.hidden = true;
        list.replaceChildren();
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
    }

    function openSuggestions(places) {
        closeSuggestions();
        options = places;
        list.replaceChildren(...places.map((place, i) => el('li', {
            id: `option-${i}`,
            role: 'option',
            'aria-selected': 'false',
            onclick: () => choose(place)
        }, el('span', { class: 'option-name', text: place.name }), ' ',
        el('span', { class: 'option-detail', text: W.placeDetail(place) }))));
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
    }

    function highlight(index) {
        if (!options.length) return;
        list.children[active]?.setAttribute('aria-selected', 'false');
        active = (index + options.length) % options.length;
        const item = list.children[active];
        item.setAttribute('aria-selected', 'true');
        item.scrollIntoView({ block: 'nearest' });
        input.setAttribute('aria-activedescendant', item.id);
    }

    // submitted is true for Enter or the button, false while someone is still typing.
    async function search(submitted) {
        cancelSearch();
        const name = input.value.trim();
        if (name.length < 2) {
            closeSuggestions();
            if (submitted) showError('Type at least two letters of a city name.');
            return;
        }
        const request = searchRequest = new AbortController();
        if (submitted) {
            clearError();
            say('Looking up places…');
        }
        try {
            const places = W.parsePlaces(await getJson(W.geocodeUrl(name), request));
            if (request !== searchRequest) return;
            searchRequest = null;
            if (!places.length) {
                closeSuggestions();
                if (submitted) showError(`No place found for "${name}". Check the spelling, or try a larger city nearby.`);
                else say('No matching places yet.');
                return;
            }
            if (submitted && places.length === 1) return choose(places[0]);
            // The visitor moved on while the answer was on its way.
            if (!submitted && document.activeElement !== input) return;
            openSuggestions(places);
            clearError();
            say(places.length === 1 ? '1 matching place.'
                : `${places.length} matching places. Pick one from the list.`);
            if (submitted) {
                input.focus();
                highlight(0);
            }
        } catch (error) {
            if (request !== searchRequest) return;
            searchRequest = null;
            closeSuggestions();
            showError(error.message, () => search(true));
        }
    }

    function choose(place) {
        cancelSearch();
        closeSuggestions();
        input.value = '';
        showWeather(place);
    }

    // ---- Forecast ----

    // remember is false for "use my location", so coordinates are not stored.
    async function showWeather(place, remember = true) {
        locating = false;
        forecastRequest?.abort('replaced');
        const request = forecastRequest = new AbortController();
        clearError();
        say(`Loading weather for ${W.placeLabel(place)}…`);
        $('results').setAttribute('aria-busy', 'true');
        try {
            const forecast = W.parseForecast(await getJson(W.forecastUrl(place), request));
            if (request !== forecastRequest) return;
            shown = { place, forecast };
            if (remember) {
                recent = W.addRecent(recent, place);
                save('recent', JSON.stringify(recent));
                renderRecent();
            }
            render();
            say(`Showing weather for ${W.placeLabel(place)}.`);
        } catch (error) {
            if (request !== forecastRequest) return;
            // Hide the old city, so an error for one place never sits above another place's weather.
            shown = null;
            $('results').hidden = true;
            showError(`${W.placeLabel(place)}: ${error.message}`, () => showWeather(place, remember));
        } finally {
            if (request === forecastRequest) $('results').removeAttribute('aria-busy');
        }
    }

    function icon(code, isDay, size) {
        const { text, icon: src } = W.describe(code, isDay);
        return el('img', { class: 'weather-icon', src, alt: text, title: text, width: size, height: size });
    }

    function render() {
        if (!shown) return;
        const { place, forecast } = shown;
        const { now, hours, days, zone } = forecast;
        const today = now.time.slice(0, 10);
        const temp = (value) => W.formatTemp(value, unit);
        const fact = (name, value) => el('div', {}, el('dt', { text: name }), el('dd', { text: value }));

        const heading = [el('h2', { id: 'place-name', text: place.name })];
        const detail = W.placeDetail(place);
        if (detail) heading.push(el('p', { class: 'place-detail', text: detail }));

        $('weather-info').replaceChildren(
            el('div', {}, ...heading,
                el('p', { class: 'as-of', text: `As of ${W.formatClock(now.time)} ${zone} local time`.replace('  ', ' ') })),
            el('div', { class: 'now' },
                icon(now.code, now.isDay, 72),
                el('p', { class: 'now-temp', text: temp(now.temp) + unit }),
                el('p', { class: 'now-text', text: W.describe(now.code, now.isDay).text })),
            el('dl', { class: 'facts' },
                fact('Feels like', temp(now.feels)),
                fact('Wind', W.formatWind(now.wind, unit)),
                fact('Humidity', W.formatPercent(now.humidity)))
        );
        // The text next to the big icon already says it.
        $('weather-info').querySelector('img').alt = '';

        $('hours').replaceChildren(...hours.map((hour, i) => el('li', {},
            el('span', { class: 'when', text: i === 0 ? 'Now' : W.formatHour(hour.time) }),
            icon(hour.code, hour.isDay, 36),
            el('span', { class: 'temp', text: temp(hour.temp) }),
            rain(hour.rain, hour.code))));

        $('forecast').replaceChildren(...days.map((day) => el('li', { class: 'forecast-day' },
            el('h3', { text: W.formatDay(day.date, today) }),
            icon(day.code, true, 44),
            el('span', { class: 'day-text', 'aria-hidden': 'true', text: W.describe(day.code).text }),
            el('span', { class: 'temps' },
                el('span', { class: 'sr-only', text: 'High ' }),
                el('span', { class: 'temp', text: temp(day.high) }),
                el('span', { class: 'sr-only', text: ', low ' }),
                el('span', { class: 'low', text: temp(day.low) })),
            rain(day.rain, day.code))));

        $('results').hidden = false;
    }

    // The service gives one chance for rain and snow together, so the word follows the weather code.
    function rain(value, code) {
        const word = W.describe(code).icon.includes('snow') ? ' snow' : ' rain';
        return el('span', { class: 'rain' },
            el('span', { text: W.formatPercent(value) }),
            el('span', { class: 'rain-word', text: word }));
    }

    // ---- Recent cities ----

    function renderRecent() {
        $('recent').hidden = recent.length === 0;
        $('recent-list').replaceChildren(...recent.map((place) => el('li', {},
            el('button', { type: 'button', title: W.placeLabel(place), text: place.name, onclick: () => choose(place) },
                el('span', { class: 'sr-only', text: `, ${W.placeDetail(place)}` })))));
    }

    // ---- Location ----

    function useLocation() {
        cancelSearch();
        closeSuggestions();
        clearError();
        if (!navigator.geolocation) {
            showError('This browser cannot share a location. Search for a city instead.');
            return;
        }
        locating = true;
        say('Asking your browser for your location…');
        // Picking a city in the meantime wins over a late answer.
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => locating && showWeather({
                id: null,
                name: 'Your location',
                region: '',
                country: '',
                // Two decimals is about a kilometre, which is enough for weather.
                latitude: Number(coords.latitude.toFixed(2)),
                longitude: Number(coords.longitude.toFixed(2))
            }, false),
            (error) => locating && showError(error.code === 1
                ? 'Location is blocked for this page. Allow it in your browser, or search for a city.'
                : 'Your location could not be found. Search for a city instead.'),
            { timeout: 15000, maximumAge: 600000 }
        );
    }

    // ---- Units and theme ----

    function renderUnit() {
        $('unit-toggle').textContent = unit === 'F' ? 'Show °C' : 'Show °F';
    }

    const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

    function isDark() {
        const saved = load('theme');
        return saved ? saved === 'dark' : systemDark.matches;
    }

    function renderTheme() {
        document.documentElement.dataset.theme = isDark() ? 'dark' : 'light';
        $('theme-toggle').textContent = isDark() ? 'Light mode' : 'Dark mode';
    }

    // ---- Events ----

    input.addEventListener('input', () => {
        cancelSearch();
        // Old suggestions no longer match what is typed, so Enter must not pick one.
        closeSuggestions();
        typingTimer = setTimeout(() => search(false), TYPING_PAUSE);
    });

    input.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown' && options.length) highlight(active + 1);
        else if (event.key === 'ArrowUp' && options.length) highlight(active < 0 ? -1 : active - 1);
        else if (event.key === 'Escape' && options.length) closeSuggestions();
        else return;
        event.preventDefault();
    });

    // Keep focus in the box while a suggestion is being clicked, so blur does not close the list first.
    list.addEventListener('mousedown', (event) => event.preventDefault());
    input.addEventListener('blur', closeSuggestions);

    $('search-form').addEventListener('submit', (event) => {
        event.preventDefault();
        if (active >= 0) choose(options[active]);
        else search(true);
    });
    $('retry').addEventListener('click', () => retry?.());
    $('locate').addEventListener('click', useLocation);
    $('recent-clear').addEventListener('click', () => {
        recent = [];
        save('recent', '[]');
        renderRecent();
        input.focus();
        say('Recent cities cleared.');
    });
    $('unit-toggle').addEventListener('click', () => {
        unit = unit === 'F' ? 'C' : 'F';
        save('unit', unit);
        renderUnit();
        render();
    });
    $('theme-toggle').addEventListener('click', () => {
        save('theme', isDark() ? 'light' : 'dark');
        renderTheme();
    });
    systemDark.addEventListener('change', renderTheme);

    renderTheme();
    renderUnit();
    renderRecent();
    if (recent.length) showWeather(recent[0]);
    else say('Search for a city to see its weather.');
})();
