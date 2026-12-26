# Weather Dashboard

Current weather, the next 24 hours and a 5-day forecast for any city. It is a plain web page with no build step, no account and no API key.

![The dashboard showing made-up test data for Waco](docs/screenshot.png)

## What it does
- **City search** with suggestions. Places that share a name are listed with their region and country, so you can pick the right one.
- **Current conditions**: temperature, feels like, wind and humidity, with the local time of the place.
- **Next 24 hours**, hour by hour, with the chance of rain or snow.
- **5-day forecast** with the high, the low and the chance of rain or snow for each day.
- **°F and °C**. The page starts in °F and remembers your choice. Wind follows it, in mph or km/h.
- **Use my location**, only when you press the button. Coordinates are rounded to about a kilometre and are not saved.
- **Recent cities**, kept in your browser. The last one loads when you come back.
- **Light and dark mode**. It follows your system until you choose.
- Works with a keyboard, a screen reader and a phone.

## Run it
Download or clone the repo and open `index.html` in a browser. That is all.

```bash
git clone https://github.com/Dakotahernandez/weather-dashboard.git
```

If your browser does not share a location with pages opened from disk, serve the folder instead with `python3 -m http.server` and open http://localhost:8000.

## Put it on GitHub Pages
1. On GitHub, open the repo's **Settings**, then **Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Choose the `master` branch and the `/ (root)` folder, then **Save**.
4. After a minute or two the page is at https://dakotahernandez.github.io/weather-dashboard/

## Files
| File | What is in it |
| --- | --- |
| `index.html`, `style.css` | The page and its look |
| `script.js` | Search box, requests, and putting results on the page |
| `weather.js` | Addresses, reading answers, units and dates. No page or network code, so it can be tested alone |
| `icons/` | Weather icons. The SVG files were drawn for this project. `dust.png` and `tornado.png` are not used now, because Open-Meteo has no codes for them |

## Tests
```bash
node --test
```

This needs Node 22 or newer and installs nothing. A second set drives the real page in Chrome with made-up weather answers:

```bash
npm install --no-save playwright-core@1.63.0
node browser/check-page.js
```

GitHub Actions runs both on every pull request.

## Data and limits
[Weather data by Open-Meteo.com](https://open-meteo.com/), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). City search uses [GeoNames](https://www.geonames.org/) data through Open-Meteo.

The free service is for non-commercial use, up to 10,000 requests a day. A site with ads or subscriptions counts as commercial and needs a paid plan. See the [terms](https://open-meteo.com/en/terms).
