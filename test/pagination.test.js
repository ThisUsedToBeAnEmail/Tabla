/**
 * Tabla.Pagination Tests
 *
 * The headless state machine: offset and cursor maths, navigation, load-more accumulation,
 * the manual integration primitives (guard/setResult/setLoading/setError/setTotal/setHasMore/
 * setCursors), retry() and the `load(req)` auto-load path, all headless. The `url` adapter and
 * infinite scroll are in pagination-loading.test.js, the controls in pagination-controls.test.js.
 */
(function() {
	'use strict';

	var expect = TablaTest.expect;
	var Pagination = Tabla.Pagination;

	function deferred() {
		var resolve, reject;
		var promise = new Promise(function(res, rej) { resolve = res; reject = rej; });
		return { promise: promise, resolve: resolve, reject: reject };
	}

	// A warning goes to the console and out as a tabla:warning event, which test/support.js
	// keeps in TablaLog: tests watch for the record.
	function warnedSince(mark) {
		var errs = TablaLog.getErrors();
		return errs.slice(mark).some(function(e) { return e.level === 'warning'; });
	}

	describe('Tabla.Pagination', function() {
		// what is recorded is counted: the log starts empty, so nothing another suite
		// recorded counts here
		beforeEach(function() {
			TablaLog.reset();
		});

		afterEach(function() {
			TablaLog.reset();
		});

		var instances;

		beforeEach(function() {
			instances = [];
		});

		afterEach(function() {
			instances.forEach(function(p) { if (p && p.destroy) { p.destroy(); } });
			Pagination.destroyAll();
		});

		function make(options) {
			var p = Pagination.init(null, options);
			instances.push(p);
			return p;
		}

		// =====================================================================
		// Construction / component interface
		// =====================================================================

		describe('construction', function() {
			it('runs headless when no container is given', function() {
				var p = make({});
				expect(p.container).toBeNull();
			});

			it('warns and runs headless when a container selector matches nothing', function() {
				var mark = TablaLog.getErrors().length;
				var p = Pagination.init('#does-not-exist-anywhere', {});
				instances.push(p);
				expect(warnedSince(mark)).toBe(true);
				expect(p.container).toBeNull();
			});

			it('assigns a unique id when none is given', function() {
				var a = make({});
				var b = make({});
				expect(a.id).not.toBe(b.id);
			});

			it('uses a given id', function() {
				var p = make({ id: 'my-pager' });
				expect(p.id).toBe('my-pager');
			});

			it('is found again through getInstance(id)', function() {
				var p = make({ id: 'findable-pager' });
				expect(Pagination.getInstance('findable-pager')).toBe(p);
			});

			it('falls back to "offset" and warns on an unknown mode', function() {
				var mark = TablaLog.getErrors().length;
				var p = make({ mode: 'bogus' });
				expect(warnedSince(mark)).toBe(true);
				expect(p.getState().mode).toBe('offset');
			});

			it('destroy() removes the instance from the registry', function() {
				var p = make({ id: 'to-destroy' });
				p.destroy();
				expect(Pagination.getInstance('to-destroy')).toBeNull();
			});

			it('destroying an instance leaves the registry to a later one given its id', function() {
				var older = make({ id: 'shared-id' });
				var newer = make({ id: 'shared-id' });
				older.destroy();
				expect(Pagination.getInstance('shared-id')).toBe(newer);
			});

			it('destroyAll() clears every instance', function() {
				make({ id: 'a1' });
				make({ id: 'a2' });
				Pagination.destroyAll();
				expect(Pagination.getInstance('a1')).toBeNull();
				expect(Pagination.getInstance('a2')).toBeNull();
			});
		});

		// =====================================================================
		// Offset maths
		// =====================================================================

		describe('offset maths', function() {
			it('starts on page 1 by default', function() {
				var p = make({ pageSize: 10 });
				var s = p.getState();
				expect(s.page).toBe(1);
				expect(s.offset).toBe(0);
			});

			it('computes totalPages, start and end from a known total', function() {
				var p = make({ pageSize: 10, total: 95 });
				var s = p.getState();
				expect(s.totalPages).toBe(10);
				expect(s.start).toBe(1);
				expect(s.end).toBe(10);
			});

			it('the last page only covers the remainder', function() {
				var p = make({ pageSize: 10, total: 95, page: 10 });
				var s = p.getState();
				expect(s.offset).toBe(90);
				expect(s.start).toBe(91);
				expect(s.end).toBe(95);
			});

			it('an exact multiple has no short last page', function() {
				var p = make({ pageSize: 10, total: 100 });
				expect(p.getState().totalPages).toBe(10);
			});

			it('zero items is one empty page, not zero pages', function() {
				var p = make({ pageSize: 10, total: 0 });
				var s = p.getState();
				expect(s.totalPages).toBe(1);
				expect(s.start).toBe(0);
				expect(s.end).toBe(0);
			});

			it('one item is one page', function() {
				var p = make({ pageSize: 10, total: 1 });
				var s = p.getState();
				expect(s.totalPages).toBe(1);
				expect(s.end).toBe(1);
			});

			it('an unknown total leaves totalPages null and hasNext optimistic', function() {
				var p = make({ pageSize: 10 });
				var s = p.getState();
				expect(s.totalPages).toBeNull();
				expect(s.hasNext).toBe(true);
			});

			it('hasPrev is false on page 1, true after moving on', function() {
				var p = make({ pageSize: 10, total: 50 });
				expect(p.getState().hasPrev).toBe(false);
				return p.next().then(function() {
					expect(p.getState().hasPrev).toBe(true);
				});
			});

			it('hasNext is false on the last known page', function() {
				var p = make({ pageSize: 10, total: 20, page: 2 });
				expect(p.getState().hasNext).toBe(false);
			});

			it('pageSize -1 ("all") is a single page holding everything', function() {
				var p = make({ pageSize: -1, total: 500 });
				var s = p.getState();
				expect(s.totalPages).toBe(1);
				expect(s.start).toBe(1);
				expect(s.end).toBe(500);
			});
		});

		// =====================================================================
		// Visible-button window (maxButtons bookkeeping lives in Phase 3's renderer;
		// here we only check the state a renderer would need is correct)
		// =====================================================================

		describe('slice() - client-side offset data', function() {
			var items;
			beforeEach(function() {
				items = [];
				for (var i = 1; i <= 25; i++) { items.push(i); }
			});

			it('returns the first page slice', function() {
				var p = make({ pageSize: 10 });
				expect(p.slice(items)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
			});

			it('returns the next page slice after next()', function() {
				var p = make({ pageSize: 10, total: 25 });
				return p.next().then(function() {
					expect(p.slice(items)).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
				});
			});

			it('returns the short last page', function() {
				var p = make({ pageSize: 10, total: 25, page: 3 });
				expect(p.slice(items)).toEqual([21, 22, 23, 24, 25]);
			});

			it('returns everything when pageSize is -1', function() {
				var p = make({ pageSize: -1 });
				expect(p.slice(items).length).toBe(25);
			});
		});

		// =====================================================================
		// Navigation (no loader configured - synchronous, optimistic moves)
		// =====================================================================

		describe('navigation without a loader', function() {
			it('next() advances the page and resolves with the new state', function() {
				var p = make({ pageSize: 10, total: 50 });
				return p.next().then(function(state) {
					expect(state.page).toBe(2);
					expect(p.getState().page).toBe(2);
				});
			});

			it('next() is a no-op past the last known page', function() {
				var p = make({ pageSize: 10, total: 10, page: 1 });
				return p.next().then(function(state) {
					expect(state.page).toBe(1);
				});
			});

			it('prev() is a no-op on page 1', function() {
				var p = make({ pageSize: 10, total: 50 });
				return p.prev().then(function(state) {
					expect(state.page).toBe(1);
				});
			});

			it('prev() steps back after next()', function() {
				var p = make({ pageSize: 10, total: 50 });
				return p.next().then(function() { return p.next(); }).then(function() {
					return p.prev();
				}).then(function(state) {
					expect(state.page).toBe(2);
				});
			});

			it('goTo() clamps to [1, totalPages]', function() {
				var p = make({ pageSize: 10, total: 50 });
				return p.goTo(999).then(function(state) {
					expect(state.page).toBe(5);
					return p.goTo(-3);
				}).then(function(state) {
					expect(state.page).toBe(1);
				});
			});

			it('goTo() warns and is refused in cursor mode', function() {
				var p = make({ mode: 'cursor' });
				var mark = TablaLog.getErrors().length;
				return p.goTo(3).then(function() {
					expect(warnedSince(mark)).toBe(true);
					expect(p.getState().page).toBe(1);
				});
			});

			it('first() and last() jump the extremes', function() {
				var p = make({ pageSize: 10, total: 50, page: 3 });
				return p.last().then(function(state) {
					expect(state.page).toBe(5);
					return p.first();
				}).then(function(state) {
					expect(state.page).toBe(1);
				});
			});

			it('last() warns when the total is unknown', function() {
				var p = make({ pageSize: 10 });
				var mark = TablaLog.getErrors().length;
				return p.last().then(function() {
					expect(warnedSince(mark)).toBe(true);
				});
			});

			it('fires onChange on every move', function() {
				var calls = [];
				var p = make({ pageSize: 10, total: 50, onChange: function(state) { calls.push(state.page); } });
				return p.next().then(function() { return p.next(); }).then(function() {
					expect(calls).toEqual([2, 3]);
				});
			});

			it('emits tabla:pagination:change on Tabla.on', function() {
				var seen = [];
				var handler = function(data) { seen.push(data); };
				Tabla.on('tabla:pagination:change', handler);
				var p = make({ id: 'pubsub-pager', pageSize: 10, total: 50 });
				return p.next().then(function() {
					Tabla.off('tabla:pagination:change', handler);
					expect(seen.length).toBeGreaterThan(0);
					expect(seen[seen.length - 1].id).toBe('pubsub-pager');
					expect(seen[seen.length - 1].state.page).toBe(2);
				});
			});
		});

		// =====================================================================
		// Cursor mode
		// =====================================================================

		describe('cursor mode', function() {
			it('starts with no cursor and no history', function() {
				var p = make({ mode: 'cursor' });
				var s = p.getState();
				expect(s.cursor).toBeNull();
				expect(s.hasPrev).toBe(false);
			});

			it('the first next() loads the first page; the cursor only advances afterward', function() {
				var p = make({ mode: 'cursor', load: function(req) {
					if (req.cursor == null) { return Promise.resolve({ items: [1, 2], nextCursor: 'c2' }); }
					return Promise.resolve({ items: [3, 4], nextCursor: 'c3' });
				} });
				return p.next().then(function(state) {
					// there is no page before the first one
					expect(state.cursor).toBeNull();
					expect(state.nextCursor).toBe('c2');
					expect(state.hasPrev).toBe(false);
					return p.next();
				}).then(function(state) {
					expect(state.cursor).toBe('c2');
					expect(state.hasPrev).toBe(true);
				});
			});

			it('prev() retraces the exact cursor history, page by page', function() {
				var calls = [];
				var p = make({ mode: 'cursor', load: function(req) {
					calls.push(req.cursor);
					if (req.cursor == null) { return Promise.resolve({ items: [1, 2], nextCursor: 'c2' }); }
					if (req.cursor === 'c2') { return Promise.resolve({ items: [3, 4], nextCursor: 'c3' }); }
					return Promise.resolve({ items: [5, 6], nextCursor: null });
				} });
				return p.next().then(function() { return p.next(); }).then(function() {
					expect(p.getState().cursor).toBe('c2');
					return p.prev();
				}).then(function() {
					expect(p.getState().cursor).toBeNull();
					expect(p.getState().hasPrev).toBe(false);
				});
			});

			it('hasNext is false once nextCursor comes back null', function() {
				var p = make({ mode: 'cursor', load: function() {
					return Promise.resolve({ items: [1], nextCursor: null });
				} });
				return p.next().then(function() {
					expect(p.getState().hasNext).toBe(false);
				});
			});

			it('reset() clears the cursor history', function() {
				var p = make({ mode: 'cursor', load: function() {
					return Promise.resolve({ items: [1], nextCursor: 'c2' });
				} });
				return p.next().then(function() { return p.reset(); }).then(function() {
					expect(p.getState().cursor).toBeNull();
					expect(p.getState().hasPrev).toBe(false);
				});
			});

			it('setPageSize() in cursor mode restarts from the first page', function() {
				var p = make({ mode: 'cursor', load: function() {
					return Promise.resolve({ items: [1], nextCursor: 'c2' });
				} });
				return p.next().then(function() { return p.setPageSize(50); }).then(function() {
					expect(p.getState().cursor).toBeNull();
					expect(p.getState().pageSize).toBe(50);
				});
			});
		});

		// =====================================================================
		// setPageSize() - offset mode
		// =====================================================================

		describe('setPageSize()', function() {
			it('keeps the first visible item in view by default', function() {
				var p = make({ pageSize: 10, total: 100, page: 3 }); // items 21-30
				return p.setPageSize(20).then(function(state) {
					// item 21 is now on page 2 of a 20-per-page listing
					expect(state.page).toBe(2);
					expect(state.pageSize).toBe(20);
				});
			});

			it('goes back to page 1 when pageSizeResets is "first"', function() {
				var p = make({ pageSize: 10, total: 100, page: 3, pageSizeResets: 'first' });
				return p.setPageSize(20).then(function(state) {
					expect(state.page).toBe(1);
				});
			});

			it('clamps to maxPageSize', function() {
				var p = make({ pageSize: 10, maxPageSize: 100 });
				return p.setPageSize(5000).then(function(state) {
					expect(state.pageSize).toBe(100);
				});
			});

			it('warns and keeps the old size on an invalid value', function() {
				var p = make({ pageSize: 10 });
				var mark = TablaLog.getErrors().length;
				return p.setPageSize(0).then(function(state) {
					expect(warnedSince(mark)).toBe(true);
					expect(state.pageSize).toBe(10);
				});
			});

			it('is refused while a page loads, keeping the size that load was asked with', function() {
				var d = deferred();
				var p = make({ pageSize: 10, total: 100, load: function() { return d.promise; } });
				var pending = p.next();
				return p.setPageSize(20).then(function(state) {
					expect(state.pageSize).toBe(10);
					d.resolve({ items: new Array(10) });
					return pending;
				}).then(function(state) {
					expect(state.pageSize).toBe(10);
					expect(state.page).toBe(2);
				});
			});

			it('-1 means "all"', function() {
				var p = make({ pageSize: 10, total: 40 });
				return p.setPageSize(-1).then(function(state) {
					expect(state.pageSize).toBe(-1);
					expect(state.totalPages).toBe(1);
				});
			});
		});

		// =====================================================================
		// Load-more accumulation
		// =====================================================================

		describe('loadMore()', function() {
			it('accumulates a running loaded count instead of replacing the page', function() {
				var page = 1;
				var p = make({ pageSize: 10, load: function(req) {
					page = req.page;
					return Promise.resolve({ items: new Array(10), hasMore: page < 3 });
				} });
				return p.loadMore().then(function() { return p.loadMore(); }).then(function(state) {
					expect(state.loaded).toBe(20);
					expect(state.page).toBe(2);
				});
			});

			it('stops when hasMore is false and fires onEnd', function() {
				var ended = false;
				var p = make({ pageSize: 10, onEnd: function() { ended = true; },
					load: function() { return Promise.resolve({ items: new Array(10), hasMore: false }); } });
				return p.loadMore().then(function(state) {
					expect(state.hasNext).toBe(false);
					expect(ended).toBe(true);
					return p.loadMore();
				}).then(function(state) {
					// a second call is a no-op: loaded does not double-count
					expect(state.loaded).toBe(10);
				});
			});

			it('infers hasMore from a short page when the server does not say', function() {
				var p = make({ pageSize: 10, load: function() {
					return Promise.resolve({ items: new Array(4) });
				} });
				return p.loadMore().then(function(state) {
					expect(state.hasNext).toBe(false);
				});
			});

			it('does not advance the loaded count when the load fails', function() {
				var p = make({ pageSize: 10, load: function() { return Promise.reject(new Error('boom')); } });
				return p.loadMore().then(function(state) {
					expect(state.loaded).toBe(0);
					expect(state.error).toBeTruthy();
				});
			});
		});

		// =====================================================================
		// reset() / reload()
		// =====================================================================

		describe('reset() and reload()', function() {
			it('reset() goes back to page 1, clears any error, and re-fetches a fresh loaded count', function() {
				var shouldFail = false;
				var p = make({ pageSize: 10, load: function() {
					if (shouldFail) { return Promise.reject(new Error('nope')); }
					return Promise.resolve({ items: new Array(10), hasMore: true });
				} });
				return p.loadMore().then(function() { return p.loadMore(); }).then(function() {
					shouldFail = true;
					return p.loadMore(); // leaves state.error set, loaded still 20
				}).then(function() {
					expect(p.getState().error).toBeTruthy();
					expect(p.getState().loaded).toBe(20);
					shouldFail = false; // reset() triggers a fresh fetch of its own; let it succeed
					return p.reset();
				}).then(function(state) {
					expect(state.page).toBe(1);
					expect(state.loaded).toBe(10); // reset()'s own fresh fetch of page 1, not the old total
					expect(state.error).toBeNull();
				});
			});

			it('reset({ load: false }) goes back to the start without a request', function() {
				var calls = 0;
				var p = make({ mode: 'cursor', load: function() { calls++; return Promise.resolve({ items: [1, 2], nextCursor: 'c' + calls }); } });
				return p.loadMore().then(function() { return p.loadMore(); }).then(function() {
					expect(calls).toBe(2);
					return p.reset({ load: false });
				}).then(function(state) {
					expect(calls).toBe(2);
					expect(state.loaded).toBe(0);
					expect(state.cursor).toBeNull();
					expect(state.nextCursor).toBeNull();
					expect(state.hasPrev).toBe(false);
					// and the next loadMore() is a first page again
					return p.loadMore();
				}).then(function() {
					expect(calls).toBe(3);
					expect(p.getState().loaded).toBe(2);
				});
			});

			it('retry() after a failed cursor next() tries that next() again, not the page shown', function() {
				var cursors = [];
				var fail = false;
				var p = make({ mode: 'cursor', pageSize: 2, load: function(req) {
					cursors.push(req.cursor);
					if (fail) { return Promise.reject(new Error('down')); }
					return Promise.resolve({ items: [1, 2], nextCursor: 'after-' + (req.cursor || 'start') });
				} });
				return p.next().then(function() {
					expect(p.getState().page).toBe(1);
					fail = true;
					return p.next();
				}).then(function(state) {
					expect(state.error).toBeTruthy();
					expect(state.page).toBe(1);
					fail = false;
					return p.retry();
				}).then(function(state) {
					// reload() would have asked for the first page again (cursor null) and stayed on page 1
					expect(cursors).toEqual([null, 'after-start', 'after-start']);
					expect(state.page).toBe(2);
					expect(state.cursor).toBe('after-start');
					expect(state.hasPrev).toBe(true);
				});
			});

			it('retry() in manual use hands the failed move back to the host (meta.req)', function() {
				var asked = [];
				var p = make({ mode: 'cursor', onChange: function(state, meta) {
					if (meta.navigate) { asked.push(meta.req.cursor); }
				} });
				p.setResult({ items: [1], nextCursor: 'c2' });
				p.next();
				p.setError(new Error('down'));
				p.retry();
				expect(asked).toEqual(['c2', 'c2']);
				p.setResult({ items: [2], nextCursor: null });
				expect(p.getState().page).toBe(2);
				// with nothing failed, retry() is reload()
				p.retry();
				expect(asked).toEqual(['c2', 'c2', 'c2']);
			});

			it('reload() re-requests the current page without moving', function() {
				var requestedPages = [];
				var p = make({ pageSize: 10, total: 50, load: function(req) {
					requestedPages.push(req.page);
					return Promise.resolve({ items: new Array(10) });
				} });
				return p.next().then(function() { return p.reload(); }).then(function(state) {
					expect(state.page).toBe(2);
					expect(requestedPages).toEqual([2, 2]);
				});
			});
		});

		// =====================================================================
		// The load(req) contract and the stale-response guard
		// =====================================================================

		describe('load(req) and staleness', function() {
			it('passes page, pageSize, offset, cursor, direction and append', function() {
				var seen = null;
				var p = make({ pageSize: 10, total: 50, load: function(req) { seen = req; return Promise.resolve([]); } });
				return p.next().then(function() {
					expect(seen.page).toBe(2);
					expect(seen.pageSize).toBe(10);
					expect(seen.offset).toBe(10);
					expect(seen.direction).toBe('next');
					expect(seen.append).toBe(false);
				});
			});

			it('accepts a bare array as the result', function() {
				var p = make({ pageSize: 10, load: function() { return Promise.resolve([1, 2, 3]); } });
				return p.next().then(function(state) {
					expect(state.loaded).toBe(3);
				});
			});

			it('never reads the page number from the response (bug B6: the server omits it)', function() {
				var requested = [];
				var p = make({ pageSize: 10, load: function(req) {
					requested.push(req.page);
					// the server never echoes a page number at all
					return Promise.resolve({ items: new Array(10), hasMore: true });
				} });
				return p.loadMore().then(function() { return p.loadMore(); }).then(function() {
					expect(requested).toEqual([1, 2]);
				});
			});

			it('a navigation already in flight blocks another one until it settles', function() {
				var first = deferred();
				var calls = 0;
				var p = make({ pageSize: 10, total: 50, load: function() {
					calls++;
					return first.promise;
				} });

				var p1 = p.next(); // page 2, in flight
				return Promise.resolve().then(function() {
					// a second call while the first is still loading is a no-op (a real UI
					// would have disabled the controls) rather than a second in-flight request
					return p.prev();
				}).then(function(state) {
					expect(calls).toBe(1);
					expect(state.page).toBe(2);
					first.resolve({ items: new Array(10) });
					return p1;
				}).then(function(state) {
					expect(state.loading).toBe(false);
					expect(state.page).toBe(2);
				});
			});

			it('reset() aborts whatever was in flight (bug B12: a late done() after reset)', function() {
				var first = deferred();
				var calls = 0;
				var p = make({ pageSize: 10, load: function() {
					calls++;
					if (calls === 1) { return first.promise; }
					return Promise.resolve({ items: new Array(10), hasMore: true });
				} });
				var pending = p.loadMore(); // call #1: held open
				return p.reset().then(function(state) {
					// reset()'s own fetch (call #2) already landed
					expect(state.page).toBe(1);
					expect(state.loaded).toBe(10);
					// the stale call #1 result arrives after the fact...
					first.resolve({ items: new Array(999), hasMore: true });
					return pending;
				}).then(function() {
					// ...and changed nothing: it was superseded before it ever resolved
					expect(p.getState().loaded).toBe(10);
					expect(p.getState().page).toBe(1);
				});
			});

			it('guard() invalidates the previous token and aborts its signal', function() {
				var p = make({});
				var first = p.guard();
				var second = p.guard();
				expect(first.isCurrent()).toBe(false);
				expect(second.isCurrent()).toBe(true);
				if (first.signal) { expect(first.signal.aborted).toBe(true); }
			});

			it('guard() tokens are invalidated by destroy()', function() {
				var p = make({});
				var token = p.guard();
				p.destroy();
				expect(token.isCurrent()).toBe(false);
			});
		});

		// =====================================================================
		// Manual integration: the host runs its own fetch and reports back
		// =====================================================================

		describe('manual integration (setResult/setLoading/setError/setTotal/setCursors)', function() {
			it('setLoading(true) is reflected in getState and onChange, without a load configured', function() {
				var p = make({ pageSize: 10 });
				p.setLoading(true);
				expect(p.getState().loading).toBe(true);
				p.setLoading(false);
				expect(p.getState().loading).toBe(false);
			});

			it('next() without a loader moves synchronously so the host can read the new state', function() {
				var p = make({ pageSize: 10, total: 50 });
				var state = null;
				p.next().then(function(s) { state = s; });
				// no loader: the move and the promise resolution are both synchronous/microtask-free here
				expect(p.getState().page).toBe(2);
			});

			it('setResult() applies total/hasMore/loaded after a host-run fetch', function() {
				var p = make({ pageSize: 10, total: 50 });
				return p.next().then(function() {
					p.setResult({ items: new Array(10), total: 47 });
					var s = p.getState();
					expect(s.total).toBe(47);
					expect(s.loading).toBe(false);
				});
			});

			it('setResult() with a total recomputes totalPages and end from that same total', function() {
				var p = make({ pageSize: 10 });
				var s = p.setResult({ items: new Array(10), total: 42 });
				expect(s.total).toBe(42);
				expect(s.totalPages).toBe(5);
				expect(s.end).toBe(10);
				expect(s.hasNext).toBe(true);
			});

			it('setHasMore() reports the end (or not) without a total or a cursor', function() {
				var p = make({ pageSize: 10 });
				expect(p.getState().hasNext).toBe(true);
				p.setHasMore(false);
				expect(p.getState().hasNext).toBe(false);
				p.setHasMore(true);
				expect(p.getState().hasNext).toBe(true);
				var c = make({ mode: 'cursor' });
				c.setHasMore(false);
				expect(c.getState().hasNext).toBe(false);
			});

			it('reset({ load: false }) makes every earlier guard() token stale (a late result never lands)', function() {
				var p = make({ pageSize: 10 });
				var token = p.guard();
				p.reset({ load: false });
				expect(token.isCurrent()).toBe(false);
			});

			it('setTotal() updates totals without moving the page', function() {
				var p = make({ pageSize: 10 });
				p.setTotal(33);
				var s = p.getState();
				expect(s.total).toBe(33);
				expect(s.totalPages).toBe(4);
				expect(s.page).toBe(1);
			});

			it('setTotal() warns and does nothing in cursor mode', function() {
				var p = make({ mode: 'cursor' });
				var mark = TablaLog.getErrors().length;
				p.setTotal(10);
				expect(warnedSince(mark)).toBe(true);
			});

			it('setCursors() updates hasNext/hasPrev without a load', function() {
				var p = make({ mode: 'cursor' });
				p.setCursors({ next: 'abc' });
				expect(p.getState().hasNext).toBe(true);
				expect(p.getState().nextCursor).toBe('abc');
			});

			it('the documented host pattern: one fetch per navigation, never a loop (meta.navigate)', function() {
				var fetches = [];
				var pager;
				var settled = [];
				// md/js/core/pagination.md, "A host that loads its own data"
				var myFetch = function(page, size, signal) {
					fetches.push({ page: page, size: size, hasSignal: !!signal });
					if (fetches.length > 20) { throw new Error('fetching in a loop'); }
					return Promise.resolve({ rows: new Array(size), count: 95 });
				};
				pager = make({ pageSize: 25, onChange: function(state, meta) {
					if (!meta.navigate) { return; }
					var token = pager.guard();
					pager.setLoading(true);
					settled.push(myFetch(meta.req.page, meta.req.pageSize, token.signal).then(function(data) {
						if (token.isCurrent()) { pager.setResult({ items: data.rows, total: data.count }); }
					}));
				} });
				return pager.next().then(function() {
					return Promise.all(settled);
				}).then(function() {
					return pager.goTo(4);
				}).then(function() {
					return Promise.all(settled);
				}).then(function() {
					expect(fetches.map(function(f) { return f.page; })).toEqual([2, 4]);
					expect(fetches[0].hasSignal).toBe(true);
					var s = pager.getState();
					expect(s.page).toBe(4);
					expect(s.total).toBe(95);
					expect(s.loading).toBe(false);
				});
			});

			it('setError() records the error and fires onError', function() {
				var seen = null;
				var p = make({ pageSize: 10, onError: function(err) { seen = err; } });
				var e = new Error('manual failure');
				p.setError(e);
				expect(p.getState().error).toBe(e);
				expect(seen).toBe(e);
			});
		});

		// =====================================================================
		// disable/enable, refresh, destroy
		// =====================================================================

		describe('a host callback that throws', function() {
			it('onChange throwing on a move still loads, and leaves the instance usable', function() {
				var calls = 0;
				var p = make({ pageSize: 10, total: 50,
					load: function() { calls++; return Promise.resolve({ items: new Array(10) }); },
					onChange: function(state, meta) { if (meta.navigate) { throw new Error('host bug'); } }
				});
				return p.next().then(function(state) {
					expect(calls).toBe(1);
					expect(state.loading).toBe(false);
					return p.next();
				}).then(function(state) {
					expect(calls).toBe(2);
					expect(state.page).toBe(3);
				});
			});
		});

		describe('disable/enable', function() {
			it('disable() blocks navigation; enable() restores it', function() {
				var p = make({ pageSize: 10, total: 50 });
				p.disable();
				return p.next().then(function(state) {
					expect(state.page).toBe(1);
					p.enable();
					return p.next();
				}).then(function(state) {
					expect(state.page).toBe(2);
				});
			});
		});

		describe('setState()/getState() round-trip', function() {
			it('restores a captured state without loading', function() {
				var a = make({ pageSize: 10, total: 50 });
				return a.next().then(function() {
					var captured = a.getState();
					var b = make({ pageSize: 5 });
					return b.setState(captured).then(function() {
						var s = b.getState();
						expect(s.page).toBe(2);
						expect(s.pageSize).toBe(10);
						expect(s.total).toBe(50);
					});
				});
			});

			it('a restored cursor-mode state goes on from its next cursor', function() {
				var sent = [];
				var p = make({ mode: 'cursor', load: function(req) {
					sent.push(req.cursor);
					return Promise.resolve({ items: [1], nextCursor: 'after-' + req.cursor });
				} });
				return p.setState({ cursor: 'c2', nextCursor: 'c3', cursorStack: [null, 'c1'] }).then(function() {
					return p.next();
				}).then(function(state) {
					expect(sent).toEqual(['c3']);
					expect(state.cursor).toBe('c3');
					expect(state.hasPrev).toBe(true);
				});
			});
		});
	});
})();
