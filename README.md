# vinnu8.github.io

Personal portfolio of **Vineeta Arya** — co-founder of **KryvNexus Technologies**, Computer Engineering student & developer.

Static site, no build step, hosted on GitHub Pages.

## Files

- `index.html` — page markup and content
- `styles.css` — dark theme, layout, responsive styles, animations
- `script.js` — mobile nav, scroll reveals, sticky project deck, live GitHub stats & contribution calendar

## Live data

The activity section and hero stats are fetched at runtime:

- Profile stats (`public_repos`, `followers`) from `api.github.com/users/vinnu8`
- Contributions + calendar from `github-contributions-api.jogruber.de` (with a fallback API and an honest offline state)

## Local preview

```powershell
python -m http.server 8000
# open http://localhost:8000
```
