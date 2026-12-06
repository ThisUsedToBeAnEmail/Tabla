# Tabla API

Everything is reached through the one global, `Tabla`.

- [Making a table](#making-a-table)
- [Options](#options)
- [Columns](#columns)
- [Rows from a server](#rows-from-a-server)
- [Paging](#paging)
- [Selection](#selection)
- [Buttons and export](#buttons-and-export)
- [Showing and hiding columns](#showing-and-hiding-columns)
- [Column profiles](#column-profiles)
- [Totals](#totals)
- [Formatting from values](#formatting-from-values)
- [The row menu](#the-row-menu)
- [Filters](#filters)
- [Narrow screens](#narrow-screens)
- [Live rows](#live-rows)
- [Methods](#methods)
- [Events](#events)
- [Renderers](#renderers)
- [Languages](#languages)
- [Adapters](#adapters)
- [Icons](#icons)
- [Custom properties](#custom-properties)

## Making a table

```js
var table = Tabla.init('#people', options);
```

`Tabla.init(target, options)` takes a selector or an element, a `<table>` or any container,
and returns the table. A second call on the same element returns the table already there.

| Call | What it gives |
|---|---|
| `Tabla.init(target, options)` | A new table, or the one already on the element |
| `Tabla.getInstance(idOrElement)` | The table of an id, a selector or an element, or `null` |
| `Tabla.destroy(idOrElement)` | Destroys that table |
| `Tabla.destroyAll()` | Destroys every table on the page |
| `Tabla.getAll()` | A `Map` of id to table |
| `Tabla.version` | `'0.1.0'` |
| `Tabla.defaults` | The default options. Assign to one to change it for tables made afterwards |
| `Tabla.columnDefaults` | The default column options |
| `Tabla.settings.debug` | `true` writes Tabla's own progress lines to the console |

## Options

The defaults are shown.

```js
{
  // Rows
  data: null,              // an array of row objects
  ajax: null,              // { url }
  ajaxUrl: null,           // the url alone
  rowId: 'id',             // the key of a row's identity, or a function of the row
  tableName: null,         // names stored settings and the export file
  dataSrc: null,           // function(response) returning the rows
  extraAjaxData: null,     // sent with every request

  columns: [],

  // Paging
  paging: true,
  pagingType: 'pages',     // 'pages', 'simple', 'loadmore', 'cursor'
  pageLength: 25,
  lengthMenu: [[10, 25, 50, 100, -1], [10, 25, 50, 100, 'All']],
  lengthChange: true,

  // Searching
  searching: true,
  searchDelay: 300,        // ms after the last key
  fuzzySearch: false,      // letters in order with gaps match
  fuzzyThreshold: 0.3,     // 0 to 1, the least score that counts

  // Sorting
  ordering: true,
  order: [[0, 'asc']],     // [[column index, 'asc' or 'desc'], ...]
  multiSort: false,

  // Server
  serverSide: false,
  processing: true,        // a veil over the rows while a request is out

  // Selection
  select: false,           // false, true or 'single', 'multi', 'os'
  selectAllCheckbox: false,

  // Layout
  responsive: true,        // true, false or { stack: 480 }
  scrollX: false,
  scrollY: null,           // a CSS height
  fixedHeader: true,       // the header stays while the rows scroll
  striped: true,
  hover: true,
  bordered: true,
  compact: false,

  // Text, in the active language unless set
  emptyMessage: 'No data available',
  ariaLabel: 'Data table',
  infoTemplate: 'Showing {start} to {end} of {total} entries',
  noticeDuration: 5000,    // ms a notice under the table stays

  // Callbacks
  initComplete: null,      // function(table)
  drawCallback: null,      // function(table)
  rowCallback: null,       // function(row, data, index)
  createdRow: null,        // function(row, data, dataIndex)
  onRowClick: null,        // function(data, row)
  onSelect: null,          // function(selectedData, table)
  onDeselect: null,        // function(deselectedData, table)
  onOrder: null,           // function(order, table)
  onPage: null,            // function(page, table)
  onSearch: null,          // function(query, table)
  onError: null,           // function(error, table)

  debug: false
}
```

The feature options (`buttons`, `columnProfiles`, `aggregations`, `conditionalFormatting`,
`contextMenu`, `filters`, `advancedFilter`, `liveBinding`, `websocket`, `animations`,
`accessibility`) each have a section below.

## Columns

```js
{
  data: 'user.name',        // the row's key, dotted paths reach inside objects
  title: 'Name',
  name: null,               // sent to a server as the column's name, defaults to data
  type: 'string',           // a renderer by name, see Renderers
  render: null,             // function(value, type, row) returning HTML for type 'display'
  className: '',
  width: null,              // a CSS width
  orderable: true,
  searchable: true,
  visible: true,
  defaultContent: '',       // shown for null and undefined
  responsivePriority: undefined,   // 1 stays longest, see Narrow screens
  createdCell: null         // function(cell, value, row, rowIndex, colIndex)
}
```

`render` is called with `type` `'display'` to draw the cell, and with `'sort'` or `'filter'`
for the value to sort and search on. HTML it returns is put in the page as it is, so
escape what came from a person: `Tabla.escapeHtml(value)`.

A table keeps its own copy of each column definition. The objects you pass are left as
they were.

## Rows from a server

```js
Tabla.init('#orders', { serverSide: true, ajaxUrl: '/api/orders', columns: [...] });
```

Each draw is a `GET`:

```
/api/orders?draw=3&page=2&limit=25&search=berg&sort=[{"column":"total","dir":"desc"}]
```

plus every key of `extraAjaxData`. The answer is JSON:

```json
{ "data": [ ... ], "total": 240 }
```

The rows are read from `data`, or from the key named by `tableName`, or by your `dataSrc`.
The count is read from `total`, `recordsTotal` or `recordsFiltered`.

A request that is still out when the next one starts is cancelled. A failed request
calls `onError`, fires `tabla:error`, and shows a notice under the table.

## Paging

| `pagingType` | Controls |
|---|---|
| `'pages'` | Previous, numbered pages with gaps, next |
| `'simple'` | Previous, "Page 2 of 5", next |
| `'loadmore'` | A button that adds the next page under the rows shown |
| `'cursor'` | With `serverSide`: sends `cursor` and reads `nextCursor` or `next_cursor` from the answer |

```js
table.page(3);              // also 'next', 'previous', 'first', 'last'
table.page();               // { page, pages, start, end, length, recordsTotal, recordsFiltered }
table.pageLength(50);       // -1 for all
table.loadMore();
table.getPagination();      // the pager drawing the controls
```

A new page length keeps the first row shown in view.

The pager also works alone, on any list: `Tabla.Pagination.init(container, options)`.

## Selection

```js
Tabla.init('#people', { select: 'multi', selectAllCheckbox: true, onSelect: function(rows) { } });

table.select([1, 2]);
table.deselect(1);
table.toggleSelect(3);
table.selectAll();
table.deselectAll();
table.getSelectedIds();
table.getSelectedData();
```

`'single'` holds one row. `'multi'` adds a checkbox column. `'os'` selects as a file
manager does: a click takes one row, Ctrl or Cmd adds, Shift takes a range.

## Buttons and export

```js
buttons: {
  container: '#tools',       // where to draw them, the table's toolbar by default
  colvis: true,              // a Columns menu
  export: ['csv', 'json'],   // also 'xlsx'
  items: [
    { text: 'Refresh', icon: 'refresh', action: function(event, table) { table.reload(); } },
    { type: 'separator' },
    { text: 'More', dropdown: [
      { text: 'Print', action: function(event, table) { window.print(); } }
    ] }
  ]
}
```

A button takes `text`, `icon`, `title`, `id`, `className`, `disabled`, `action` and
`enabled`, a function of the table that is asked after each change of selection.

```js
table.export('csv', { filename: 'people' });
table.addButton({ text: 'Archive', action: fn });
table.getButton('Archive');
table.setButtonEnabled('Archive', false);
table.removeButton('Archive');
```

Excel export uses SheetJS when the page has its `XLSX` global.

## Showing and hiding columns

```js
table.hideColumn('salary');
table.showColumn('salary');
table.toggleColumn('salary');
table.setVisibleColumns(['name', 'team']);
table.getVisibleColumns();
```

A column hidden this way, or defined with `visible: false`, stays hidden through paging,
sorting and changes of width.

## Column profiles

A profile is a named set of columns. The table draws a menu of them, and a person can
save the columns in view as a profile of their own, kept in `localStorage`.

```js
columnProfiles: {
  enabled: true,
  storageKey: 'people_profiles',
  buttonSelector: null,       // a button of yours to open the menu from
  defaultProfile: 'Everything',
  profiles: [
    { name: 'Everything', description: 'All columns', columns: ['id', 'name', 'team', 'salary'] },
    { name: 'Pay', columns: ['name', 'salary'] }
  ]
}
```

```js
table.getProfiles();
table.getActiveProfile();
table.applyProfile('Pay');
table.saveProfile('Mine', 'My columns');
table.deleteProfile('Mine');
table.exportProfiles();        // JSON
table.importProfiles(json);
```

## Totals

```js
aggregations: {
  enabled: true,
  position: 'footer',          // 'footer', 'header', 'both'
  columns: {
    salary: [{ type: 'sum', label: 'Total' }, { type: 'avg', label: 'Average' }],
    id: 'count'
  }
}
```

The types are `sum`, `avg`, `min`, `max`, `count`, `countDistinct`, `median` and `custom`.
Totals follow the search, and are written as the active language writes numbers.

```js
table.getAggregations();
table.getAggregation('salary', 'sum');
table.addAggregation('score', { type: 'avg' });
table.removeAggregation('score', 'avg');
table.showAggregations(false);
table.recalculateAggregations();
table.exportAggregations();
```

## Formatting from values

```js
conditionalFormatting: {
  enabled: true,
  rules: [
    { id: 'late', target: 'row', condition: function(row) { return row.days > 30; }, className: 'late' },
    { id: 'bar', target: 'cell', column: 'score', type: 'dataBar',
      dataBar: { min: 0, max: 100, color: '#0969da', showValue: true } },
    { id: 'heat', target: 'cell', column: 'load', type: 'colorScale',
      colorScale: { min: { value: 'auto', color: '#e7f5ff' }, max: { value: 'auto', color: '#1971c2' } } },
    { id: 'trend', target: 'cell', column: 'change', type: 'iconSet',
      iconSet: { position: 'left', icons: [
        { operator: '>', value: 0, icon: 'arrowUp', color: 'green' },
        { operator: '<', value: 0, icon: 'arrowDown', color: 'red' }
      ] } }
  ]
}
```

A row rule takes `condition`, then `className` and `style`. The operators of an icon set
are `==`, `!=`, `>`, `>=`, `<`, `<=`, `contains` and `between`. `'auto'` reads the least
or greatest value of the column.

```js
table.addFormattingRule(rule);
table.updateFormattingRule('late', { className: 'overdue' });
table.setFormattingRuleEnabled('late', false);
table.removeFormattingRule('late');
table.getFormattingRules();
table.clearFormattingRules();
```

## The row menu

```js
contextMenu: {
  enabled: true,
  items: [
    { id: 'open', label: 'Open', icon: 'eye', action: function(row, table, selectedRows) { } },
    { id: 'move', label: 'Move to', submenu: [ { id: 'a', label: 'Team A', action: fn } ] },
    { type: 'divider' },
    { id: 'remove', label: 'Remove', icon: 'trash',
      enabled: function(row, selectedRows, table) { return !row.locked; }, action: fn }
  ],
  dynamicItems: function(row, selectedRows, table) { return []; },
  selectOnContextMenu: true,
  onOpen: function(row, items) { },
  onSelect: function(itemId, row, selectedRows) { },
  onClose: function() { }
}
```

It opens on a right click, on a long press of a touch screen (`longPressDelay`, 550 ms),
and on Shift+F10 or the Menu key with a row focused. It is walked with the arrow keys.
Enter chooses, Escape closes.

```js
table.showContextMenu(rowId, x, y);
table.closeContextMenu();
table.addContextMenuItem(item);
table.removeContextMenuItem('open');
table.setContextMenuEnabled(false);
```

The menu is also there for any other use: `Tabla.ContextMenu.show(x, y, { items, onSelect })`.

## Filters

Filters add parameters to the requests of a `serverSide` table.

```js
filters: {
  custom: [
    { selector: '#status', paramName: 'status' }       // a select, an input or a checkbox
  ],
  dateRange: {
    enabled: true,
    selector: '#dates',          // two date and time inputs are drawn here
    columnSelector: '#dateColumn',
    columns: [{ value: 'created_at', label: 'Created' }],
    defaultRange: 'last7days'    // 'today', 'yesterday', 'last7days', 'last30days', 'thisMonth', 'allTime'
  },
  client: {
    enabled: true,
    selector: '#owner',          // a select
    paramName: 'owner_id',
    mode: 'multi',               // or 'single'
    options: [{ id: 7, name: 'Acme' }],
    remote: { url: '/api/owners' }
  }
}
```

The date range sends `date_column`, `date_from` and `date_to` as `YYYY-MM-DD HH:mm:ss`.

```js
table.setFilter('status', 'open');
table.clearFilter('status');
table.clearAllFilters();
table.getFilters();
```

`advancedFilter: { enabled: true }` opens a filter builder that the page supplies through
`Tabla.use('advancedFilter', builder)`. See Adapters.

## Narrow screens

A column with a `responsivePriority` is folded away when the table's own width, not the
window's, falls under a threshold. 1 is the most important.

| Table width | Priorities shown |
|---|---|
| over 1280 px | all |
| to 1280 px | 1 to 6 |
| to 1024 px | 1 to 5 |
| to 768 px | 1 to 4 |
| to 640 px | 1 to 3 |
| to 480 px | 1 and 2 |

A column with no priority always shows. When a column is folded away each row gets an
expand button that lists the folded values under it.

`responsive: { stack: 480 }` goes further: under that width each row is drawn as a card,
every value beside its column's title. `table.isStacked()` says whether it is.

## Live rows

```js
liveBinding: {
  enabled: true,
  source: 'websocket',          // 'ajax', 'websocket', 'eventsource', 'custom'
  ajax: { url: '/api/people', interval: 30000 },
  websocket: { url: 'wss://example.org/rows', channels: ['people'], retryDelay: 3000 },
  eventsource: { url: '/api/people/stream' },
  onConnect: function() { },
  onDisconnect: function(reason) { }
}
```

A WebSocket message is JSON with a `type`:

| Message | Effect |
|---|---|
| `{ "type": "update", "data": { "id": 2, ... } }` | The row is changed, or added when new |
| `{ "type": "insert", "data": { ... } }` | The same |
| `{ "type": "delete", "id": 2 }` | The row is removed |
| `{ "type": "batch", "updates": [ ... ] }` | Several at once |
| `{ "type": "refresh" }` | The table loads again |

On every connect one `{ "type": "subscribe", "channel": name }` is sent for each channel,
or what `subscribeMessage(channel)` returns. A dropped connection is opened again, a little
later each time, unless `reconnect` is `false`.

With `source: 'custom'` the page feeds the table itself:

```js
table.pushUpdate({ id: 2, name: 'Jun Weber', salary: 101000 });
table.pushDelete(2);
```

```js
table.isLiveConnected();
table.getLiveStatus();
table.pauseLiveBinding();
table.resumeLiveBinding();
table.refreshLive();
table.destroyLiveBinding();
```

Named events are another way in. `websocket: { enabled: true, events: { create: 'person:new',
update: 'person:changed', delete: 'person:gone', refresh: 'people:reload' } }` listens for
those names, and the page publishes them: `Tabla.emit('person:changed', row)`.

## Methods

Every method that changes the table returns it, so calls chain.

### Rows

| Method | What it does |
|---|---|
| `setData(rows)` | Replaces the rows |
| `getData()` | The rows |
| `addData(rows)` | Adds one row or several |
| `updateData(id, changes)` | Changes a row |
| `removeData(ids)` | Removes rows |
| `clearData()` | Removes every row |
| `reload(resetPaging)` | Loads from the server again |
| `draw(resetPaging)` | Draws again from the rows held |
| `recalculate()` | Works out the responsive layout again |
| `destroy()` | Takes the table apart and gives the element back |

### Searching and sorting

| Method | What it does |
|---|---|
| `search(query)` | Searches. With no argument, the query in use |
| `clearSearch()` | Clears it |
| `setupGlobalSearch(selector)` | Binds an input outside the table to its search |
| `order(newOrder)` | Sorts by `[[index, dir], ...]`. With no argument, the order in use |
| `clearSort()` | Removes all sorting |

### Rows in motion

| Method | What it does |
|---|---|
| `highlightRow(id, type)` | Flashes a row: `'update'`, `'create'`, `'success'`, `'warning'`, `'error'` |
| `highlightRows(ids, type)` | Flashes several |
| `insertRowAnimated(row, options)` | Adds a row and fades it in |
| `updateRowAnimated(row)` | Changes a row and flashes it |
| `removeRowAnimated(id, callback)` | Fades a row out and removes it |
| `removeRowsAnimated(ids, callback)` | The same for several, one after another |

`animations: { enabled: true, highlightDuration: 2000, removeDuration: 300, insertDuration: 300 }`
sets the timings. A system set to reduce motion gets none.

The methods of selection, paging, columns, profiles, totals, formatting, the row menu,
filters, live rows and buttons are listed in their sections above.

## Events

A table tells the page what happened three ways at once:

```js
Tabla.on('tabla:draw', function(detail) { detail.table; });          // every table
wrapper.addEventListener('tabla.draw', function(event) { event.detail.table; });   // one table, bubbling
Tabla.init('#people', { onDraw: function(detail, table) { } });     // one table, as an option
```

`Tabla.on` returns a function that stops listening. `Tabla.once` and `Tabla.off` are there too.

| Event | When |
|---|---|
| `init` | A table is made |
| `draw` | The rows were drawn |
| `load` | Rows arrived from the server |
| `error` | A request failed. `detail.error` |
| `notice` | The table has something to tell the person. `detail.kind`, `detail.message` |
| `page` | The page changed. `detail.page`, `detail.info` |
| `order` | The sort changed. `detail.order` |
| `columnToggle`, `columnVisibility` | A column was shown or hidden |
| `profileChange` | A column profile was applied |
| `breakpointChange` | The table crossed a width threshold |
| `stack` | The table became cards, or a table again. `detail.stacked` |
| `aggregationsCalculated` | The totals were worked out. `detail.aggregations` |
| `rowCreated`, `rowUpdated`, `rowDeleted` | A named row event changed a row |
| `liveUpdate`, `livePaused`, `liveResumed`, `liveDestroyed` | Live rows |
| `advancedFilterChange`, `advancedFilterClear`, `filterUrlCopied` | The filter builder |
| `destroy` | A table was destroyed |

The pager fires `tabla:pagination:change` and its DOM twin `tabla.pagination.change`.

Two more are not about one table. `tabla:warning` and `tabla:error` carry every warning
and error Tabla writes to the console, as `{ level, message, args }`, so a page can
collect them.

## Renderers

A column asks for a renderer with `type`, or by hand to pass it options:

```js
{ data: 'price', type: 'currency' }
{ data: 'price', render: Tabla.renderers.currency({ currency: 'EUR', decimals: 0 }) }
```

| Name | Options | Draws |
|---|---|---|
| `text` | `bold`, `className`, `prefix`, `suffix`, `emptyValue` | Escaped text |
| `bold` | as `text` | Escaped text in `<strong>` |
| `number` | `decimals`, `locale`, `emptyValue` | A number as the language writes it |
| `currency` | `currency` (`'USD'`), `decimals`, `locale` | Money |
| `percent` | `decimals` (1), `ratio`, `locale` | 12.5 as "12.5%", or 0.125 with `ratio` |
| `date`, `dateOnly` | `format`, `locale` | A day, in a `<time>` element |
| `datetime` | `format`, `locale` | A day and a time |
| `boolean`, `yesNo` | `yes`, `no` | A word, in the active language |
| `badgeMap(map)` | `map`: value to `{ label, tone }` | A label. Tones: `neutral`, `info`, `success`, `warning`, `danger` |
| `truncate` | `length` (50) | Cut text, the whole of it in the title |
| `link` | `href` (a pattern with `{value}`, or a function of value and row), `target` | A link. An address that is not http, https, mailto, tel or a path is shown as text |

Each escapes the value it is given. Add one by assigning it:

```js
Tabla.renderers.rating = function(options) {
  return function(value, type) {
    return type === 'display' ? Tabla.escapeHtml(value) + ' / 5' : value;
  };
};
```

## Languages

| Call | What it does |
|---|---|
| `Tabla.locale()` | The active tag, `null` for English |
| `Tabla.locale('fr')` | Switches. Strings come from `Tabla.addLocale`, and `'fr-CA'` falls back to `'fr'` |
| `Tabla.locale('fr', messages)` | Switches and adds strings |
| `Tabla.locale(null)` | English again |
| `Tabla.addLocale(code, messages)` | Keeps a language's strings for later |
| `Tabla.text(key, english, params)` | A string in the active language, `{placeholders}` filled |
| `Tabla.onLocaleChange(fn)` | Calls `fn(code)` on every switch. Returns a function that stops it |

A string with a count is a set of plural forms, picked by the language's own rule:

```js
Tabla.addLocale('fr', { 'table.countSelected': { one: '{count} sélectionné', other: '{count} sélectionnés' } });
```

Dates and numbers follow the same tag. The keys are the ones in `locales/fr.js`.

## Adapters

`Tabla.use(name, implementation)` hands a table one of the page's own widgets.
`Tabla.use(name, null)` takes it back. `Tabla.use(name)` reads what is set.

| Name | It is asked for | Without it |
|---|---|---|
| `api` | `get(url, query, options)` returning a promise of the parsed JSON | `fetch` |
| `toast` | `error(message)`, `success(message)`, `info(message)` | A notice under the table |
| `modal` | `prompt({ title, message, placeholder, confirmText, onConfirm })` | The browser's `prompt` |
| `contextMenu` | `show(x, y, { items, className, onSelect, onHide })`, `hide()` | `Tabla.ContextMenu` |
| `comboBox` | `init(select, options)`, `getInstance(select)` with `getValue`, `setValue`, `clear` | The `<select>` itself |
| `datePicker` | `create(element, options)` with `getRange()`, `setRange(start, end)`. It calls `options.onChange` | Two date and time inputs |
| `advancedFilter` | `init(button, options)`. It calls `options.onApply(params)` and `options.onClear()` | The option is set aside with a warning |
| `socket` | `subscribe(channel, handler)`, `on`, `off`, `isConnected`, `isInitialized`, `init`, `connect` | A WebSocket of the table's own |
| `keyboard` | `register({ key, shift, handler, scope, description })` returning a function that removes it | The table listens for its own keys |
| `focusManager` | `registerRegion({ name, element, order })` | Nothing |
| `actionRegistry` | `getActions(name, { row, selectedRows, table })` returning menu items | The items of `contextMenu.items` |
| `emptyState` | `html({ icon, title, compact })` | A line with the empty message |

## Icons

`Tabla.icons` holds the icons by name, each the path of a 16 by 16 drawing, and
`Tabla.icon(name, className)` returns the SVG markup of one. Wherever an option takes
an `icon`, one of these names draws it inline. Any other string is taken as class
names, for a page that has an icon font of its own.

`plus` `minus` `times` `check` `search` `columns` `filter` `cog` `save` `pointer` `upload`
`download` `file` `sheet` `chevronDown` `chevronRight` `ellipsis` `copy` `eye` `eyeOff`
`trash` `edit` `sortUp` `sortDown` `refresh` `link` `info` `warning` `arrowUp` `arrowDown`
`arrowRight` `circle` `star` `print`

Add one with `Tabla.icons.heart = 'M8 14 ...'`.

## Custom properties

Set on `:root`, or on any element to restyle the tables inside it.

| Property | Light | What it colours |
|---|---|---|
| `--tabla-bg` | `#ffffff` | The table |
| `--tabla-bg-secondary` | `#f6f8fa` | The header, buttons, totals |
| `--tabla-bg-elevated` | `#ffffff` | Menus |
| `--tabla-bg-hover` | `#eaeef2` | A menu item under the pointer |
| `--tabla-text` | `#1f2328` | Text |
| `--tabla-text-secondary` | `#57606a` | Lesser text |
| `--tabla-text-muted` | `#656d76` | Labels, placeholders |
| `--tabla-border` | `#d0d7de` | Lines |
| `--tabla-accent` | `#0969da` | Focus, the current page, bars |
| `--tabla-accent-rgb` | `9, 105, 218` | The accent as three numbers, for tints |
| `--tabla-accent-contrast` | `#ffffff` | Text on the accent |
| `--tabla-success`, `--tabla-warning`, `--tabla-danger`, `--tabla-info` | | Badges, notices, live status |
| `--tabla-stripe` | `#f6f8fa` | Every other row |
| `--tabla-row-hover` | accent at 8% | The row under the pointer |
| `--tabla-row-flash` | | A row that just changed |
| `--tabla-mark-bg`, `--tabla-mark-text` | | The part of a cell that matches the search |
| `--tabla-font`, `--tabla-font-mono` | system fonts | |
| `--tabla-font-size`, `--tabla-font-size-sm`, `--tabla-font-size-xs` | `0.9375rem`, `0.875rem`, `0.75rem` | |
| `--tabla-space-xs`, `-sm`, `-md`, `-lg` | `6px`, `12px`, `16px`, `24px` | Padding and gaps |
| `--tabla-radius-sm`, `--tabla-radius`, `--tabla-radius-lg` | `4px`, `6px`, `8px` | Corners |
| `--tabla-control-height` | `36px` | Buttons and fields |
| `--tabla-tap-min` | `44px` | The least size of a control on a touch screen |
| `--tabla-focus-color`, `--tabla-focus-width` | accent, `2px` | The focus ring |
| `--tabla-shadow` | | Under menus |

Dark sets the same properties under `[data-theme="dark"]` and `.tabla-dark`, and under
`prefers-color-scheme: dark` when the root element says neither `data-theme="light"` nor
`.tabla-light`.
