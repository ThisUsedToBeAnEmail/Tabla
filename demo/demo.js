/**
 * The demo page: four tables, a theme picker and a language picker.
 */
(function(window, document) {
	'use strict';

	var Tabla = window.Tabla;

	// =========================================================================
	// Data, made the same way on every load
	// =========================================================================

	var seed = 20260101;
	function random() {
		seed = (seed * 1664525 + 1013904223) % 4294967296;
		return seed / 4294967296;
	}
	function pick(list) {
		return list[Math.floor(random() * list.length)];
	}
	function pad(n) {
		return n < 10 ? '0' + n : String(n);
	}

	var FIRST = ['Ada', 'Bruno', 'Chen', 'Dalia', 'Emeka', 'Freya', 'Goran', 'Hana', 'Idris', 'Jun', 'Kirra', 'Luca', 'Mina', 'Noor', 'Otto', 'Priya', 'Quinn', 'Rosa', 'Sven', 'Tala'];
	var LAST = ['Abara', 'Berg', 'Costa', 'Dubois', 'Eze', 'Fischer', 'Garcia', 'Hoang', 'Ito', 'Jensen', 'Kaur', 'Lopez', 'Moreau', 'Novak', 'Okafor', 'Petrov', 'Rossi', 'Silva', 'Tanaka', 'Weber'];
	var TEAMS = ['Design', 'Engineering', 'Finance', 'Operations', 'Sales', 'Support'];
	var CITIES = ['Accra', 'Berlin', 'Lima', 'Lyon', 'Osaka', 'Oslo', 'Perth', 'Pune', 'Quito', 'Turin'];

	var people = [];
	for (var i = 1; i <= 64; i++) {
		people.push({
			id: i,
			name: pick(FIRST) + ' ' + pick(LAST),
			team: pick(TEAMS),
			city: pick(CITIES),
			started: (2012 + Math.floor(random() * 14)) + '-' + pad(1 + Math.floor(random() * 12)) + '-' + pad(1 + Math.floor(random() * 28)),
			salary: 38000 + Math.round(random() * 90) * 1000,
			score: Math.round(random() * 100),
			change: Math.round((random() * 30 - 12) * 10) / 10,
			remote: random() > 0.55
		});
	}

	var STATUSES = ['open', 'paid', 'shipped', 'returned'];
	var orders = [];
	for (var j = 1; j <= 240; j++) {
		orders.push({
			id: 5000 + j,
			customer: pick(FIRST) + ' ' + pick(LAST),
			status: pick(STATUSES),
			placed: '2026-' + pad(1 + Math.floor(random() * 11)) + '-' + pad(1 + Math.floor(random() * 28)) + ' ' + pad(Math.floor(random() * 24)) + ':' + pad(Math.floor(random() * 60)) + ':00',
			items: 1 + Math.floor(random() * 9),
			total: Math.round(random() * 90000) / 100 + 5
		});
	}

	// =========================================================================
	// The server this page plays: /demo/api/orders
	// =========================================================================

	var realFetch = window.fetch;
	window.fetch = function(url) {
		var href = typeof url === 'string' ? url : String(url && url.url ? url.url : url);
		if (href.indexOf('/demo/api/orders') === -1) {
			return realFetch.apply(this, arguments);
		}
		var query = new URLSearchParams(href.split('?')[1] || '');
		var rows = orders.slice();

		var status = query.get('status');
		if (status) {
			rows = rows.filter(function(row) { return row.status === status; });
		}
		var from = query.get('date_from');
		var to = query.get('date_to');
		if (from && to) {
			rows = rows.filter(function(row) { return row.placed >= from && row.placed <= to; });
		}
		var search = (query.get('search') || '').toLowerCase();
		if (search) {
			rows = rows.filter(function(row) {
				return row.customer.toLowerCase().indexOf(search) !== -1 || String(row.id).indexOf(search) !== -1;
			});
		}
		var sort = [];
		try { sort = JSON.parse(query.get('sort') || '[]'); } catch (e) { sort = []; }
		if (sort.length) {
			rows.sort(function(a, b) {
				for (var s = 0; s < sort.length; s++) {
					var x = a[sort[s].column], y = b[sort[s].column];
					if (x === y) { continue; }
					return (x < y ? -1 : 1) * (sort[s].dir === 'desc' ? -1 : 1);
				}
				return 0;
			});
		}
		var limit = parseInt(query.get('limit'), 10) || 10;
		var page = parseInt(query.get('page'), 10) || 1;
		var slice = limit < 0 ? rows : rows.slice((page - 1) * limit, page * limit);
		var body = JSON.stringify({ data: slice, total: rows.length, page: page, limit: limit });

		return new Promise(function(resolve) {
			setTimeout(function() {
				resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } }));
			}, 180);
		});
	};

	// =========================================================================
	// The four tables
	// =========================================================================

	var tables = {};

	function note(text) {
		document.getElementById('peopleNote').textContent = text;
	}

	function build() {
		Object.keys(tables).forEach(function(key) {
			tables[key].destroy();
		});
		tables = {};

		tables.people = Tabla.init('#peopleTable', {
			tableName: 'demo_people',
			data: people.map(function(row) { return Object.assign({}, row); }),
			pageLength: 10,
			order: [[1, 'asc']],
			select: 'multi',
			selectAllCheckbox: true,
			columns: [
				{ data: 'id', title: 'ID' },
				{ data: 'name', title: 'Name', responsivePriority: 1 },
				{ data: 'team', title: 'Team', responsivePriority: 3 },
				{ data: 'city', title: 'City', responsivePriority: 6 },
				{ data: 'started', title: 'Started', type: 'date', responsivePriority: 5 },
				{ data: 'salary', title: 'Salary', render: Tabla.renderers.currency({ currency: 'EUR', decimals: 0 }), responsivePriority: 2 },
				{ data: 'score', title: 'Score', responsivePriority: 4 },
				{ data: 'change', title: 'Change', responsivePriority: 4 },
				{ data: 'remote', title: 'Remote', type: 'boolean', responsivePriority: 6 }
			],
			buttons: {
				colvis: true,
				export: ['csv', 'json'],
				items: [
					{
						text: 'Add a person',
						icon: 'plus',
						action: function(event, table) {
							var id = people.length + 1 + Math.floor(Math.random() * 100000);
							table.insertRowAnimated({ id: id, name: 'New Person', team: 'Support', city: 'Oslo', started: '2026-12-01', salary: 41000, score: 50, change: 0, remote: true });
							note('Added row ' + id);
						}
					}
				]
			},
			columnProfiles: {
				enabled: true,
				profiles: [
					{ name: 'Everything', description: 'All nine columns', columns: ['id', 'name', 'team', 'city', 'started', 'salary', 'score', 'change', 'remote'] },
					{ name: 'Pay', description: 'Who earns what', columns: ['name', 'team', 'salary', 'change'] },
					{ name: 'Where', description: 'Who sits where', columns: ['name', 'city', 'remote'] }
				]
			},
			aggregations: {
				enabled: true,
				position: 'footer',
				columns: {
					salary: [{ type: 'sum', label: 'Total' }, { type: 'avg', label: 'Average' }],
					score: { type: 'avg', label: 'Average' }
				}
			},
			conditionalFormatting: {
				enabled: true,
				rules: [
					{ id: 'score-bar', target: 'cell', column: 'score', type: 'dataBar', dataBar: { min: 0, max: 100, showValue: true } },
					{
						id: 'change-arrow', target: 'cell', column: 'change', type: 'iconSet',
						iconSet: {
							position: 'left',
							icons: [
								{ operator: '>', value: 0, icon: 'arrowUp', color: 'var(--tabla-success)' },
								{ operator: '<', value: 0, icon: 'arrowDown', color: 'var(--tabla-danger)' },
								{ operator: '==', value: 0, icon: 'arrowRight', color: 'var(--tabla-text-muted)' }
							]
						}
					}
				]
			},
			contextMenu: {
				enabled: true,
				items: [
					{ id: 'open', label: 'Open', icon: 'eye', action: function(row) { note('Opened ' + row.name); } },
					{ id: 'copy', label: 'Copy the name', icon: 'copy', action: function(row) { note('Copied ' + row.name); } },
					{
						id: 'move', label: 'Move to', icon: 'arrowRight',
						submenu: TEAMS.map(function(team) {
							return { id: 'move-' + team, label: team, action: function(row, table) {
								table.updateRowAnimated(Object.assign({}, row, { team: team }));
								note(row.name + ' moved to ' + team);
							} };
						})
					},
					{ type: 'divider' },
					{ id: 'remove', label: 'Remove', icon: 'trash', action: function(row, table) {
						table.removeRowAnimated(row.id);
						note('Removed ' + row.name);
					} }
				]
			},
			onSelect: function(selected) {
				note(selected && selected.length ? selected.length + ' selected' : '');
			}
		});

		tables.orders = Tabla.init('#ordersTable', {
			tableName: 'demo_orders',
			serverSide: true,
			ajaxUrl: '/demo/api/orders',
			pageLength: 10,
			order: [[0, 'desc']],
			columns: [
				{ data: 'id', title: 'Order', responsivePriority: 1 },
				{ data: 'customer', title: 'Customer', responsivePriority: 1 },
				{
					data: 'status', title: 'Status', responsivePriority: 2,
					render: Tabla.renderers.badgeMap({
						open: { label: 'Open', tone: 'info' },
						paid: { label: 'Paid', tone: 'success' },
						shipped: { label: 'Shipped', tone: 'neutral' },
						returned: { label: 'Returned', tone: 'danger' }
					})
				},
				{ data: 'placed', title: 'Placed', type: 'datetime', responsivePriority: 4 },
				{ data: 'items', title: 'Items', responsivePriority: 5 },
				{ data: 'total', title: 'Total', render: Tabla.renderers.currency('EUR'), responsivePriority: 3 }
			],
			filters: {
				dateRange: {
					enabled: true,
					selector: '#orderDates',
					columns: [{ value: 'placed', label: 'Placed' }],
					defaultRange: 'allTime'
				},
				custom: [
					{ selector: '#orderStatus', paramName: 'status' }
				]
			}
		});

		var prices = ['ALFA', 'BRVO', 'CHRL', 'DLTA', 'ECHO', 'FXTR', 'GOLF', 'HOTL'].map(function(symbol, index) {
			return { id: index + 1, symbol: symbol, price: Math.round((40 + index * 17.3) * 100) / 100, moved: 0 };
		});

		tables.live = Tabla.init('#liveTable', {
			tableName: 'demo_live',
			data: prices,
			paging: false,
			searching: false,
			columns: [
				{ data: 'symbol', title: 'Symbol' },
				{ data: 'price', title: 'Price', render: Tabla.renderers.number({ decimals: 2 }) },
				{
					data: 'moved', title: 'Moved',
					render: function(value, type) {
						if (type !== 'display') { return value; }
						var css = value > 0 ? 'demo-up' : (value < 0 ? 'demo-down' : '');
						return '<span class="' + css + '">' + (value > 0 ? '+' : '') + Number(value).toFixed(2) + '</span>';
					}
				}
			],
			liveBinding: { enabled: true, source: 'custom' }
		});

		tables.stack = Tabla.init('#stackTable', {
			tableName: 'demo_stack',
			data: people.slice(0, 6),
			paging: false,
			searching: false,
			responsive: { stack: 480 },
			columns: [
				{ data: 'name', title: 'Name', responsivePriority: 1 },
				{ data: 'team', title: 'Team' },
				{ data: 'city', title: 'City' },
				{ data: 'salary', title: 'Salary', render: Tabla.renderers.currency({ currency: 'EUR', decimals: 0 }) }
			]
		});

		window.demoTables = tables;
	}

	// =========================================================================
	// Live prices
	// =========================================================================

	var paused = false;
	setInterval(function() {
		var table = tables.live;
		if (paused || !table || document.hidden) { return; }
		var rows = table.getData();
		if (!rows.length) { return; }
		var row = rows[Math.floor(Math.random() * rows.length)];
		var moved = Math.round((Math.random() * 4 - 2) * 100) / 100;
		table.pushUpdate({ id: row.id, symbol: row.symbol, price: Math.max(1, Math.round((row.price + moved) * 100) / 100), moved: moved });
	}, 1000);

	document.getElementById('livePause').addEventListener('click', function() {
		paused = !paused;
		this.textContent = paused ? 'Resume' : 'Pause';
		this.setAttribute('aria-pressed', paused ? 'true' : 'false');
	});

	// =========================================================================
	// Theme and language
	// =========================================================================

	var query = new URLSearchParams(window.location.search);

	function setTheme(theme) {
		if (theme) {
			document.documentElement.setAttribute('data-theme', theme);
		} else {
			document.documentElement.removeAttribute('data-theme');
		}
		document.getElementById('demoTheme').value = theme || '';
	}

	function setLanguage(code) {
		Tabla.locale(code || null);
		document.documentElement.lang = code || 'en';
		document.getElementById('demoLocale').value = code || '';
		build();
	}

	document.getElementById('demoTheme').addEventListener('change', function() {
		setTheme(this.value);
	});

	document.getElementById('demoLocale').addEventListener('change', function() {
		setLanguage(this.value);
	});

	setTheme(query.get('theme') || '');
	setLanguage(query.get('lang') || '');

})(window, document);
