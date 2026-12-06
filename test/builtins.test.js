/**
 * What Tabla carries inside itself: icons, menus, the row menu, renderers, notices,
 * languages, plain filters, adapters and a socket of its own. Each suite builds its
 * tables in a host element that is removed after the test.
 */
(function(window, document) {
	'use strict';

	var Tabla = window.Tabla;
	var expect = TablaTest.expect;
	var simulate = TablaTest.simulate;

	var host;
	var made;

	var ROWS = [
		{ id: 1, name: 'Bruno Okafor', team: 'Operations', salary: 54000, remote: false, started: '2013-04-05' },
		{ id: 2, name: 'Jun Weber', team: 'Design', salary: 100000, remote: true, started: '2023-07-05' },
		{ id: 3, name: 'Idris Fischer', team: 'Sales', salary: 95000, remote: false, started: '2018-03-19' },
		{ id: 4, name: 'Otto Tanaka', team: 'Operations', salary: 86000, remote: true, started: '2022-09-05' }
	];

	var COLUMNS = [
		{ data: 'id', title: 'ID' },
		{ data: 'name', title: 'Name' },
		{ data: 'team', title: 'Team' },
		{ data: 'salary', title: 'Salary' }
	];

	function wait(ms) {
		return new Promise(function(resolve) { setTimeout(resolve, ms || 0); });
	}

	function until(condition, ms) {
		var deadline = Date.now() + (ms || 2000);
		return new Promise(function(resolve) {
			(function poll() {
				if (condition() || Date.now() > deadline) { resolve(); return; }
				setTimeout(poll, 10);
			})();
		});
	}

	function make(options, extraHtml) {
		var box = document.createElement('div');
		box.innerHTML = (extraHtml || '') + '<table></table>';
		host.appendChild(box);
		var table = Tabla.init(box.querySelector('table'), Object.assign({
			data: ROWS.map(function(row) { return Object.assign({}, row); }),
			columns: COLUMNS,
			searchDelay: 0
		}, options || {}));
		made.push(table);
		return table;
	}

	function cellTexts(table, column) {
		return Array.prototype.map.call(table.wrapper.el.querySelectorAll('tbody td[data-column="' + column + '"]'), function(td) {
			return td.textContent.trim();
		});
	}

	// the titles of the data columns in view, left to right
	function shownHeaders(table) {
		return Array.prototype.filter.call(table.wrapper.el.querySelectorAll('thead th'), function(th) {
			return getComputedStyle(th).display !== 'none' && th.querySelector('.tabla-header-title');
		}).map(function(th) { return th.querySelector('.tabla-header-title').textContent.trim(); }).filter(Boolean);
	}

	function setUp() {
		host = document.createElement('div');
		host.className = 'builtins-host';
		document.body.appendChild(host);
		made = [];
		TablaLog.reset();
	}

	function tearDown() {
		made.forEach(function(table) {
			try { table.destroy(); } catch (e) { /* destroyed in the test */ }
		});
		Tabla.ContextMenu.hide();
		Tabla.locale(null);
		['comboBox', 'datePicker', 'advancedFilter', 'modal', 'toast', 'keyboard', 'api', 'socket', 'contextMenu'].forEach(function(name) {
			Tabla.use(name, null);
		});
		if (host && host.parentNode) { host.parentNode.removeChild(host); }
		TABLA_TEST_MOCKS.clearResponses();
	}

	// =========================================================================
	describe('Tabla stands alone', function() {
		beforeEach(setUp);
		afterEach(tearDown);

		it('is the only global the script adds', function() {
			expect(typeof window.Tabla).toBe('object');
			expect(typeof window.Tabla.init).toBe('function');
			expect(window.jQuery).toBeUndefined();
			expect(window.bootstrap).toBeUndefined();
		});

		it('writes only its own class names, with every feature switched on', function() {
			var table = make({
				select: 'multi',
				selectAllCheckbox: true,
				buttons: { colvis: true, export: ['csv', 'json'], items: [{ text: 'Go', icon: 'plus' }] },
				columnProfiles: { enabled: true, storageKey: 'builtins_profiles_a', profiles: [{ name: 'All', columns: ['id', 'name', 'team', 'salary'] }] },
				aggregations: { enabled: true, columns: { salary: 'sum' } },
				contextMenu: { enabled: true, items: [{ id: 'a', label: 'A' }] }
			});
			var foreign = [];
			Array.prototype.forEach.call(table.wrapper.el.querySelectorAll('[class]'), function(el) {
				Array.prototype.forEach.call(el.classList, function(name) {
					if (name.indexOf('tabla') !== 0 && ['active', 'disabled', 'is-current', 'is-disabled', 'is-loading'].indexOf(name) === -1) {
						foreign.push(name);
					}
				});
			});
			expect(foreign).toEqual([]);
		});

		it('draws its icons inline, with no icon font element', function() {
			var table = make({ buttons: { colvis: true, export: ['csv'] } });
			expect(table.wrapper.el.querySelectorAll('i').length).toBe(0);
			expect(table.wrapper.el.querySelectorAll('svg.tabla-icon').length).toBeGreaterThan(1);
			expect(table.wrapper.el.querySelector('svg.tabla-icon').getAttribute('aria-hidden')).toBe('true');
		});

		it('reports a warning as a tabla:warning event as well as on the console', function() {
			var seen = [];
			var off = Tabla.on('tabla:warning', function(record) { seen.push(record); });
			make({ columns: [] });
			off();
			expect(seen.length).toBeGreaterThan(0);
			expect(seen[0].level).toBe('warning');
			expect(seen[0].message).toContain('No columns defined');
		});

		it('a listener that throws does not stop the others, and is reported once', function() {
			var reached = false;
			var bad = function() { throw new Error('listener bug'); };
			var good = function() { reached = true; };
			Tabla.on('builtins:ping', bad);
			Tabla.on('builtins:ping', good);
			var mark = TablaLog.getErrors().length;
			Tabla.emit('builtins:ping', {});
			Tabla.off('builtins:ping', bad);
			Tabla.off('builtins:ping', good);
			expect(reached).toBe(true);
			expect(TablaLog.getErrors().slice(mark).filter(function(r) { return r.level === 'error'; }).length).toBe(1);
		});
	});

	// =========================================================================
	describe('Icons', function() {
		beforeEach(setUp);
		afterEach(tearDown);

		it('Tabla.icon(name) is the markup of a known icon', function() {
			var html = Tabla.icon('search', 'extra');
			expect(html).toContain('<svg');
			expect(html).toContain('tabla-icon-search');
			expect(html).toContain('extra');
			expect(html).toContain(Tabla.icons.search);
		});

		it('a button icon that names a built-in icon is drawn inline', function() {
			var table = make({ buttons: { items: [{ text: 'Add', icon: 'plus' }] } });
			var button = table.wrapper.el.querySelector('.tabla-toolbar-left button');
			expect(button.querySelector('svg.tabla-icon-plus')).not.toBeNull();
			expect(button.textContent.trim()).toBe('Add');
		});

		it('a button icon that is not a built-in name is a class for the page\'s own font', function() {
			var table = make({ buttons: { items: [{ text: 'Add', icon: 'my-font my-plus' }] } });
			var glyph = table.wrapper.el.querySelector('.tabla-toolbar-left button i');
			expect(glyph).not.toBeNull();
			expect(glyph.className).toBe('my-font my-plus');
			expect(glyph.getAttribute('aria-hidden')).toBe('true');
		});

		it('an icon set rule draws a built-in icon in the cell and keeps the value', function() {
			var table = make({
				conditionalFormatting: {
					enabled: true,
					rules: [{
						id: 'pay', target: 'cell', column: 'salary', type: 'iconSet',
						iconSet: { icons: [{ operator: '>=', value: 90000, icon: 'arrowUp', color: 'green' }, { operator: '<', value: 90000, icon: 'arrowDown', color: 'red' }] }
					}]
				}
			});
			var cells = table.wrapper.el.querySelectorAll('tbody td[data-column="salary"]');
			expect(cells[0].querySelector('svg.tabla-icon-arrowDown')).not.toBeNull();
			expect(cells[1].querySelector('svg.tabla-icon-arrowUp')).not.toBeNull();
			expect(cells[0].textContent.trim()).toBe('54000');
		});
	});

	// =========================================================================
	describe('Dropdown menus', function() {
		beforeEach(setUp);
		afterEach(tearDown);

		function parts() {
			var box = document.createElement('div');
			box.className = 'tabla-dropdown';
			box.innerHTML = '<button type="button" class="tabla-btn">Open</button>' +
				'<ul class="tabla-menu"><li><a href="#" class="tabla-menu-item">One</a></li><li><a href="#" class="tabla-menu-item">Two</a></li><li><a href="#" class="tabla-menu-item disabled">Three</a></li></ul>';
			host.appendChild(box);
			return { toggle: box.querySelector('button'), menu: box.querySelector('ul'), items: box.querySelectorAll('a') };
		}

		it('opens on a click and says so with aria-expanded', function() {
			var p = parts();
			var control = Tabla.wireDropdown(p.toggle, p.menu);
			expect(p.toggle.getAttribute('aria-haspopup')).toBe('true');
			expect(p.toggle.getAttribute('aria-expanded')).toBe('false');
			expect(getComputedStyle(p.menu).display).toBe('none');
			simulate.click(p.toggle);
			expect(control.isOpen()).toBe(true);
			expect(p.toggle.getAttribute('aria-expanded')).toBe('true');
			expect(getComputedStyle(p.menu).display).toBe('block');
			simulate.click(p.toggle);
			expect(control.isOpen()).toBe(false);
			control.destroy();
		});

		it('closes on Escape and gives focus back to its button', function() {
			var p = parts();
			var control = Tabla.wireDropdown(p.toggle, p.menu);
			control.open();
			p.items[0].focus();
			simulate.keydown(document.activeElement, { key: 'Escape' });
			expect(control.isOpen()).toBe(false);
			expect(document.activeElement).toBe(p.toggle);
			control.destroy();
		});

		it('closes on a press anywhere else', function() {
			var p = parts();
			var control = Tabla.wireDropdown(p.toggle, p.menu);
			control.open();
			simulate.mousedown(document.body);
			expect(control.isOpen()).toBe(false);
			control.destroy();
		});

		it('walks its items with the arrow keys, Home and End, past a disabled one', function() {
			var p = parts();
			var control = Tabla.wireDropdown(p.toggle, p.menu);
			p.toggle.focus();
			simulate.keydown(p.toggle, { key: 'ArrowDown' });
			expect(control.isOpen()).toBe(true);
			expect(document.activeElement).toBe(p.items[0]);
			simulate.keydown(document.activeElement, { key: 'ArrowDown' });
			expect(document.activeElement).toBe(p.items[1]);
			simulate.keydown(document.activeElement, { key: 'ArrowDown' });
			expect(document.activeElement).toBe(p.items[0]);
			simulate.keydown(document.activeElement, { key: 'End' });
			expect(document.activeElement).toBe(p.items[1]);
			simulate.keydown(document.activeElement, { key: 'Home' });
			expect(document.activeElement).toBe(p.items[0]);
			control.destroy();
		});

		it('closes when an item is chosen, and stays open with keepOpen', function() {
			var p = parts();
			var control = Tabla.wireDropdown(p.toggle, p.menu);
			control.open();
			p.items[1].addEventListener('click', function(e) { e.preventDefault(); });
			simulate.click(p.items[1]);
			expect(control.isOpen()).toBe(false);
			control.destroy();

			var kept = Tabla.wireDropdown(p.toggle, p.menu, { keepOpen: true });
			kept.open();
			simulate.click(p.items[1]);
			expect(kept.isOpen()).toBe(true);
			kept.destroy();
		});

		it('destroy() closes it and a later click does nothing', function() {
			var p = parts();
			var control = Tabla.wireDropdown(p.toggle, p.menu);
			control.open();
			control.destroy();
			expect(p.toggle.getAttribute('aria-expanded')).toBe('false');
			simulate.click(p.toggle);
			expect(getComputedStyle(p.menu).display).toBe('none');
		});

		it('the Columns menu hides a column from its checklist and stays open', function() {
			var table = make({ buttons: { colvis: true } });
			var toggle = table.wrapper.el.querySelector('.tabla-toolbar-left .tabla-dropdown-toggle');
			var menu = table.wrapper.el.querySelector('.tabla-column-visibility-dropdown');
			expect(toggle).not.toBeNull();
			simulate.click(toggle);
			expect(getComputedStyle(menu).display).toBe('block');
			var boxes = menu.querySelectorAll('input[type="checkbox"]');
			expect(boxes.length).toBe(4);
			var teamBox = boxes[2];
			teamBox.checked = false;
			simulate.change(teamBox);
			expect(getComputedStyle(menu).display).toBe('block');
			var teamHeader = table.wrapper.el.querySelectorAll('thead th')[Number(teamBox.getAttribute('data-column-index'))];
			expect(getComputedStyle(teamHeader).display).toBe('none');
		});

		it('the Columns menu lists the data columns only, each with its title', function() {
			var table = make({ select: 'multi', selectAllCheckbox: true, buttons: { colvis: true } });
			var labels = Array.prototype.map.call(table.wrapper.el.querySelectorAll('.tabla-column-visibility-dropdown label'), function(label) {
				return label.textContent.trim();
			});
			expect(labels).toEqual(['ID', 'Name', 'Team', 'Salary']);
		});

		it('a dropdown button lists its items and runs the one chosen', function() {
			var chosen = null;
			var table = make({
				buttons: { items: [{ text: 'More', dropdown: [{ text: 'First', action: function() { chosen = 'first'; } }, { text: 'Second', action: function() { chosen = 'second'; } }] }] }
			});
			var toggle = table.wrapper.el.querySelector('.tabla-toolbar-left .tabla-dropdown-toggle');
			simulate.click(toggle);
			var items = table.wrapper.el.querySelectorAll('.tabla-toolbar-left .tabla-menu .tabla-menu-item');
			expect(items.length).toBe(2);
			simulate.click(items[1]);
			expect(chosen).toBe('second');
			expect(toggle.getAttribute('aria-expanded')).toBe('false');
		});

		it('the profile menu opens from its button and applies a profile', function() {
			var table = make({
				columnProfiles: {
					enabled: true,
					storageKey: 'builtins_profiles_b',
					profiles: [{ name: 'Short', columns: ['name', 'salary'] }, { name: 'All', columns: ['id', 'name', 'team', 'salary'] }]
				}
			});
			var button = table.wrapper.el.querySelector('.tabla-profile-btn');
			expect(button).not.toBeNull();
			simulate.click(button);
			var menu = table.wrapper.el.querySelector('.tabla-profile-menu');
			expect(getComputedStyle(menu).display).toBe('block');
			var links = menu.querySelectorAll('a.tabla-menu-item');
			var short = Array.prototype.filter.call(links, function(a) { return a.textContent.indexOf('Short') !== -1; })[0];
			simulate.click(short);
			expect(table.getActiveProfile().name).toBe('Short');
			expect(table.getVisibleColumns().indexOf('team')).toBe(-1);
			expect(shownHeaders(table)).toEqual(['Name', 'Salary']);
			expect(cellTexts(table, 'team').length).toBe(4);
			expect(getComputedStyle(table.wrapper.el.querySelector('tbody td[data-column="team"]')).display).toBe('none');
			localStorage.removeItem('builtins_profiles_b');
			localStorage.removeItem('builtins_profiles_b_active');
		});
	});

	// =========================================================================
	describe('Showing and hiding columns', function() {
		beforeEach(setUp);
		afterEach(tearDown);

		function headers(table) {
			return shownHeaders(table);
		}

		it('leaves the column definitions it was given as they were', function() {
			var mine = [{ data: 'id', title: 'ID' }, { data: 'name', title: 'Name' }];
			var table = make({ columns: mine });
			table.hideColumn('id');
			expect(mine[0].visible).toBeUndefined();
			expect(Object.keys(mine[0])).toEqual(['data', 'title']);
		});

		function shownCells(table, column) {
			return Array.prototype.filter.call(table.wrapper.el.querySelectorAll('tbody td[data-column="' + column + '"]'), function(td) {
				return getComputedStyle(td).display !== 'none';
			}).length;
		}

		it('hideColumn takes the header and every cell of the column out of view', function() {
			var table = make();
			expect(table.hideColumn('team')).toBe(table);
			expect(headers(table)).toEqual(['ID', 'Name', 'Salary']);
			expect(shownCells(table, 'team')).toBe(0);
			expect(shownCells(table, 'name')).toBe(4);
		});

		it('showColumn brings it back, and toggleColumn flips it', function() {
			var table = make();
			table.hideColumn('team');
			table.showColumn('team');
			expect(headers(table)).toEqual(['ID', 'Name', 'Team', 'Salary']);
			expect(shownCells(table, 'team')).toBe(4);
			table.toggleColumn('salary');
			expect(headers(table)).toEqual(['ID', 'Name', 'Team']);
			table.toggleColumn('salary');
			expect(headers(table)).toEqual(['ID', 'Name', 'Team', 'Salary']);
		});

		it('showColumn shows a column that began hidden', function() {
			var table = make({ columns: [{ data: 'id', title: 'ID', visible: false }, { data: 'name', title: 'Name' }] });
			expect(headers(table)).toEqual(['Name']);
			table.showColumn('id');
			expect(headers(table)).toEqual(['ID', 'Name']);
			expect(shownCells(table, 'id')).toBe(4);
		});

		it('a hidden column stays hidden on the next page', function() {
			var rows = [];
			for (var i = 1; i <= 12; i++) { rows.push({ id: i, name: 'N' + i, team: 'T' + i, salary: i }); }
			var table = make({ data: rows, pageLength: 5 });
			table.hideColumn('team');
			table.page(2);
			expect(cellTexts(table, 'name')[0]).toBe('N6');
			expect(shownCells(table, 'team')).toBe(0);
			expect(headers(table)).toEqual(['ID', 'Name', 'Salary']);
		});

		it('setVisibleColumns shows exactly the columns named and ticks the Columns menu to match', function() {
			var table = make({ buttons: { colvis: true } });
			table.setVisibleColumns(['name', 'salary']);
			expect(headers(table)).toEqual(['Name', 'Salary']);
			var ticked = Array.prototype.filter.call(table.wrapper.el.querySelectorAll('.tabla-column-visibility-dropdown input'), function(box) {
				return box.checked;
			}).length;
			expect(ticked).toBe(2);
		});

		it('the totals row follows the columns shown', function() {
			var table = make({ aggregations: { enabled: true, columns: { salary: 'sum' } } });
			expect(table.wrapper.el.querySelectorAll('tfoot .tabla-aggregation-value').length).toBe(1);
			table.hideColumn('salary');
			expect(table.wrapper.el.querySelectorAll('tfoot .tabla-aggregation-value').length).toBe(0);
		});
	});

	// =========================================================================
	describe('Context menu', function() {
		beforeEach(setUp);
		afterEach(tearDown);

		var ITEMS = [
			{ id: 'open', label: 'Open', icon: 'eye' },
			{ id: 'locked', label: 'Locked', disabled: true },
			{ type: 'divider' },
			{ id: 'more', label: 'More', submenu: [{ id: 'more-a', label: 'A' }, { id: 'more-b', label: 'B' }] }
		];

		it('draws its items at the point given, as a menu', function() {
			var root = Tabla.ContextMenu.show(40, 60, { items: ITEMS, className: 'mine' });
			expect(Tabla.ContextMenu.isVisible()).toBe(true);
			expect(root.getAttribute('role')).toBe('menu');
			expect(root.classList.contains('mine')).toBe(true);
			expect(root.style.left).toBe('40px');
			expect(root.style.top).toBe('60px');
			expect(root.querySelectorAll(':scope > li > .tabla-menu-item').length).toBe(3);
			expect(root.querySelectorAll(':scope > .tabla-menu-divider').length).toBe(1);
			expect(root.querySelector('[data-item-id="open"] svg.tabla-icon-eye')).not.toBeNull();
			expect(root.querySelector('[data-item-id="locked"]').getAttribute('aria-disabled')).toBe('true');
			expect(document.activeElement).toBe(root.querySelector('[data-item-id="open"]'));
		});

		it('takes everything as one object too', function() {
			var root = Tabla.ContextMenu.show({ x: 15, y: 25, items: ITEMS });
			expect(root.style.left).toBe('15px');
			expect(root.style.top).toBe('25px');
		});

		it('stays inside the window when asked to open past its edge', function() {
			var root = Tabla.ContextMenu.show(window.innerWidth + 500, window.innerHeight + 500, { items: ITEMS });
			var rect = root.getBoundingClientRect();
			expect(rect.right <= window.innerWidth).toBe(true);
			expect(rect.bottom <= window.innerHeight).toBe(true);
		});

		it('a click on an item hides the menu and names the item to onSelect', function() {
			var selected = null;
			var hidden = 0;
			var root = Tabla.ContextMenu.show(10, 10, { items: ITEMS, onSelect: function(id) { selected = id; }, onHide: function() { hidden++; } });
			simulate.click(root.querySelector('[data-item-id="open"]'));
			expect(selected).toBe('open');
			expect(hidden).toBe(1);
			expect(Tabla.ContextMenu.isVisible()).toBe(false);
			expect(document.querySelector('.tabla-context')).toBeNull();
		});

		it('a disabled item cannot be chosen', function() {
			var selected = null;
			var root = Tabla.ContextMenu.show(10, 10, { items: ITEMS, onSelect: function(id) { selected = id; } });
			simulate.click(root.querySelector('[data-item-id="locked"]'));
			expect(selected).toBeNull();
			expect(Tabla.ContextMenu.isVisible()).toBe(true);
		});

		it('Escape hides it, calls onHide once and returns focus', function() {
			var before = document.createElement('button');
			host.appendChild(before);
			before.focus();
			var hidden = 0;
			Tabla.ContextMenu.show(10, 10, { items: ITEMS, onHide: function() { hidden++; } });
			simulate.keydown(document.activeElement, { key: 'Escape' });
			expect(Tabla.ContextMenu.isVisible()).toBe(false);
			expect(hidden).toBe(1);
			expect(document.activeElement).toBe(before);
			Tabla.ContextMenu.hide();
			expect(hidden).toBe(1);
		});

		it('the arrow keys skip a disabled item and open and close a submenu', function() {
			var selected = null;
			var root = Tabla.ContextMenu.show(10, 10, { items: ITEMS, onSelect: function(id) { selected = id; } });
			simulate.keydown(document.activeElement, { key: 'ArrowDown' });
			expect(document.activeElement.getAttribute('data-item-id')).toBe('more');
			simulate.keydown(document.activeElement, { key: 'ArrowRight' });
			expect(document.activeElement.getAttribute('data-item-id')).toBe('more-a');
			expect(root.querySelector('[data-item-id="more"]').getAttribute('aria-expanded')).toBe('true');
			simulate.keydown(document.activeElement, { key: 'ArrowLeft' });
			expect(document.activeElement.getAttribute('data-item-id')).toBe('more');
			expect(root.querySelector('[data-item-id="more"]').getAttribute('aria-expanded')).toBe('false');
			simulate.keydown(document.activeElement, { key: 'ArrowRight' });
			simulate.keydown(document.activeElement, { key: 'ArrowDown' });
			simulate.keydown(document.activeElement, { key: 'Enter' });
			expect(selected).toBe('more-b');
		});

		it('a press outside hides it, and a second show() replaces the first', function() {
			Tabla.ContextMenu.show(10, 10, { items: ITEMS });
			Tabla.ContextMenu.show(20, 20, { items: ITEMS });
			expect(document.querySelectorAll('.tabla-context:not(.tabla-context-sub)').length).toBe(1);
			simulate.mousedown(document.body);
			expect(Tabla.ContextMenu.isVisible()).toBe(false);
		});

		it('a right click on a row opens the table\'s menu and runs the action with the row', function() {
			var got = null;
			var table = make({
				contextMenu: { enabled: true, items: [{ id: 'open', label: 'Open', action: function(row) { got = row; } }] }
			});
			var row = table.wrapper.el.querySelectorAll('tbody tr')[1];
			simulate.contextmenu(row, { clientX: 30, clientY: 30 });
			var menu = document.querySelector('.tabla-context.tabla-context-menu');
			expect(menu).not.toBeNull();
			expect(row.classList.contains('tabla-context-menu-active')).toBe(true);
			simulate.click(menu.querySelector('[data-item-id="open"]'));
			expect(got.id).toBe(2);
			expect(row.classList.contains('tabla-context-menu-active')).toBe(false);
		});

		function touch(type, el, x, y) {
			var event = new Event(type, { bubbles: true });
			event.touches = type === 'touchend' ? [] : [{ clientX: x, clientY: y }];
			el.dispatchEvent(event);
		}

		it('a long press on a row opens the menu, and the finger lifting leaves it open', function() {
			var table = make({ contextMenu: { enabled: true, longPressDelay: 30, items: [{ id: 'open', label: 'Open' }] } });
			var row = table.wrapper.el.querySelectorAll('tbody tr')[2];
			touch('touchstart', row, 40, 50);
			expect(Tabla.ContextMenu.isVisible()).toBe(false);
			return wait(90).then(function() {
				expect(Tabla.ContextMenu.isVisible()).toBe(true);
				expect(row.classList.contains('tabla-context-menu-active')).toBe(true);
				touch('touchend', row, 40, 50);
				simulate.mousedown(document.body);
				expect(Tabla.ContextMenu.isVisible()).toBe(true);
			});
		});

		it('a finger that moves or lifts early opens nothing', function() {
			var table = make({ contextMenu: { enabled: true, longPressDelay: 30, items: [{ id: 'open', label: 'Open' }] } });
			var rows = table.wrapper.el.querySelectorAll('tbody tr');
			touch('touchstart', rows[0], 40, 50);
			touch('touchmove', rows[0], 40, 90);
			touch('touchstart', rows[1], 40, 50);
			touch('touchend', rows[1], 40, 50);
			return wait(90).then(function() {
				expect(Tabla.ContextMenu.isVisible()).toBe(false);
			});
		});

		it('destroying the table while its menu is open leaves no menu behind', function() {
			var table = make({ contextMenu: { enabled: true, items: [{ id: 'open', label: 'Open' }] } });
			simulate.contextmenu(table.wrapper.el.querySelector('tbody tr'), { clientX: 30, clientY: 30 });
			expect(Tabla.ContextMenu.isVisible()).toBe(true);
			table.destroy();
			Tabla.ContextMenu.hide();
			expect(document.querySelector('.tabla-context')).toBeNull();
		});

		it('Tabla.use(\'contextMenu\') hands the menu to the page, and null takes it back', function() {
			var calls = [];
			Tabla.use('contextMenu', { show: function(x, y, options) { calls.push(options.items.length); }, hide: function() {} });
			var table = make({ contextMenu: { enabled: true, items: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] } });
			simulate.contextmenu(table.wrapper.el.querySelector('tbody tr'), { clientX: 5, clientY: 5 });
			expect(calls).toEqual([2]);
			expect(document.querySelector('.tabla-context')).toBeNull();
			Tabla.use('contextMenu', null);
			expect(Tabla.adapters.contextMenu).toBe(Tabla.ContextMenu);
		});
	});

	// =========================================================================
	describe('Renderers', function() {
		beforeEach(setUp);
		afterEach(tearDown);

		var R = Tabla.renderers;

		it('hand back the raw value for sorting and filtering', function() {
			['text', 'number', 'currency', 'percent', 'date', 'datetime', 'boolean', 'truncate', 'link'].forEach(function(name) {
				expect(R[name]()(5, 'sort')).toBe(5);
			});
			expect(R.badgeMap({})(5, 'filter')).toBe(5);
		});

		it('text escapes what it is given, prefix and suffix too', function() {
			expect(R.text()('<b>x</b>', 'display')).toBe('&lt;b&gt;x&lt;/b&gt;');
			expect(R.text({ prefix: '<', suffix: '>' })('a', 'display')).toBe('&lt;a&gt;');
			expect(R.text()(null, 'display')).toBe('-');
			expect(R.text({ emptyValue: 'n/a' })('', 'display')).toBe('n/a');
			expect(R.bold()('a', 'display')).toBe('<strong>a</strong>');
		});

		it('number, currency and percent follow the locale named', function() {
			expect(R.number({ locale: 'en-US' })(1234567.5, 'display')).toBe('1,234,567.5');
			expect(R.number({ locale: 'en-US', decimals: 2 })(5, 'display')).toBe('5.00');
			expect(R.number({ locale: 'de-DE' })(1234.5, 'display')).toBe('1.234,5');
			expect(R.currency({ currency: 'USD', locale: 'en-US' })(12.5, 'display')).toBe('$12.50');
			expect(R.currency('EUR')(12.5, 'sort')).toBe(12.5);
			expect(R.percent({ locale: 'en-US' })(12.5, 'display')).toBe('12.5%');
			expect(R.percent({ locale: 'en-US', ratio: true })(0.5, 'display')).toBe('50%');
			expect(R.number()('abc', 'display')).toBe('abc');
			expect(R.number()(null, 'display')).toBe('-');
		});

		it('date reads a day without moving it across a time zone', function() {
			var html = R.date({ locale: 'en-GB' })('2024-03-09', 'display');
			expect(html).toContain('<time datetime="');
			expect(html).toContain('9 Mar 2024');
			expect(R.date()('not a date', 'display')).toBe('not a date');
			expect(R.date()('', 'display')).toBe('-');
		});

		it('boolean says yes or no in the active language', function() {
			expect(R.boolean()(true, 'display')).toContain('>Yes<');
			expect(R.boolean()(0, 'display')).toContain('>No<');
			expect(R.boolean({ yes: 'On', no: 'Off' })('true', 'display')).toContain('>On<');
			Tabla.locale('fr');
			expect(R.boolean()(true, 'display')).toContain('>Oui<');
		});

		it('badgeMap labels a known value, shows an unknown one as it is, and escapes both', function() {
			var render = R.badgeMap({ paid: { label: 'Paid', tone: 'success' } });
			expect(render('paid', 'display')).toBe('<span class="tabla-badge tabla-badge-success">Paid</span>');
			expect(render('<i>', 'display')).toBe('<span class="tabla-badge tabla-badge-neutral">&lt;i&gt;</span>');
		});

		it('truncate keeps the whole text in the title', function() {
			expect(R.truncate(5)('abcdefgh', 'display')).toBe('<span title="abcdefgh">abcde&hellip;</span>');
			expect(R.truncate(5)('abc', 'display')).toBe('abc');
		});

		it('link builds from a pattern or a function, and refuses a script address', function() {
			expect(R.link({ href: '/people/{value}' })('a b', 'display')).toBe('<a href="/people/a%20b">a b</a>');
			expect(R.link({ href: function(value, row) { return '/p/' + row.id; }, target: '_blank' })('Ann', 'display', { id: 7 })).toBe('<a href="/p/7" target="_blank" rel="noopener">Ann</a>');
			expect(R.link()('javascript:alert(1)', 'display')).toBe('javascript:alert(1)');
			expect(R.link()('https://example.org/', 'display')).toBe('<a href="https://example.org/">https://example.org/</a>');
		});

		it('a column asks for one by its type name', function() {
			var table = make({
				columns: [
					{ data: 'name', title: 'Name' },
					{ data: 'remote', title: 'Remote', type: 'boolean' },
					{ data: 'salary', title: 'Salary', type: 'currency' }
				]
			});
			expect(cellTexts(table, 'remote')).toEqual(['No', 'Yes', 'No', 'Yes']);
			expect(cellTexts(table, 'salary')[0]).toContain('54,000');
		});

		it('a renderer a page adds is found by its type name', function() {
			R.shout = function() {
				return function(data, type) { return type === 'display' ? Tabla.escapeHtml(String(data).toUpperCase()) : data; };
			};
			var table = make({ columns: [{ data: 'name', title: 'Name', type: 'shout' }] });
			delete R.shout;
			expect(cellTexts(table, 'name')[0]).toBe('BRUNO OKAFOR');
		});
	});

	// =========================================================================
	describe('Searching', function() {
		beforeEach(setUp);
		afterEach(tearDown);

		it('finds rows whose text holds the query', function() {
			var table = make();
			table.search('oper');
			return until(function() { return cellTexts(table, 'name').length === 2; }).then(function() {
				expect(cellTexts(table, 'name').sort()).toEqual(['Bruno Okafor', 'Otto Tanaka']);
			});
		});

		it('with fuzzySearch finds a row from letters in order with gaps', function() {
			var table = make({ fuzzySearch: true });
			table.search('brn okfr');
			return until(function() { return cellTexts(table, 'name').length < 4; }).then(function() {
				expect(cellTexts(table, 'name')).toContain('Bruno Okafor');
				expect(cellTexts(table, 'name').length).toBeLessThan(4);
			});
		});

		it('without fuzzySearch the same letters find nothing', function() {
			var table = make();
			table.search('brn okfr');
			return until(function() { return table.wrapper.el.querySelector('.tabla-empty-row') !== null; }).then(function() {
				expect(table.wrapper.el.querySelector('.tabla-empty-row')).not.toBeNull();
			});
		});
	});

	// =========================================================================
	describe('Languages', function() {
		beforeEach(setUp);
		afterEach(tearDown);

		it('speaks English until told otherwise', function() {
			expect(Tabla.locale()).toBeNull();
			expect(Tabla.text('table.all', 'All')).toBe('All');
			expect(Tabla.text('builtins.none')).toBe('builtins.none');
		});

		it('Tabla.locale(\'fr\') switches to the strings of locales/fr.js', function() {
			expect(Tabla.locale('fr')).toBe('fr');
			expect(Tabla.text('table.all', 'All')).toBe(Tabla.locales.fr['table.all']);
			expect(Tabla.locales.fr['table.all']).not.toBe('All');
			var table = make();
			expect(table.wrapper.el.querySelector('.tabla-search-input').getAttribute('placeholder')).toBe(Tabla.locales.fr['common.searchPlaceholder']);
			expect(table.wrapper.el.querySelector('.tabla-info').textContent).toContain('sur');
		});

		it('a regional tag falls back to its language', function() {
			Tabla.locale('fr-CA');
			expect(Tabla.text('table.all', 'All')).toBe(Tabla.locales.fr['table.all']);
		});

		it('picks the plural form of the language and fills the placeholders', function() {
			Tabla.locale('xx', { 'builtins.rows': { one: '{count} row here', other: '{count} rows here' } });
			expect(Tabla.text('builtins.rows', null, { count: 1 })).toBe('1 row here');
			expect(Tabla.text('builtins.rows', null, { count: 4 })).toBe('4 rows here');
			expect(Tabla.text('builtins.hello', 'Hi {name}, {missing}', { name: 'Ann' })).toBe('Hi Ann, {missing}');
		});

		it('addLocale keeps strings for later, and locale(null) is English again', function() {
			Tabla.addLocale('zz', { 'table.all': 'Zall' });
			expect(Tabla.text('table.all', 'All')).toBe('All');
			Tabla.locale('zz');
			expect(Tabla.text('table.all', 'All')).toBe('Zall');
			Tabla.locale(null);
			expect(Tabla.text('table.all', 'All')).toBe('All');
			delete Tabla.locales.zz;
		});

		it('tells its listeners, and the page controls redraw in the new language', function() {
			var rows = [];
			for (var i = 1; i <= 30; i++) { rows.push({ id: i, name: 'N' + i, team: 'T', salary: i }); }
			var table = make({ data: rows, pageLength: 10 });
			var next = function() { return table.wrapper.el.querySelector('.tabla-pagination__next').getAttribute('aria-label'); };
			var english = next();
			var heard = [];
			var off = Tabla.onLocaleChange(function(code) { heard.push(code); });
			Tabla.locale('fr');
			off();
			expect(heard).toEqual(['fr']);
			expect(next()).not.toBe(english);
			expect(next()).toBe(Tabla.locales.fr['pagination.next']);
		});

		it('totals are written as the language writes numbers', function() {
			Tabla.locale('fr');
			var table = make({ aggregations: { enabled: true, columns: { salary: 'sum' } } });
			var total = table.wrapper.el.querySelector('tfoot .tabla-aggregation-value').textContent;
			expect(total.replace(/\s/g, ' ')).toBe('335 000,00');
		});
	});

	// =========================================================================
	describe('Notices', function() {
		beforeEach(setUp);
		afterEach(tearDown);

		function failingFetch() {
			var real = window.fetch;
			window.fetch = function() { return Promise.reject(new Error('offline')); };
			return function() { window.fetch = real; };
		}

		it('a failed load shows a notice under the table, as an alert, and sends tabla:notice', function() {
			var restore = failingFetch();
			var heard = [];
			var off = Tabla.on('tabla:notice', function(detail) { heard.push(detail.kind); });
			var failed = null;
			var table = make({ data: null, serverSide: true, ajaxUrl: '/api/builtins/down', onError: function(err) { failed = err; } });
			return until(function() { return failed !== null; }).then(function() {
				restore();
				off();
				var notice = table.wrapper.el.querySelector('.tabla-notice');
				expect(notice).not.toBeNull();
				expect(notice.getAttribute('role')).toBe('alert');
				expect(notice.classList.contains('tabla-notice-shown')).toBe(true);
				expect(notice.textContent.length).toBeGreaterThan(5);
				expect(heard).toEqual(['error']);
				expect(table.wrapper.el.querySelector('.tabla-empty-row')).not.toBeNull();
			}, function(err) { restore(); off(); throw err; });
		});

		it('the notice clears itself after noticeDuration', function() {
			var restore = failingFetch();
			var failed = false;
			var table = make({ data: null, serverSide: true, ajaxUrl: '/api/builtins/down', noticeDuration: 40, onError: function() { failed = true; } });
			return until(function() { return failed; }).then(function() {
				restore();
				return wait(120);
			}).then(function() {
				var notice = table.wrapper.el.querySelector('.tabla-notice');
				expect(notice.classList.contains('tabla-notice-shown')).toBe(false);
				expect(notice.textContent).toBe('');
			});
		});

		it('goes to the page\'s toasts when they are handed over, and draws nothing itself', function() {
			var restore = failingFetch();
			var toasts = [];
			Tabla.use('toast', { error: function(message) { toasts.push(message); } });
			var failed = false;
			var table = make({ data: null, serverSide: true, ajaxUrl: '/api/builtins/down', onError: function() { failed = true; } });
			return until(function() { return failed && toasts.length > 0; }).then(function() {
				restore();
				expect(toasts.length).toBe(1);
				expect(table.wrapper.el.querySelector('.tabla-notice')).toBeNull();
			});
		});
	});

	// =========================================================================
	describe('Filters on plain fields', function() {
		beforeEach(setUp);
		afterEach(tearDown);

		var requests;
		var restoreFetch;

		beforeEach(function() {
			requests = [];
			var real = window.fetch;
			window.fetch = function(url) {
				requests.push(new URLSearchParams(String(url).split('?')[1] || ''));
				return Promise.resolve(new Response(JSON.stringify({ data: ROWS, total: 4 }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
			};
			restoreFetch = function() { window.fetch = real; };
		});

		afterEach(function() {
			restoreFetch();
		});

		function server(options, html) {
			return make(Object.assign({ data: null, serverSide: true, ajaxUrl: '/api/builtins/rows' }, options), html);
		}

		function last() {
			return requests[requests.length - 1];
		}

		it('a custom filter on a select sends its value, and drops it when cleared', function() {
			var table = server({ filters: { custom: [{ selector: '#bfStatus', paramName: 'status' }] } },
				'<select id="bfStatus"><option value="">Any</option><option value="open">Open</option></select>');
			var select = document.getElementById('bfStatus');
			return until(function() { return requests.length === 1; }).then(function() {
				select.value = 'open';
				simulate.change(select);
				return until(function() { return requests.length === 2; });
			}).then(function() {
				expect(last().get('status')).toBe('open');
				expect(last().get('page')).toBe('1');
				select.value = '';
				simulate.change(select);
				return until(function() { return requests.length === 3; });
			}).then(function() {
				expect(last().has('status')).toBe(false);
				expect(table.isDestroyed).toBe(false);
			});
		});

		it('the client filter fills a plain select from options and sends every choice', function() {
			server({ filters: { client: { enabled: true, selector: '#bfClient', paramName: 'client_id', options: [{ id: 7, name: 'Acme' }, { id: 9, name: 'Brill' }] } } },
				'<select id="bfClient"></select>');
			var select = document.getElementById('bfClient');
			expect(select.multiple).toBe(true);
			expect(select.options.length).toBe(2);
			expect(select.options[1].textContent).toBe('Brill');
			return until(function() { return requests.length === 1; }).then(function() {
				select.options[0].selected = true;
				select.options[1].selected = true;
				simulate.change(select);
				return until(function() { return requests.length === 2; });
			}).then(function() {
				expect(last().getAll('client_id')).toEqual(['7', '9']);
			});
		});

		it('the client filter in single mode sends one value and offers a blank choice', function() {
			server({ filters: { client: { enabled: true, selector: '#bfOne', mode: 'single', paramName: 'owner', options: ['ann', 'bo'] } } },
				'<select id="bfOne"></select>');
			var select = document.getElementById('bfOne');
			expect(select.multiple).toBe(false);
			expect(select.options[0].value).toBe('');
			expect(select.options.length).toBe(3);
			return until(function() { return requests.length === 1; }).then(function() {
				select.value = 'bo';
				simulate.change(select);
				return until(function() { return requests.length === 2; });
			}).then(function() {
				expect(last().get('owner')).toBe('bo');
			});
		});

		it('the date range draws two inputs, sends its default range and then the dates typed', function() {
			var table = server({ filters: { dateRange: { enabled: true, selector: '#bfDates', columns: [{ value: 'made', label: 'Made' }], defaultRange: 'today' } } },
				'<span id="bfDates"></span>');
			var inputs = document.querySelectorAll('#bfDates input[type="datetime-local"]');
			expect(inputs.length).toBe(2);
			expect(inputs[0].getAttribute('aria-label')).toBe('From');
			expect(inputs[0].value).toMatch(/T00:00$/);
			expect(inputs[1].value).toMatch(/T23:59$/);
			return until(function() { return requests.length >= 1; }).then(function() {
				expect(last().get('date_column')).toBe('made');
				expect(last().get('date_from')).toMatch(/^\d{4}-\d{2}-\d{2} 00:00:00$/);
				var before = requests.length;
				inputs[0].value = '2026-01-02T03:04';
				inputs[1].value = '2026-02-03T04:05';
				simulate.change(inputs[1]);
				return until(function() { return requests.length > before; });
			}).then(function() {
				expect(last().get('date_from')).toBe('2026-01-02 03:04:00');
				expect(last().get('date_to')).toBe('2026-02-03 04:05:00');
				table.destroy();
				expect(document.querySelectorAll('#bfDates input').length).toBe(0);
			});
		});

		it('the date range uses the page\'s date picker when one is handed over', function() {
			var created = [];
			Tabla.use('datePicker', {
				create: function(element, options) {
					var picker = {
						range: null,
						setRange: function(start, end) { picker.range = { start: start, end: end }; },
						getRange: function() { return picker.range; },
						options: options
					};
					created.push(picker);
					return picker;
				}
			});
			server({ filters: { dateRange: { enabled: true, selector: '#bfPicker', defaultRange: 'today' } } }, '<span id="bfPicker"></span>');
			expect(created.length).toBe(1);
			expect(document.querySelectorAll('#bfPicker input').length).toBe(0);
			expect(created[0].range.start instanceof Date).toBe(true);
			return until(function() { return requests.length >= 1; }).then(function() {
				var before = requests.length;
				created[0].setRange(new Date(2026, 4, 1, 0, 0, 0), new Date(2026, 4, 2, 0, 0, 0));
				created[0].options.onChange();
				return until(function() { return requests.length > before; });
			}).then(function() {
				expect(last().get('date_from')).toBe('2026-05-01 00:00:00');
			});
		});

		it('a combo box handed over is given the length select', function() {
			var seen = [];
			Tabla.use('comboBox', { init: function(select) { seen.push(select.className); }, getInstance: function() { return null; } });
			make();
			expect(seen.length).toBe(1);
			expect(seen[0]).toContain('tabla-length-select');
		});
	});

	// =========================================================================
	describe('Adapters', function() {
		beforeEach(setUp);
		afterEach(tearDown);

		it('use() with an unknown name warns and names the ones there are', function() {
			var mark = TablaLog.getErrors().length;
			expect(Tabla.use('teapot', {})).toBeNull();
			var warned = TablaLog.getErrors().slice(mark);
			expect(warned.length).toBe(1);
			expect(warned[0].message).toContain('comboBox');
		});

		it('use(name) alone reads what is set', function() {
			var modal = { prompt: function() {} };
			Tabla.use('modal', modal);
			expect(Tabla.use('modal')).toBe(modal);
			Tabla.use('modal', null);
			expect(Tabla.use('modal')).toBeNull();
		});

		it('advancedFilter without a filter builder warns how to hand one over, and the table still works', function() {
			var mark = TablaLog.getErrors().length;
			var table = make({ advancedFilter: { enabled: true } });
			expect(TablaLog.getErrors().slice(mark)[0].message).toContain("Tabla.use('advancedFilter'");
			expect(cellTexts(table, 'name').length).toBe(4);
		});

		it('advancedFilter hands the builder a button and the table', function() {
			var got = null;
			Tabla.use('advancedFilter', { init: function(button, options) { got = { button: button, options: options }; return {}; } });
			var table = make({ tableName: 'builtins_adv', advancedFilter: { enabled: true, urlPersistence: false } });
			expect(got.button.tagName).toBe('BUTTON');
			expect(got.options.dataTable).toBe(table);
			expect(typeof got.options.onApply).toBe('function');
		});

		it('saving a column profile asks the page\'s modal for the name', function() {
			var asked = null;
			Tabla.use('modal', { prompt: function(options) { asked = options; options.onConfirm('Mine'); } });
			var table = make({ columnProfiles: { enabled: true, storageKey: 'builtins_profiles_c', profiles: [{ name: 'All', columns: ['id', 'name', 'team', 'salary'] }] } });
			table._showSaveProfileDialog();
			expect(asked.title.length).toBeGreaterThan(0);
			expect(table.getProfiles().map(function(p) { return p.name; })).toContain('Mine');
			localStorage.removeItem('builtins_profiles_c');
			localStorage.removeItem('builtins_profiles_c_active');
		});
	});

	// =========================================================================
	describe('Live rows over a socket of its own', function() {
		var RealWebSocket;
		var sockets;

		function FakeSocket(url, protocols) {
			this.url = url;
			this.protocols = protocols;
			this.sent = [];
			this.closed = false;
			sockets.push(this);
		}
		FakeSocket.prototype.send = function(data) { this.sent.push(data); };
		FakeSocket.prototype.close = function() {
			this.closed = true;
			if (typeof this.onclose === 'function') { this.onclose({}); }
		};
		FakeSocket.prototype.open = function() { this.onopen({}); };
		FakeSocket.prototype.say = function(message) { this.onmessage({ data: typeof message === 'string' ? message : JSON.stringify(message) }); };
		FakeSocket.prototype.drop = function() { this.onclose({}); };

		beforeEach(function() {
			setUp();
			sockets = [];
			RealWebSocket = window.WebSocket;
			window.WebSocket = FakeSocket;
		});

		afterEach(function() {
			tearDown();
			window.WebSocket = RealWebSocket;
		});

		function live(options, hooks) {
			return make({
				liveBinding: Object.assign({ enabled: true, source: 'websocket', websocket: Object.assign({ url: 'ws://builtins.test/rows', retryDelay: 20 }, options || {}) }, hooks || {})
			});
		}

		it('opens the url, subscribes to each channel and says it is connected', function() {
			var connected = 0;
			var table = live({ channels: ['people', 'teams'] }, { onConnect: function() { connected++; } });
			expect(sockets.length).toBe(1);
			expect(sockets[0].url).toBe('ws://builtins.test/rows');
			expect(table.isLiveConnected()).toBe(false);
			sockets[0].open();
			expect(table.isLiveConnected()).toBe(true);
			expect(connected).toBe(1);
			expect(sockets[0].sent.map(function(s) { return JSON.parse(s); })).toEqual([
				{ type: 'subscribe', channel: 'people' },
				{ type: 'subscribe', channel: 'teams' }
			]);
		});

		it('writes the subscription the way subscribeMessage says', function() {
			live({ channel: 'people', subscribeMessage: function(channel) { return 'SUB ' + channel; } });
			sockets[0].open();
			expect(sockets[0].sent).toEqual(['SUB people']);
		});

		it('an update message changes the row, a delete removes it', function() {
			var table = live();
			sockets[0].open();
			sockets[0].say({ type: 'update', data: { id: 2, name: 'Jun Renamed', team: 'Design', salary: 1 } });
			expect(table.getData().filter(function(r) { return r.id === 2; })[0].name).toBe('Jun Renamed');
			sockets[0].say({ type: 'delete', id: 3 });
			return until(function() { return table.getData().length === 3; }).then(function() {
				expect(table.getData().map(function(r) { return r.id; }).indexOf(3)).toBe(-1);
			});
		});

		it('a message that is not JSON is warned about and changes nothing', function() {
			var table = live();
			sockets[0].open();
			var mark = TablaLog.getErrors().length;
			sockets[0].say('not json {');
			expect(TablaLog.getErrors().slice(mark).length).toBe(1);
			expect(table.getData().length).toBe(4);
		});

		it('opens again after the connection drops, and tells onDisconnect', function() {
			var dropped = 0;
			var table = live({}, { onDisconnect: function() { dropped++; } });
			sockets[0].open();
			sockets[0].drop();
			expect(table.isLiveConnected()).toBe(false);
			expect(dropped).toBe(1);
			return until(function() { return sockets.length === 2; }, 500).then(function() {
				expect(sockets.length).toBe(2);
				sockets[1].open();
				expect(table.isLiveConnected()).toBe(true);
			});
		});

		it('reconnect: false leaves a dropped connection closed', function() {
			live({ reconnect: false });
			sockets[0].open();
			sockets[0].drop();
			return wait(80).then(function() {
				expect(sockets.length).toBe(1);
			});
		});

		it('pause closes the socket and ignores its messages, resume opens a new one', function() {
			var table = live();
			sockets[0].open();
			table.pauseLiveBinding();
			expect(sockets[0].closed).toBe(true);
			expect(table.isLiveConnected()).toBe(false);
			return wait(60).then(function() {
				expect(sockets.length).toBe(1);
				table.resumeLiveBinding();
				expect(sockets.length).toBe(2);
				sockets[1].open();
				expect(table.isLiveConnected()).toBe(true);
			});
		});

		it('destroying the table closes the socket and nothing reopens', function() {
			var table = live();
			sockets[0].open();
			table.destroy();
			expect(sockets[0].closed).toBe(true);
			return wait(60).then(function() {
				expect(sockets.length).toBe(1);
			});
		});

		it('with no url and no shared socket it warns and the table still draws', function() {
			var mark = TablaLog.getErrors().length;
			var table = make({ liveBinding: { enabled: true, source: 'websocket', websocket: {} } });
			expect(sockets.length).toBe(0);
			expect(TablaLog.getErrors().slice(mark)[0].message).toContain("Tabla.use('socket'");
			expect(cellTexts(table, 'name').length).toBe(4);
		});

		it('a shared socket handed over is used in place of its own', function() {
			var subscribed = [];
			Tabla.use('socket', {
				subscribe: function(channel, handler) { subscribed.push({ channel: channel, handler: handler }); return function() {}; },
				on: function() {},
				off: function() {},
				isConnected: function() { return true; },
				isInitialized: function() { return true; },
				init: function() {},
				connect: function() {}
			});
			var table = live({ channel: 'people' });
			expect(sockets.length).toBe(0);
			expect(subscribed.length).toBe(1);
			expect(table.isLiveConnected()).toBe(true);
			subscribed[0].handler({ type: 'update', data: { id: 1, name: 'Shared', team: 'Ops', salary: 2 } });
			expect(table.getData()[0].name).toBe('Shared');
		});
	});

})(window, document);
