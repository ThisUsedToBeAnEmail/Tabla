# Tabla

A data table for the browser. One script, one stylesheet, nothing else to load.

```html
<link rel="stylesheet" href="tabla.css">
<table id="people"></table>
<script src="tabla.js"></script>
<script>
  var table = Tabla.init('#people', {
    columns: [
      { data: 'id', title: 'ID' },
      { data: 'name', title: 'Name' },
      { data: 'salary', title: 'Salary', type: 'currency' }
    ],
    data: [
      { id: 1, name: 'Ada Berg', salary: 54000 },
      { id: 2, name: 'Jun Weber', salary: 100000 }
    ]
  });
</script>
```

Rows come from an array, or from a server a page at a time:

```js
Tabla.init('#orders', {
  serverSide: true,
  ajaxUrl: '/api/orders',
  columns: [
    { data: 'id', title: 'Order' },
    { data: 'customer', title: 'Customer' },
    { data: 'total', title: 'Total', type: 'currency' }
  ]
});
```

## What a table does

- Sorts on one column or several, searches as you type, with fuzzy matching on request
- Pages by number, by previous and next, by a Load more button or by a server cursor
- Selects one row or many, with a checkbox column and Shift and Ctrl clicks
- Shows and hides columns, and saves sets of columns as named profiles
- Totals a column under the rows: sum, average, minimum, maximum, count, median
- Draws bars, colour scales and icons in cells from their values
- Opens a row menu on right click, Shift+F10 or a long press, with submenus
- Folds columns away on a narrow screen behind an expand button, or turns rows into cards
- Takes live rows by polling, Server-Sent Events, a WebSocket or your own calls
- Exports CSV and JSON, and Excel when the page has SheetJS
- Filters by a select, a date range, or a filter builder of your own
- Announces changes to screen readers and is worked from the keyboard
- Light and dark from one set of CSS custom properties
- English built in, French in `locales/fr.js`, any language through `Tabla.locale`

## Files

| File | What it is |
|---|---|
| `tabla.js` | The table. ES5, runs as it is, adds one global: `Tabla` |
| `tabla.css` | Its stylesheet, light and dark |
| `locales/fr.js` | French strings |
| `demo/index.html` | Four tables that show the features, with a theme and a language picker |
| `docs/api.md` | Every option, method, event and custom property |
| `test/` | The tests, a page to run them in and their harness |
| `bin/tabla-test.js` | Runs the tests in a headless Chrome |
| `bin/tabla-shot.js` | Takes pictures of a page at chosen widths and themes |

## The demo

Serve this directory and open `demo/index.html`:

```sh
npm start
```

That runs `python3 -m http.server 8000`. Any static file server does the same job.

## Themes

Light is the default. Put `data-theme="dark"` on the `<html>` element for dark, or leave
it off and a table follows the system setting. Every colour, space and radius is a custom
property, so a few lines restyle every table on a page:

```css
:root {
  --tabla-accent: #b4003c;
  --tabla-accent-rgb: 180, 0, 60;
  --tabla-radius: 2px;
}
```

## Languages

```html
<script src="locales/fr.js"></script>
<script>Tabla.locale('fr');</script>
```

Another language is a set of strings by key:

```js
Tabla.addLocale('de', { 'table.all': 'Alle', 'common.searchPlaceholder': 'Suchen...' });
Tabla.locale('de');
```

A key with no string in the active language shows its English.

## Your own widgets

A table draws its own menus, selects and notices. A page that has widgets of its own
hands them over and every table uses them:

```js
Tabla.use('toast', { error: function(message) { myToasts.show(message); } });
Tabla.use('modal', { prompt: function(options) { myDialog.ask(options); } });
```

The slots are `comboBox`, `contextMenu`, `datePicker`, `advancedFilter`, `modal`, `toast`,
`keyboard`, `focusManager`, `actionRegistry`, `emptyState`, `api` and `socket`.
`docs/api.md` says what each is asked to do.

## Tests

```sh
npm test
```

This starts a headless Chrome, runs the tests of `test/` and prints one line:

```
tabla-test: 542 passed, 0 failed, 0 skipped, 542 in all, 8.1 s
```

It needs Node 22 or later and a Chrome or Chromium on the machine (`CHROME=/path/to/chrome`
names one). Nothing is installed. The same tests run in any browser from
`test/index.html`, which is the place to watch one fail.

```sh
node bin/tabla-test.js --files table,pagination
node bin/tabla-test.js --filter "sort"
```

A new test file goes in `test/` and its name in `test/manifest.js`.

## Browsers

Tabla is written in ES5 and uses `fetch`, `Promise`, `Set`, `Map`, `classList`,
`Element.closest` and CSS custom properties. `ResizeObserver` and `IntersectionObserver`
are used where the browser has them.

## Licence

MIT. See `LICENSE`.
