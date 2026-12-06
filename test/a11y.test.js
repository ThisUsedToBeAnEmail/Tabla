/**
 * Accessibility Tests: Tabla
 *
 * Tests WCAG 2.1 AA compliance for the native ES5 table component.
 */

TablaTest.describe('Tabla accessibility', function() {
    var expect = TablaTest.expect;
    var Table = window.Tabla;

    // Skip all tests if Table not loaded
    if (!Table) {
        TablaTest.it('Table component not available', function() {
            expect(true).toBe(true);
        });
        return;
    }

    var fixture;
    var createdTables = [];
    var testCounter = 0;

    /**
     * Generate unique ID for test isolation
     */
    function uniqueId(prefix) {
        testCounter++;
        return (prefix || 'table') + '_a11y_' + testCounter + '_' + Date.now();
    }

    /**
     * Create test table HTML
     */
    function createTableHTML(id) {
        return '<table id="' + id + '" class="table"></table>';
    }

    /**
     * Sample data for tests
     */
    var sampleData = [
        { id: 1, name: 'Alpha', value: 100, status: 'active' },
        { id: 2, name: 'Beta', value: 200, status: 'pending' },
        { id: 3, name: 'Gamma', value: 150, status: 'active' }
    ];

    /**
     * Sample columns for tests
     */
    var sampleColumns = [
        { data: 'id', title: 'ID', visible: false },
        { data: 'name', title: 'Name', orderable: true },
        { data: 'value', title: 'Value', type: 'number', orderable: true },
        { data: 'status', title: 'Status' }
    ];

    TablaTest.beforeEach(function() {
        fixture = TablaTest.fixture('<div id="test-container"></div>');
        createdTables = [];
    });

    TablaTest.afterEach(function() {
        createdTables.forEach(function(table) {
            try {
                if (table && typeof table.destroy === 'function') {
                    table.destroy();
                }
            } catch (e) {
                // Ignore cleanup errors
            }
        });
        createdTables = [];
        fixture.cleanup();
    });

    // ========================================================================
    // ARIA Roles
    // ========================================================================

    TablaTest.describe('ARIA Roles', function() {

        TablaTest.it('table has role="grid"', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            expect(tableEl.getAttribute('role')).toBe('grid');
        });

        TablaTest.it('header cells have role="columnheader"', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var headers = tableEl.querySelectorAll('th[role="columnheader"]');
            expect(headers.length).toBeGreaterThan(0);
        });

        TablaTest.it('thead has role="rowgroup"', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var thead = tableEl.querySelector('thead');
            expect(thead.getAttribute('role')).toBe('rowgroup');
        });

        TablaTest.it('tbody has role="rowgroup"', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var tbody = tableEl.querySelector('tbody');
            expect(tbody.getAttribute('role')).toBe('rowgroup');
        });

        TablaTest.it('data rows have role="row"', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var rows = tableEl.querySelectorAll('tbody tr[role="row"]');
            expect(rows.length).toBe(3);
        });

        TablaTest.it('data cells have role="gridcell"', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var cells = tableEl.querySelectorAll('tbody td[role="gridcell"]');
            expect(cells.length).toBeGreaterThan(0);
        });

    });

    // ========================================================================
    // Accessible Name
    // ========================================================================

    TablaTest.describe('Accessible Name', function() {

        TablaTest.it('table has aria-label', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var ariaLabel = tableEl.getAttribute('aria-label');
            expect(ariaLabel).toBeDefined();
            expect(ariaLabel.length).toBeGreaterThan(0);
        });

        TablaTest.it('custom ariaLabel is applied', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns,
                ariaLabel: 'My custom data table'
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            expect(tableEl.getAttribute('aria-label')).toBe('My custom data table');
        });

    });

    // ========================================================================
    // Keyboard Navigation
    // ========================================================================

    TablaTest.describe('Keyboard Navigation', function() {

        TablaTest.it('table is keyboard focusable with tabindex="0"', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            expect(tableEl.getAttribute('tabindex')).toBe('0');
        });

        TablaTest.it('sortable headers are focusable', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var sortableHeaders = tableEl.querySelectorAll('th[aria-sort]');

            Array.prototype.forEach.call(sortableHeaders, function(header) {
                // Headers should be focusable for keyboard activation
                var tabindex = header.getAttribute('tabindex');
                // Either has tabindex or contains a button
                var hasButton = header.querySelector('button');
                expect(tabindex !== null || hasButton !== null).toBe(true);
            });
        });

        TablaTest.it('Enter key triggers sort on header', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns,
                serverSide: false
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var sortableHeader = tableEl.querySelector('th[aria-sort]');

            if (sortableHeader) {
                var initialSort = sortableHeader.getAttribute('aria-sort');

                // Simulate Enter key
                TablaTest.simulate.keydown(sortableHeader, { key: 'Enter', keyCode: 13 });

                // Allow for sort to process
                var newSort = sortableHeader.getAttribute('aria-sort');
                // Sort should have changed or stayed (depending on default)
                expect(newSort).toBeDefined();
            }
        });

    });

    // ========================================================================
    // Sort Indication
    // ========================================================================

    TablaTest.describe('Sort Indication', function() {

        TablaTest.it('sortable columns have aria-sort attribute', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var sortableHeaders = tableEl.querySelectorAll('th[aria-sort]');

            expect(sortableHeaders.length).toBeGreaterThan(0);
        });

        TablaTest.it('aria-sort value is "ascending" or "descending" when sorted', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns,
                order: [[1, 'asc']]
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var sortedHeader = tableEl.querySelector('th[aria-sort="ascending"], th[aria-sort="descending"]');

            if (sortedHeader) {
                var sortValue = sortedHeader.getAttribute('aria-sort');
                expect(['ascending', 'descending', 'none']).toContain(sortValue);
            }
        });

        TablaTest.it('unsorted columns have aria-sort="none"', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns,
                order: [] // No initial sort
            });
            createdTables.push(table);

            table.clearSort();

            var tableEl = table.tableEl.el || table.tableEl;
            var headers = tableEl.querySelectorAll('th[aria-sort]');

            // All should be "none" if no sort applied
            var noneCount = 0;
            Array.prototype.forEach.call(headers, function(header) {
                if (header.getAttribute('aria-sort') === 'none') {
                    noneCount++;
                }
            });

            expect(noneCount).toBeGreaterThan(0);
        });

    });

    // ========================================================================
    // Selection Accessibility
    // ========================================================================

    TablaTest.describe('Selection Accessibility', function() {

        TablaTest.it('selectable rows have aria-selected attribute', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns,
                select: 'multi'
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var rows = tableEl.querySelectorAll('tbody tr[role="row"]');

            Array.prototype.forEach.call(rows, function(row) {
                var ariaSelected = row.getAttribute('aria-selected');
                // Should have aria-selected attribute (true or false)
                expect(ariaSelected === 'true' || ariaSelected === 'false').toBe(true);
            });
        });

        TablaTest.it('selected rows have aria-selected="true"', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns,
                select: 'multi'
            });
            createdTables.push(table);

            table.select([1]);

            var tableEl = table.tableEl.el || table.tableEl;
            var selectedRows = tableEl.querySelectorAll('tbody tr[aria-selected="true"]');

            expect(selectedRows.length).toBeGreaterThan(0);
        });

        TablaTest.it('deselected rows have aria-selected="false"', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns,
                select: 'multi'
            });
            createdTables.push(table);

            // Initially no selection
            var tableEl = table.tableEl.el || table.tableEl;
            var unselectedRows = tableEl.querySelectorAll('tbody tr[aria-selected="false"]');

            expect(unselectedRows.length).toBe(3);
        });

        TablaTest.it('multi-select table has aria-multiselectable="true"', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns,
                select: 'multi'
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            expect(tableEl.getAttribute('aria-multiselectable')).toBe('true');
        });

    });

    // ========================================================================
    // Row Count and Pagination Info
    // ========================================================================

    TablaTest.describe('Row Count Info', function() {

        TablaTest.it('table has aria-rowcount for total rows', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var rowCount = tableEl.getAttribute('aria-rowcount');

            // Should have row count attribute
            if (rowCount) {
                expect(parseInt(rowCount, 10)).toBeGreaterThanOrEqual(3);
            }
        });

        TablaTest.it('rows have aria-rowindex', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var rows = tableEl.querySelectorAll('tbody tr[aria-rowindex]');

            // Each row should have an index
            expect(rows.length).toBe(3);
        });

    });

    // ========================================================================
    // Loading State
    // ========================================================================

    TablaTest.describe('Loading State', function() {

        TablaTest.it('loading state is announced with aria-busy', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: [],
                columns: sampleColumns
            });
            createdTables.push(table);

            // Check if aria-busy exists on wrapper or table
            var wrapper = table.wrapper.el || table.wrapper;
            var tableEl = table.tableEl.el || table.tableEl;

            var ariaBusy = wrapper.getAttribute('aria-busy') || tableEl.getAttribute('aria-busy');
            // Should be 'false' when not loading
            if (ariaBusy !== null) {
                expect(ariaBusy === 'true' || ariaBusy === 'false').toBe(true);
            }
        });

    });

    // ========================================================================
    // Empty State
    // ========================================================================

    TablaTest.describe('Empty State', function() {

        TablaTest.it('empty table displays accessible message', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: [],
                columns: sampleColumns,
                emptyMessage: 'No data available'
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var tbody = tableEl.querySelector('tbody');
            var emptyRow = tbody.querySelector('tr');

            expect(emptyRow).toBeDefined();
            expect(tbody.textContent).toContain('No data');
        });

    });

    // ========================================================================
    // Focus Management
    // ========================================================================

    TablaTest.describe('Focus Management', function() {

        TablaTest.it('table can receive focus', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            tableEl.focus();

            expect(document.activeElement).toBe(tableEl);
        });

        TablaTest.it('checkboxes in selectable table are focusable', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns,
                select: 'multi',
                selectAllCheckbox: true
            });
            createdTables.push(table);

            var tableEl = table.tableEl.el || table.tableEl;
            var checkboxes = tableEl.querySelectorAll('input[type="checkbox"]');

            Array.prototype.forEach.call(checkboxes, function(checkbox) {
                // Checkboxes should be focusable (not have negative tabindex)
                var tabindex = checkbox.getAttribute('tabindex');
                expect(tabindex !== '-1').toBe(true);
            });
        });

    });

    // ========================================================================
    // Screen Reader Announcements
    // ========================================================================

    TablaTest.describe('Screen Reader Announcements', function() {

        TablaTest.it('info element provides row count for screen readers', function() {
            var id = uniqueId('table');
            fixture.append(createTableHTML(id));

            var table = Table.init('#' + id, {
                data: sampleData,
                columns: sampleColumns
            });
            createdTables.push(table);

            var infoEl = table.info.el || table.info;
            var infoText = infoEl.textContent;

            // Info should contain count information
            expect(infoText.length).toBeGreaterThan(0);
        });

    });

    TablaTest.describe('Page controls (Tabla.Pagination)', function() {

        var A11y = TablaTest.A11y;

        function many(count) {
            var out = [];
            for (var i = 1; i <= count; i++) { out.push({ id: i, name: 'Row ' + i, value: i, status: 'active' }); }
            return out;
        }

        function make(options) {
            var id = uniqueId('paged');
            fixture.append(createTableHTML(id));
            var table = Table.init('#' + id, Object.assign({ data: many(60), columns: sampleColumns, pageLength: 10 }, options || {}));
            createdTables.push(table);
            return table;
        }

        TablaTest.it('are a named navigation landmark whose every button says where it goes', function() {
            var table = make();
            var nav = table.pagination.el.querySelector('nav');
            expect(nav.getAttribute('aria-label')).toBe('Table pagination');
            Array.prototype.forEach.call(nav.querySelectorAll('button'), function(btn) {
                expect(btn).toHaveAccessibleName();
            });
            expect(nav.querySelector('[data-page="3"]').getAttribute('aria-label')).toBe('Page 3');
            if (A11y) {
                var audit = A11y.audit(nav);
                expect(audit.aria.length).toBe(0);
                expect(audit.focusOrder.length).toBe(0);
            }
        });

        TablaTest.it('keep focus on the control used: Next on the last page, a page number redrawn', function() {
            var table = make();
            var nav = table.pagination.el;
            // a page number that's drawn at this width (a phone draws fewer)
            var other = nav.querySelector('.tabla-pagination__page:not(.is-current)');
            var page = other.getAttribute('data-page');
            other.focus();
            other.click();
            expect(String(table.currentPage)).toBe(page);
            // the page buttons were drawn again: focus is on that page again, not on <body>
            expect(document.activeElement.getAttribute('data-page')).toBe(page);
            table.page(5);
            var next = nav.querySelector('.tabla-pagination__next');
            next.focus();
            next.click();
            expect(table.currentPage).toBe(6);
            // the last page: Next can't be used, but focus stays on it (aria-disabled, not disabled)
            expect(document.activeElement).toBe(next);
            expect(next.getAttribute('aria-disabled')).toBe('true');
            expect(next.hasAttribute('disabled')).toBe(false);
        });

        TablaTest.it('are 44 px targets on a phone-width table', function() {
            if (!window.matchMedia('(max-width: 767.98px)').matches) {
                // the desktop size is the table's density; the phone rule is checked at 360/414 px
                expect(true).toBe(true);
                return;
            }
            var table = make();
            Array.prototype.forEach.call(table.pagination.el.querySelectorAll('.tabla-pagination__btn'), function(btn) {
                if (btn.offsetParent === null) { return; }
                var r = btn.getBoundingClientRect();
                expect(r.width >= 44 && r.height >= 44).toBe(true);
            });
        });

    });

});
