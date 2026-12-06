/**
 * Tabla Server-Side Tests
 *
 * Tests for AJAX/server-side data loading, pagination, sorting, and searching.
 * Requests are answered by TABLA_TEST_MOCKS (test/support.js).
 */
(function(window) {
    'use strict';

    var Table = window.Tabla;
    var D = window.Tabla && window.Tabla.Dom;

    // Skip if Table not loaded
    if (!Table) {
        console.warn('[Tabla Server-Side Tests] Tabla not loaded, skipping tests');
        return;
    }

    var expect = TablaTest.expect;
    var fixture;
    var testCounter = 0;
    var createdTables = [];

    // ============================================================================
    // Test Utilities
    // ============================================================================

    var TestUtils = {
        /**
         * Generate unique ID for test isolation
         */
        uniqueId: function(prefix) {
            testCounter++;
            return (prefix || 'table') + '_ss_' + testCounter + '_' + Date.now();
        },

        /**
         * Create test table HTML
         */
        createTableHTML: function(id) {
            return '<table id="' + id + '" class="table"></table>';
        },

        /**
         * Sample columns for tests
         */
        sampleColumns: [
            { data: 'id', title: 'ID', visible: false },
            { data: 'name', title: 'Name', orderable: true },
            { data: 'value', title: 'Value', type: 'number', orderable: true },
            { data: 'status', title: 'Status' },
            { data: 'created_at', title: 'Created', type: 'date' }
        ],

        /**
         * A server response: rows with recordsTotal and recordsFiltered
         */
        createServerResponse: function(options) {
            options = options || {};
            var data = options.data || [];
            var recordsTotal = options.recordsTotal !== undefined ? options.recordsTotal : data.length;
            var recordsFiltered = options.recordsFiltered !== undefined ? options.recordsFiltered : recordsTotal;
            var draw = options.draw || 1;

            return {
                draw: draw,
                recordsTotal: recordsTotal,
                recordsFiltered: recordsFiltered,
                data: data
            };
        },

        /**
         * Generate sample data items
         */
        generateData: function(count, startId) {
            startId = startId || 1;
            var data = [];
            for (var i = 0; i < count; i++) {
                var id = startId + i;
                data.push({
                    id: id,
                    name: 'Item ' + id,
                    value: Math.floor(Math.random() * 1000),
                    status: id % 3 === 0 ? 'active' : (id % 3 === 1 ? 'pending' : 'inactive'),
                    created_at: '2024-01-' + String((id % 28) + 1).padStart(2, '0')
                });
            }
            return data;
        },

        /**
         * Get the underlying DOM element from a Tabla.Dom wrapper or element
         */
        getEl: function(obj) {
            return obj && obj.el ? obj.el : obj;
        },

        /**
         * Wait for specified ms
         */
        wait: function(ms) {
            return new Promise(function(resolve) {
                setTimeout(resolve, ms);
            });
        }
    };

    // ============================================================================
    // Server-Side Tests
    // ============================================================================

    TablaTest.describe('Tabla server side', function() {

        // ============================================================================
        // Test Setup/Teardown
        // ============================================================================

        TablaTest.beforeEach(function() {
            fixture = TablaTest.fixture('<div id="test-container"></div>');
            createdTables = [];
        });

        TablaTest.afterEach(function() {
            // Destroy all created tables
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

            // Reset mocks
            if (typeof TABLA_TEST_MOCKS !== 'undefined' && TABLA_TEST_MOCKS.clearResponses) {
                TABLA_TEST_MOCKS.clearResponses();
            }

            fixture.cleanup();
        });

        // ============================================================================
        // Basic AJAX Loading
        // ============================================================================

        TablaTest.describe('AJAX Data Loading', function() {

            TablaTest.it('should load data from ajaxUrl', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                var mockData = TestUtils.generateData(10);

                // Mock the API response
                TABLA_TEST_MOCKS.addResponse('/api/test-data', TestUtils.createServerResponse({
                    data: mockData,
                    recordsTotal: 100,
                    recordsFiltered: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/test-data',
                    columns: TestUtils.sampleColumns,
                    serverSide: true,
                    pageLength: 10
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(table.data.length).toBe(10);
                    expect(table.totalRecords).toBe(100);
                });
            });

            TablaTest.it('should load data from ajax object with url', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                var mockData = TestUtils.generateData(5);

                TABLA_TEST_MOCKS.addResponse('/api/ajax-object', TestUtils.createServerResponse({
                    data: mockData,
                    recordsTotal: 50
                }));

                var table = Table.init('#' + id, {
                    ajax: {
                        url: '/api/ajax-object'
                    },
                    columns: TestUtils.sampleColumns,
                    serverSide: true
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(table.data.length).toBe(5);
                });
            });

            TablaTest.it('should handle empty response', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/empty', TestUtils.createServerResponse({
                    data: [],
                    recordsTotal: 0
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/empty',
                    columns: TestUtils.sampleColumns,
                    serverSide: true
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(table.data.length).toBe(0);
                    expect(table.totalRecords).toBe(0);
                });
            });

        });

        // ============================================================================
        // Server-Side Pagination
        // ============================================================================

        TablaTest.describe('Server-Side Pagination', function() {

            TablaTest.it('should start on page 1', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/paginated', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/paginated',
                    columns: TestUtils.sampleColumns,
                    serverSide: true,
                    pageLength: 10
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(table.currentPage).toBe(1);
                });
            });

            TablaTest.it('should update totalRecords from server response', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/with-total', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 500,
                    recordsFiltered: 500
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/with-total',
                    columns: TestUtils.sampleColumns,
                    serverSide: true,
                    pageLength: 10
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(table.totalRecords).toBe(500);
                    expect(table.filteredRecords).toBe(500);
                });
            });

            TablaTest.it('should have page method', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/page-method', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/page-method',
                    columns: TestUtils.sampleColumns,
                    serverSide: true,
                    pageLength: 10
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(typeof table.page).toBe('function');
                });
            });

            TablaTest.it('should have pageLength method', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/pagelength', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/pagelength',
                    columns: TestUtils.sampleColumns,
                    serverSide: true,
                    pageLength: 10
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(typeof table.pageLength).toBe('function');
                });
            });

        });

        // ============================================================================
        // Server-Side Sorting
        // ============================================================================

        TablaTest.describe('Server-Side Sorting', function() {

            TablaTest.it('should have order method', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/sort', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/sort',
                    columns: TestUtils.sampleColumns,
                    serverSide: true,
                    pageLength: 10
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(typeof table.order).toBe('function');
                });
            });

            TablaTest.it('should update sortOrder when order is called', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/sort-state', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/sort-state',
                    columns: TestUtils.sampleColumns,
                    serverSide: true
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    table.order([[1, 'asc']]);
                    expect(table.sortOrder.length).toBe(1);
                    // sortOrder stores objects with column and dir properties
                    expect(table.sortOrder[0]).toEqual({ column: 1, dir: 'asc' });
                });
            });

            TablaTest.it('should have clearSort method', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/clear-sort', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/clear-sort',
                    columns: TestUtils.sampleColumns,
                    serverSide: true
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(typeof table.clearSort).toBe('function');
                });
            });

            TablaTest.it('should clear sortOrder when clearSort is called', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/clear-sort-state', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/clear-sort-state',
                    columns: TestUtils.sampleColumns,
                    serverSide: true
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    table.order([[1, 'asc']]);
                    expect(table.sortOrder.length).toBe(1);
                    table.clearSort();
                    expect(table.sortOrder.length).toBe(0);
                });
            });

        });

        // ============================================================================
        // Server-Side Search
        // ============================================================================

        TablaTest.describe('Server-Side Search', function() {

            TablaTest.it('should have search method', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/search', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/search',
                    columns: TestUtils.sampleColumns,
                    serverSide: true
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(typeof table.search).toBe('function');
                });
            });

            TablaTest.it('should update searchQuery when search is called', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/search-query', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/search-query',
                    columns: TestUtils.sampleColumns,
                    serverSide: true,
                    searchDelay: 0  // Disable debounce for testing
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    table.search('test query');
                    // Wait for the (now 0ms) debounce timeout to execute
                    return TestUtils.wait(10);
                }).then(function() {
                    expect(table.searchQuery).toBe('test query');
                });
            });

            TablaTest.it('should have clearSearch method', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/clear-search', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/clear-search',
                    columns: TestUtils.sampleColumns,
                    serverSide: true
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(typeof table.clearSearch).toBe('function');
                });
            });

            TablaTest.it('should clear searchQuery when clearSearch is called', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/clear-search-query', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/clear-search-query',
                    columns: TestUtils.sampleColumns,
                    serverSide: true,
                    searchDelay: 0  // Disable debounce for testing
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    table.search('query');
                    // Wait for debounce
                    return TestUtils.wait(10);
                }).then(function() {
                    expect(table.searchQuery).toBe('query');
                    table.clearSearch();
                    // Wait for debounce
                    return TestUtils.wait(10);
                }).then(function() {
                    expect(table.searchQuery).toBe('');
                });
            });

        });

        // ============================================================================
        // Error Handling
        // ============================================================================

        TablaTest.describe('Error Handling', function() {

            TablaTest.it('should not crash on error response', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                // Mock an error-like response
                TABLA_TEST_MOCKS.addResponse('/api/error', {
                    error: 'Internal Server Error',
                    success: false
                });

                var table = Table.init('#' + id, {
                    ajax: '/api/error',
                    columns: TestUtils.sampleColumns,
                    serverSide: true
                });

                createdTables.push(table);

                return TestUtils.wait(200).then(function() {
                    // Table should still exist and not crash
                    expect(table).toBeDefined();
                    expect(table.isDestroyed).toBe(false);
                });
            });

            TablaTest.it('should handle malformed response gracefully', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                // This returns something that's not proper table data
                TABLA_TEST_MOCKS.addResponse('/api/malformed', {
                    unexpected: 'format'
                });

                var table = Table.init('#' + id, {
                    ajax: '/api/malformed',
                    columns: TestUtils.sampleColumns,
                    serverSide: true
                });

                createdTables.push(table);

                return TestUtils.wait(200).then(function() {
                    // Table should handle gracefully
                    expect(table).toBeDefined();
                    expect(table.isDestroyed).toBe(false);
                });
            });

        });

        // ============================================================================
        // Reload Method
        // ============================================================================

        TablaTest.describe('Reload', function() {

            TablaTest.it('should have reload method', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/reload', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/reload',
                    columns: TestUtils.sampleColumns,
                    serverSide: true
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(typeof table.reload).toBe('function');
                });
            });

        });

        // ============================================================================
        // Extra AJAX Data Configuration
        // ============================================================================

        TablaTest.describe('Extra AJAX Data', function() {

            TablaTest.it('should support extraAjaxData config as object', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/extra-data', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/extra-data',
                    columns: TestUtils.sampleColumns,
                    serverSide: true,
                    extraAjaxData: {
                        customFilter: 'active',
                        userId: 123
                    }
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(table.config.extraAjaxData).toBeDefined();
                    expect(table.config.extraAjaxData.customFilter).toBe('active');
                    expect(table.config.extraAjaxData.userId).toBe(123);
                });
            });

            TablaTest.it('should support extraAjaxData config as function', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/extra-fn', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/extra-fn',
                    columns: TestUtils.sampleColumns,
                    serverSide: true,
                    extraAjaxData: function() {
                        return { dynamic: 'value' };
                    }
                });

                createdTables.push(table);

                return TestUtils.wait(150).then(function() {
                    expect(typeof table.config.extraAjaxData).toBe('function');
                });
            });

        });

        // ============================================================================
        // Processing Indicator
        // ============================================================================

        TablaTest.describe('Processing Indicator', function() {

            TablaTest.it('should support processing config option', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/processing', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/processing',
                    columns: TestUtils.sampleColumns,
                    serverSide: true,
                    processing: true
                });

                createdTables.push(table);

                expect(table.config.processing).toBe(true);
            });

        });

        // ============================================================================
        // serverSide Flag
        // ============================================================================

        TablaTest.describe('serverSide Configuration', function() {

            TablaTest.it('should set serverSide flag in config', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                TABLA_TEST_MOCKS.addResponse('/api/ss-flag', TestUtils.createServerResponse({
                    data: TestUtils.generateData(10),
                    recordsTotal: 100
                }));

                var table = Table.init('#' + id, {
                    ajax: '/api/ss-flag',
                    columns: TestUtils.sampleColumns,
                    serverSide: true
                });

                createdTables.push(table);

                expect(table.config.serverSide).toBe(true);
            });

            TablaTest.it('should default serverSide to false when not specified', function() {
                var id = TestUtils.uniqueId('table');
                fixture.append(TestUtils.createTableHTML(id));

                var table = Table.init('#' + id, {
                    data: TestUtils.generateData(5),
                    columns: TestUtils.sampleColumns
                });

                createdTables.push(table);

                expect(table.config.serverSide).toBe(false);
            });

        });

        // ============================================================================
        // Paging through Tabla.Pagination, against a server
        // ============================================================================

        TablaTest.describe('Server paging (Tabla.Pagination)', function() {

            var originalFetch;
            var requests;
            var respond;

            var cols = [
                { data: 'id', title: 'ID' },
                { data: 'name', title: 'Name', orderable: true }
            ];

            function rowsFrom(from, count) {
                var out = [];
                for (var i = from; i < from + count; i++) { out.push({ id: i, name: 'Item ' + i }); }
                return out;
            }

            function query(url) {
                var out = {};
                new URLSearchParams(String(url).split('?')[1] || '').forEach(function(v, k) { out[k] = v; });
                return out;
            }

            function waitFor(cond, ms) {
                var until = Date.now() + (ms || 2000);
                return new Promise(function(resolve) {
                    (function poll() {
                        if (cond() || Date.now() > until) { resolve(); return; }
                        setTimeout(poll, 10);
                    })();
                });
            }

            // 95 rows, paged by page/limit, totals as recordsTotal and recordsFiltered
            function pagedServer(url, params) {
                var page = Number(params.page) || 1;
                var limit = Number(params.limit) || 10;
                var from = (page - 1) * limit + 1;
                return { body: { draw: Number(params.draw), recordsTotal: 95, recordsFiltered: 95, data: rowsFrom(from, Math.max(0, Math.min(limit, 96 - from))) } };
            }

            // 35 rows by cursor (the id after which to start); no total
            function cursorServer(url, params) {
                var after = Number(params.cursor) || 0;
                var limit = Number(params.limit) || 10;
                var data = rowsFrom(after + 1, Math.max(0, Math.min(limit, 35 - after)));
                var last = data.length ? data[data.length - 1].id : after;
                return { body: { data: data, next_cursor: last < 35 ? String(last) : null } };
            }

            function ids(table) {
                return Array.prototype.map.call(table.tbody.el.querySelectorAll('tr.tabla-row'), function(tr) {
                    return Number(tr.getAttribute('data-id'));
                });
            }

            function make(options) {
                var id = TestUtils.uniqueId('paged');
                fixture.append('<div id="' + id + '"></div>');
                var table = Table.init('#' + id, Object.assign({ ajax: '/api/paged-rows', columns: cols, serverSide: true, pageLength: 10 }, options));
                createdTables.push(table);
                return table;
            }

            function pager(table) { return table.pagination.el; }

            function click(el) {
                el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            }

            TablaTest.beforeEach(function() {
                requests = [];
                respond = pagedServer;
                originalFetch = window.fetch;
                window.fetch = function(url, options) {
                    var entry = { url: String(url), params: query(url) };
                    requests.push(entry);
                    return new Promise(function(resolve, reject) {
                        var r = respond(entry.url, entry.params, entry);
                        // (ignoreAbort: a response already on its way when the request was dropped)
                        if (options && options.signal && !(r && r.ignoreAbort)) {
                            options.signal.addEventListener('abort', function() {
                                reject(new DOMException('The operation was aborted', 'AbortError'));
                            });
                        }
                        if (!r) { return; }
                        setTimeout(function() {
                            resolve(new Response(JSON.stringify(r.body), {
                                status: r.status || 200,
                                headers: { 'Content-Type': 'application/json' }
                            }));
                        }, r.delay || 5);
                    });
                };
                TablaLog.reset();
            });

            TablaTest.afterEach(function() {
                window.fetch = originalFetch;
                TablaLog.reset();
            });

            TablaTest.it('a page clicked while another loads is the one shown (the second click was dropped)', function() {
                var errors = 0;
                var table = make({ onError: function() { errors++; } });
                return waitFor(function() { return ids(table).length === 10; }).then(function() {
                    // page 2 answers slowly, page 3 at once
                    respond = function(url, params) {
                        var r = pagedServer(url, params);
                        if (params.page === '2') { r.delay = 150; }
                        return r;
                    };
                    click(pager(table).querySelector('[data-page="2"]'));
                    click(pager(table).querySelector('[data-page="3"]'));
                    return new Promise(function(resolve) { setTimeout(resolve, 250); });
                }).then(function() {
                    expect(requests.map(function(r) { return r.params.page; })).toEqual(['1', '2', '3']);
                    expect(table.currentPage).toBe(3);
                    expect(ids(table)[0]).toBe(21);
                    // the dropped request is no error
                    expect(errors).toBe(0);
                    expect(pager(table).querySelector('[aria-current="page"]').textContent).toBe('3');
                    // every request still carries its draw counter (B1 renamed only the property)
                    expect(requests.map(function(r) { return r.params.draw; })).toEqual(['1', '2', '3']);
                });
            });

            TablaTest.it('a late response for a page left behind never lands over the newer one', function() {
                var table = make();
                return waitFor(function() { return ids(table).length === 10; }).then(function() {
                    respond = function(url, params) {
                        var r = pagedServer(url, params);
                        if (params.page === '2') { r.delay = 150; r.ignoreAbort = true; }
                        return r;
                    };
                    table.page(2);
                    table.page(3);
                    return new Promise(function(resolve) { setTimeout(resolve, 250); });
                }).then(function() {
                    expect(table.currentPage).toBe(3);
                    expect(ids(table)[0]).toBe(21);
                });
            });

            TablaTest.it('a response with only recordsTotal pages by it (it used to count the rows of the page)', function() {
                respond = function(url, params) {
                    var r = pagedServer(url, params);
                    delete r.body.recordsFiltered;
                    return r;
                };
                var table = make();
                return waitFor(function() { return ids(table).length === 10; }).then(function() {
                    expect(table.filteredRecords).toBe(95);
                    expect(table.page().pages).toBe(10);
                    expect(pager(table).querySelector('[data-page="10"]')).not.toBeNull();
                });
            });

            TablaTest.it("pagingType 'cursor': ?cursor= from next_cursor, back again, no total", function() {
                respond = cursorServer;
                var table = make({ pagingType: 'cursor' });
                return waitFor(function() { return ids(table).length === 10; }).then(function() {
                    expect(requests[0].params.cursor).toBeUndefined();
                    expect(requests[0].params.page).toBeUndefined();
                    expect(requests[0].params.limit).toBe('10');
                    expect(pager(table).querySelector('.tabla-pagination--simple')).not.toBeNull();
                    expect(table.info.el.textContent).toBe('Showing 1 to 10');
                    click(pager(table).querySelector('.tabla-pagination__next'));
                    return waitFor(function() { return ids(table)[0] === 11; });
                }).then(function() {
                    expect(requests[1].params.cursor).toBe('10');
                    expect(table.currentPage).toBe(2);
                    expect(table.info.el.textContent).toBe('Showing 11 to 20');
                    expect(pager(table).querySelector('.tabla-pagination__current').textContent).toBe('Page 2');
                    table.page('next');
                    return waitFor(function() { return ids(table)[0] === 21; });
                }).then(function() {
                    table.page('next');
                    return waitFor(function() { return ids(table)[0] === 31; });
                }).then(function() {
                    expect(ids(table).length).toBe(5);
                    expect(pager(table).querySelector('.tabla-pagination__next').getAttribute('aria-disabled')).toBe('true');
                    click(pager(table).querySelector('.tabla-pagination__prev'));
                    return waitFor(function() { return ids(table)[0] === 21; });
                }).then(function() {
                    expect(requests[requests.length - 1].params.cursor).toBe('20');
                    expect(table.currentPage).toBe(3);
                    // a sort goes back to the first page: no cursor, and nothing to go back to
                    click(table.thead.el.querySelectorAll('th.tabla-sortable')[1]);
                    return waitFor(function() { return ids(table)[0] === 1; });
                }).then(function() {
                    expect(requests[requests.length - 1].params.cursor).toBeUndefined();
                    expect(table.currentPage).toBe(1);
                    expect(pager(table).querySelector('.tabla-pagination__prev').getAttribute('aria-disabled')).toBe('true');
                });
            });

            TablaTest.it('a failed cursor move keeps the rows; Try again asks for the same cursor', function() {
                respond = cursorServer;
                var table = make({ pagingType: 'cursor' });
                return waitFor(function() { return ids(table).length === 10; }).then(function() {
                    respond = function() { return { status: 500, body: { error: 'down' } }; };
                    table.page('next');
                    return waitFor(function() { return !pager(table).querySelector('.tabla-pagination__status').hidden; });
                }).then(function() {
                    expect(ids(table)[0]).toBe(1);
                    expect(table.currentPage).toBe(1);
                    respond = cursorServer;
                    click(pager(table).querySelector('.tabla-pagination__retry'));
                    return waitFor(function() { return ids(table)[0] === 11; });
                }).then(function() {
                    expect(requests[requests.length - 1].params.cursor).toBe('10');
                    expect(table.currentPage).toBe(2);
                    expect(pager(table).querySelector('.tabla-pagination__status').hidden).toBe(true);
                });
            });

            TablaTest.it("pagingType 'loadmore' from the server: each page added; a failure keeps them", function() {
                var table = make({ pagingType: 'loadmore' });
                return waitFor(function() { return ids(table).length === 10; }).then(function() {
                    click(pager(table).querySelector('.tabla-pagination__more'));
                    return waitFor(function() { return ids(table).length === 20; });
                }).then(function() {
                    expect(requests[1].params.page).toBe('2');
                    expect(ids(table)[10]).toBe(11);
                    expect(table.info.el.textContent).toBe('Showing 1 to 20 of 95 entries');
                    respond = function() { return { status: 500, body: { error: 'down' } }; };
                    table.loadMore();
                    return waitFor(function() { return pager(table).querySelector('.tabla-pagination__more').textContent === 'Try again'; });
                }).then(function() {
                    expect(ids(table).length).toBe(20);
                    expect(table.currentPage).toBe(2);
                    respond = pagedServer;
                    click(pager(table).querySelector('.tabla-pagination__more'));
                    return waitFor(function() { return ids(table).length === 30; });
                }).then(function() {
                    expect(requests[requests.length - 1].params.page).toBe('3');
                    expect(table.currentPage).toBe(3);
                });
            });

            TablaTest.it('destroy() with a page in flight: the late response is ignored', function() {
                var table = make();
                return waitFor(function() { return ids(table).length === 10; }).then(function() {
                    respond = function(url, params) { var r = pagedServer(url, params); r.delay = 60; return r; };
                    table.page(2);
                    table.destroy();
                    return new Promise(function(resolve) { setTimeout(resolve, 120); });
                }).then(function() {
                    expect(table.data[0].id).toBe(1);
                });
            });

        });

    }); // Tabla server side

})(window);
