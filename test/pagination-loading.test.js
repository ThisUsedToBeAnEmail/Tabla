/**
 * Tabla.Pagination Tests: the `url` adapter and infinite scroll
 *
 * The `url` adapter runs against a stubbed window.fetch (and through a stub api adapter
 * where a test hands one over), so the exact request and response are in the test's
 * hands. Infinite scroll runs against the browser's real IntersectionObserver, inside a
 * fixed-height scroll box, so the sentinel is observed exactly as it would be on a page.
 */
(function() {
	'use strict';

	var expect = TablaTest.expect;
	var Pagination = Tabla.Pagination;

	function wait(ms) {
		return new Promise(function(resolve) { setTimeout(resolve, ms); });
	}

	// Polls until cond() is true, or gives up after `ms` (the assertions that follow then fail
	// with a useful message instead of a test timeout).
	function waitFor(cond, ms) {
		var until = Date.now() + (ms || 2000);
		return new Promise(function(resolve) {
			(function poll() {
				if (cond() || Date.now() > until) { resolve(); return; }
				setTimeout(poll, 15);
			})();
		});
	}

	function recordsSince(mark, source) {
		return TablaLog.getErrors().slice(mark).filter(function(e) {
			return !source || e.source === source;
		});
	}

	describe('Tabla.Pagination - url adapter', function() {
		// what is recorded is counted: the log starts empty, so nothing another suite
		// recorded counts here
		beforeEach(function() {
			TablaLog.reset();
		});

		afterEach(function() {
			TablaLog.reset();
		});

		var instances;
		var originalFetch;
		var requests;
		var respond;   // function(url, options) -> { status, body } | Promise that never settles

		function jsonResponse(body, status) {
			return new Response(JSON.stringify(body), {
				status: status || 200,
				headers: { 'Content-Type': 'application/json' }
			});
		}

		beforeEach(function() {
			instances = [];
			requests = [];
			respond = function() { return { body: { data: [] } }; };
			originalFetch = window.fetch;
			window.fetch = function(url, options) {
				var entry = { url: String(url), options: options || {}, aborted: false };
				requests.push(entry);
				return new Promise(function(resolve, reject) {
					var signal = options && options.signal;
					if (signal) {
						signal.addEventListener('abort', function() {
							entry.aborted = true;
							reject(new DOMException('The operation was aborted', 'AbortError'));
						});
					}
					var r = respond(entry.url, options);
					if (r && typeof r.then === 'function') { return; }   // left hanging on purpose
					resolve(jsonResponse(r.body, r.status));
				});
			};
		});

		afterEach(function() {
			window.fetch = originalFetch;
			Tabla.use('api', null);
			instances.forEach(function(p) { p.destroy(); });
		});

		function make(options) {
			var p = Pagination.init(null, options);
			instances.push(p);
			return p;
		}

		function query(url) {
			var q = {};
			new URLSearchParams(url.split('?')[1] || '').forEach(function(v, k) { q[k] = v; });
			return q;
		}

		describe('requests', function() {
			it('offset mode sends page and limit', function() {
				var p = make({ url: '/api/pg/items', pageSize: 10, total: 50 });
				return p.reload().then(function() { return p.next(); }).then(function() {
					expect(requests.length).toBe(2);
					expect(query(requests[0].url)).toEqual({ page: '1', limit: '10' });
					expect(query(requests[1].url)).toEqual({ page: '2', limit: '10' });
				});
			});

			it('uses the param names given, and sends offset when it is named', function() {
				var p = make({ url: '/api/pg/items', pageSize: 10, total: 50,
					params: { page: null, pageSize: 'per_page', offset: 'offset' } });
				return p.goTo(3).then(function() {
					expect(query(requests[0].url)).toEqual({ offset: '20', per_page: '10' });
				});
			});

			it('merges extraParams (object or function), dropping null/undefined, under the pagination params', function() {
				var p = make({ url: '/api/pg/items', pageSize: 10, total: 50,
					extraParams: function(req) { return { q: 'red', sort: null, page: 99, dir: req.direction }; } });
				return p.next().then(function() {
					expect(query(requests[0].url)).toEqual({ q: 'red', page: '2', dir: 'next', limit: '10' });
				});
			});

			it('keeps any query already on the url', function() {
				var p = make({ url: '/api/pg/items?owner=me', pageSize: 5 });
				return p.reload().then(function() {
					expect(requests[0].url.indexOf('/api/pg/items?owner=me&')).toBe(0);
					expect(query(requests[0].url).page).toBe('1');
				});
			});

			it('url can be a function of the request', function() {
				var p = make({ url: function(req) { return '/api/pg/p' + req.page; }, pageSize: 5, total: 20 });
				return p.next().then(function() {
					expect(requests[0].url.indexOf('/api/pg/p2?')).toBe(0);
				});
			});

			it('cursor mode: no cursor on the first page, then the one the response gave', function() {
				respond = function(url) {
					return query(url).cursor ? { body: { data: [3, 4], next_cursor: null } } : { body: { data: [1, 2], next_cursor: 'abc' } };
				};
				var p = make({ mode: 'cursor', url: '/api/pg/feed', pageSize: 2 });
				return p.loadMore().then(function() { return p.loadMore(); }).then(function(state) {
					expect(query(requests[0].url)).toEqual({ limit: '2' });
					expect(query(requests[1].url)).toEqual({ cursor: 'abc', limit: '2' });
					expect(state.loaded).toBe(4);
					expect(state.hasNext).toBe(false);
				});
			});

			it('pageSize -1 ("all") sends no limit', function() {
				var p = make({ url: '/api/pg/items', pageSize: -1 });
				return p.reload().then(function() {
					expect(query(requests[0].url)).toEqual({ page: '1' });
				});
			});

			// a stand-in for a page's own request layer: Tabla.use('api', { get: ... })
			function useApi(seen) {
				Tabla.use('api', {
					get: function(url, query, options) {
						seen.push({ url: url, query: query, options: options });
						return Promise.resolve({ data: [1, 2], total: 2 });
					}
				});
			}

			it('goes through the api adapter when one is set, with the query and a signal', function() {
				var seen = [];
				useApi(seen);
				var p = make({ url: '/api/pg/via-api', pageSize: 5 });
				return p.reload().then(function(state) {
					Tabla.use('api', null);
					expect(seen.length).toBe(1);
					expect(seen[0].url).toBe('/api/pg/via-api');
					expect(seen[0].query).toEqual({ page: 1, limit: 5 });
					expect(seen[0].options.signal).toBeTruthy();
					expect(requests.length).toBe(0);
					expect(state.loaded).toBe(2);
				}, function(err) {
					Tabla.use('api', null);
					throw err;
				});
			});

			it('api: false uses fetch directly, with the requestOptions headers', function() {
				var seen = [];
				useApi(seen);
				var p = make({ url: '/api/pg/direct', pageSize: 5, api: false, requestOptions: { headers: { 'X-Test': '1' } } });
				return p.reload().then(function(state) {
					Tabla.use('api', null);
					expect(seen.length).toBe(0);
					expect(requests[0].options.headers['X-Test']).toBe('1');
					expect(requests[0].options.headers.Accept).toBe('application/json');
					expect(state.error).toBeNull();
				}, function(err) {
					Tabla.use('api', null);
					throw err;
				});
			});

			it('passes requestOptions headers to the api adapter too', function() {
				var seen = [];
				useApi(seen);
				var p = make({ url: '/api/pg/headers', pageSize: 5, requestOptions: { headers: { 'X-Test': '2' } } });
				return p.reload().then(function() {
					Tabla.use('api', null);
					expect(seen[0].options.headers['X-Test']).toBe('2');
				}, function(err) {
					Tabla.use('api', null);
					throw err;
				});
			});

			it('with no adapter, fetch is asked for JSON with the requestOptions headers', function() {
				var p = make({ url: '/api/pg/plain', pageSize: 5, requestOptions: { headers: { 'X-Test': '3' } } });
				return p.reload().then(function() {
					expect(requests[0].options.headers['X-Test']).toBe('3');
					expect(requests[0].options.headers.Accept).toBe('application/json');
					expect(requests[0].options.signal).toBeTruthy();
				});
			});
		});

		describe('responses', function() {
			function loadWith(body, options) {
				respond = function() { return { body: body }; };
				var p = make(Object.assign({ url: '/api/pg/r', pageSize: 10 }, options || {}));
				return p.reload();
			}

			it('reads data and total by default', function() {
				return loadWith({ data: [1, 2, 3], total: 42 }).then(function(state) {
					expect(state.loaded).toBe(3);
					expect(state.total).toBe(42);
					expect(state.totalPages).toBe(5);
				});
			});

			it('falls back to results / has_more', function() {
				return loadWith({ results: [1, 2], has_more: false }).then(function(state) {
					expect(state.loaded).toBe(2);
					expect(state.hasNext).toBe(false);
				});
			});

			it('falls back to items / totalCount, numeric strings included', function() {
				return loadWith({ items: [1], totalCount: '7' }).then(function(state) {
					expect(state.loaded).toBe(1);
					expect(state.total).toBe(7);
				});
			});

			it('reads recordsFiltered as the total', function() {
				return loadWith({ data: [1], recordsTotal: 100, recordsFiltered: 30 }).then(function(state) {
					expect(state.total).toBe(30);
				});
			});

			it('does not take `count` for the total (often the size of this page)', function() {
				return loadWith({ data: [1, 2], count: 2 }).then(function(state) {
					expect(state.total).toBeNull();
				});
			});

			it('accepts a bare array', function() {
				return loadWith([1, 2, 3, 4]).then(function(state) {
					expect(state.loaded).toBe(4);
				});
			});

			it('follows dotted responseMap paths', function() {
				return loadWith({ payload: { rows: [1, 2], meta: { total: 5 } } },
					{ responseMap: { items: 'payload.rows', total: 'payload.meta.total' } }).then(function(state) {
					expect(state.loaded).toBe(2);
					expect(state.total).toBe(5);
				});
			});

			it('parseResponse replaces the mapping entirely', function() {
				return loadWith({ weird: 'shape' }, { parseResponse: function(data, req) {
					return { items: [req.page, data.weird], total: 2 };
				} }).then(function(state) {
					expect(state.loaded).toBe(2);
					expect(state.total).toBe(2);
				});
			});

			it('never reads a page number from the response (bug B6)', function() {
				respond = function() { return { body: { data: new Array(10), page: 1, hasMore: true } }; };
				var p = make({ url: '/api/pg/b6', pageSize: 10 });
				return p.loadMore().then(function() { return p.loadMore(); }).then(function() { return p.loadMore(); }).then(function(state) {
					expect(requests.map(function(r) { return query(r.url).page; })).toEqual(['1', '2', '3']);
					expect(state.page).toBe(3);
				});
			});

			it('a cursor response with no next cursor field falls back to hasMore', function() {
				return loadWith({ data: [1], hasMore: false }, { mode: 'cursor' }).then(function(state) {
					expect(state.hasNext).toBe(false);
				});
			});

			it('warns once when a response has no items array', function() {
				respond = function() { return { body: { nothing: 'here' } }; };
				var p = make({ url: '/api/pg/no-items', pageSize: 10, total: 30 });
				var mark = TablaLog.getErrors().length;
				return p.reload().then(function() { return p.next(); }).then(function(state) {
					var warnings = recordsSince(mark, 'tabla:pagination').filter(function(e) { return e.level === 'warning'; });
					expect(warnings.length).toBe(1);
					expect(state.loaded).toBe(0);
				});
			});
		});

		describe('failures and cancellations', function() {
			it('an HTTP error sets state.error, calls onError, and is recorded once', function() {
				respond = function() { return { status: 500, body: { error: 'boom' } }; };
				var seen = null;
				var p = make({ url: '/api/pg/fail', pageSize: 10, onError: function(err) { seen = err; } });
				var mark = TablaLog.getErrors().length;
				return p.reload().then(function(state) {
					expect(state.error).toBeTruthy();
					expect(state.loading).toBe(false);
					expect(seen).toBe(state.error);
					// one failure, one record
					expect(recordsSince(mark).length).toBe(1);
				});
			});

			it('an HTTP error through plain fetch is recorded by Pagination', function() {
				respond = function() { return { status: 503, body: {} }; };
				var p = make({ url: '/api/pg/fail-direct', pageSize: 10, api: false });
				var mark = TablaLog.getErrors().length;
				return p.reload().then(function(state) {
					expect(state.error.status).toBe(503);
					expect(recordsSince(mark, 'tabla:pagination').length).toBe(1);
				});
			});

			it('reset() during a load cancels the request: no error, nothing recorded', function() {
				var first = true;
				respond = function() {
					if (first) { first = false; return new Promise(function() {}); }
					return { body: { data: [1, 2] } };
				};
				var p = make({ url: '/api/pg/reset', pageSize: 10 });
				var mark = TablaLog.getErrors().length;
				var pending = p.loadMore();
				return p.reset().then(function(state) {
					expect(requests[0].aborted).toBe(true);
					expect(state.error).toBeNull();
					expect(state.loaded).toBe(2);
					return pending;
				}).then(function() {
					expect(recordsSince(mark).length).toBe(0);
				});
			});

			it('destroy() during a load cancels the request', function() {
				respond = function() { return new Promise(function() {}); };
				var p = make({ url: '/api/pg/destroy', pageSize: 10 });
				p.reload();
				p.destroy();
				expect(requests[0].aborted).toBe(true);
			});

			it('a cancellation from outside (the page moved on) ends the busy state without an error', function() {
				var hang = true;
				var cancel = null;
				// a request layer that can drop what is in flight, as a router does on a page change
				Tabla.use('api', {
					get: function(url, query, options) {
						if (!hang) {
							return Promise.resolve({ data: [1] });
						}
						return new Promise(function(resolve, reject) {
							cancel = function() { reject(new DOMException('The operation was aborted', 'AbortError')); };
						});
					}
				});
				var p = make({ url: '/api/pg/spa', pageSize: 10, total: 50 });
				var mark = TablaLog.getErrors().length;
				var pending = p.next();
				expect(p.getState().loading).toBe(true);
				cancel();
				return pending.then(function(state) {
					expect(state.loading).toBe(false);
					expect(state.error).toBeNull();
					expect(recordsSince(mark).length).toBe(0);
					// and the instance isn't stuck: the next navigation goes ahead
					hang = false;
					return p.next();
				}).then(function(state) {
					Tabla.use('api', null);
					expect(state.page).toBe(3);
					expect(requests.length).toBe(0);
				});
			});

			it('a timeout is a failure, not a cancellation', function() {
				respond = function() { return new Promise(function() {}); };
				var p = make({ url: '/api/pg/slow', pageSize: 10, requestOptions: { timeout: 30 } });
				return p.reload().then(function(state) {
					expect(state.error).toBeTruthy();
					expect(state.error.timedOut).toBe(true);
				});
			});
		});

		describe('callbacks and events', function() {
			it('a throwing onLoad callback is reported and does not stop the load from landing', function() {
				respond = function() { return { body: { data: [1, 2, 3] } }; };
				var changes = 0;
				var p = make({ url: '/api/pg/cb', pageSize: 10,
					onLoad: function() { throw new Error('host bug'); },
					onChange: function() { changes++; } });
				var mark = TablaLog.getErrors().length;
				return p.reload().then(function(state) {
					expect(state.loaded).toBe(3);
					expect(state.loading).toBe(false);
					expect(changes).toBeGreaterThan(1);
					expect(recordsSince(mark, 'tabla:pagination').length).toBe(1);
				});
			});

			it('onLoad says what was loaded: meta.req tells an append from a replace', function() {
				respond = function() { return { body: { data: [1, 2] } }; };
				var seen = [];
				var p = make({ url: '/api/pg/meta', pageSize: 2, onLoad: function(result, state, meta) {
					seen.push({ items: result.items.length, append: meta.req.append, page: meta.req.page });
				} });
				return p.reload().then(function() { return p.loadMore(); }).then(function() {
					expect(seen).toEqual([{ items: 2, append: false, page: 1 }, { items: 2, append: true, page: 2 }]);
				});
			});

			it('onEnd and tabla:pagination:end fire when a load-more reaches the end, on any page', function() {
				var n = 0;
				respond = function() { n++; return { body: { data: new Array(10), hasMore: n < 3 } }; };
				var ended = 0;
				var events = [];
				var handler = function(data) { events.push(data.id); };
				Tabla.on('tabla:pagination:end', handler);
				var p = make({ id: 'end-pager', url: '/api/pg/end', pageSize: 10, onEnd: function() { ended++; } });
				return p.loadMore().then(function() { return p.loadMore(); }).then(function() { return p.loadMore(); }).then(function(state) {
					Tabla.off('tabla:pagination:end', handler);
					expect(state.page).toBe(3);
					expect(state.hasPrev).toBe(true);
					expect(ended).toBe(1);
					expect(events).toEqual(['end-pager']);
				});
			});
		});
	});

	describe('Tabla.Pagination - infinite scroll', function() {
		// what is recorded is counted: the log starts empty, so nothing another suite
		// recorded counts here
		beforeEach(function() {
			TablaLog.reset();
		});

		afterEach(function() {
			TablaLog.reset();
		});

		var ROW = 50;
		var scroller;
		var list;
		var pagerEl;
		var instances;

		beforeEach(function() {
			instances = [];
			scroller = document.createElement('div');
			scroller.style.height = '200px';
			scroller.style.overflowY = 'auto';
			scroller.style.position = 'relative';
			list = document.createElement('div');
			pagerEl = document.createElement('div');
			scroller.appendChild(list);
			scroller.appendChild(pagerEl);
			document.body.appendChild(scroller);
		});

		afterEach(function() {
			instances.forEach(function(p) { p.destroy(); });
			if (scroller.parentNode) { scroller.parentNode.removeChild(scroller); }
		});

		function addRows(n) {
			for (var i = 0; i < n; i++) {
				var row = document.createElement('div');
				row.style.height = ROW + 'px';
				row.className = 'pg-test-row';
				list.appendChild(row);
			}
		}

		// A loader that returns `rowsPerPage` rows for each of `pages` pages and draws them
		// into the list (the host's job), counting calls.
		function feed(rowsPerPage, pages, extra) {
			var calls = { n: 0 };
			var options = Object.assign({
				pageSize: rowsPerPage,
				infinite: { root: scroller, rootMargin: '0px' },
				load: function(req) {
					calls.n++;
					return Promise.resolve({ items: new Array(rowsPerPage), hasMore: req.page < pages });
				},
				onLoad: function(result) { addRows(result.items.length); }
			}, extra || {});
			if (extra && extra.infinite) { options.infinite = Object.assign({ root: scroller, rootMargin: '0px' }, extra.infinite); }
			var p = Pagination.init(pagerEl, options);
			instances.push(p);
			return { p: p, calls: calls };
		}

		it('appends a sentinel to the container', function() {
			var f = feed(10, 5);
			var s = pagerEl.querySelector('.tabla-pagination__sentinel');
			expect(s).toBeTruthy();
			expect(s.getAttribute('aria-hidden')).toBe('true');
			expect(f.p.getState().infinite).toEqual({ paused: false, reason: null, autoLoads: 0 });
		});

		it('loads the first page when the sentinel starts in view, then waits for a scroll', function() {
			var f = feed(10, 5);   // 10 rows of 50px fill the 200px box
			return waitFor(function() { return f.calls.n >= 1; }).then(function() {
				return wait(150);
			}).then(function() {
				expect(f.calls.n).toBe(1);
				expect(list.children.length).toBe(10);
				scroller.scrollTop = scroller.scrollHeight;
				return waitFor(function() { return f.calls.n >= 2; });
			}).then(function() {
				expect(f.calls.n).toBe(2);
				expect(f.p.getState().page).toBe(2);
				expect(f.p.getState().infinite.autoLoads).toBe(2);
			});
		});

		it('keeps loading short pages until the box is full (the post-load re-check)', function() {
			var f = feed(1, 50);   // one 50px row a page: the 200px box needs several
			var sentinel = pagerEl.querySelector('.tabla-pagination__sentinel');
			var out = function() { return sentinel.getBoundingClientRect().top > scroller.getBoundingClientRect().bottom; };
			return waitFor(out).then(function() {
				return wait(150);
			}).then(function() {
				// without the re-check the observer never fires again after the first page
				expect(f.calls.n).toBeGreaterThan(2);
				// it kept going exactly until the sentinel left the box, then stopped
				expect(out()).toBe(true);
				var calls = f.calls.n;
				return wait(150).then(function() { expect(f.calls.n).toBe(calls); });
			});
		});

		it('stops at the end even with the sentinel in view', function() {
			var f = feed(1, 2);
			return waitFor(function() { return f.calls.n >= 2; }).then(function() {
				return wait(150);
			}).then(function() {
				expect(f.calls.n).toBe(2);
				expect(f.p.getState().hasNext).toBe(false);
			});
		});

		it('pauses after maxAutoLoads; a manual loadMore() resumes it', function() {
			// a box that five 50px rows can't fill, so only the limit can stop the loading
			scroller.style.height = '1000px';
			var f = feed(1, 50, { infinite: { maxAutoLoads: 2 } });
			return waitFor(function() { return f.p.getState().infinite.paused; }).then(function() {
				return wait(100);
			}).then(function() {
				var s = f.p.getState();
				expect(f.calls.n).toBe(2);
				expect(s.infinite.reason).toBe('max');
				return f.p.loadMore();
			}).then(function() {
				return waitFor(function() { return f.calls.n >= 5; });
			}).then(function() {
				return wait(100);
			}).then(function() {
				// the manual load, then two more automatic ones, then paused again
				expect(f.calls.n).toBe(5);
				expect(f.p.getState().infinite.paused).toBe(true);
			});
		});

		it('pauses after a failed load instead of retrying in a loop', function() {
			var fail = true;
			var calls = 0;
			var p = Pagination.init(pagerEl, {
				pageSize: 1,
				infinite: { root: scroller, rootMargin: '0px' },
				load: function() {
					calls++;
					return fail ? Promise.reject(new Error('offline')) : Promise.resolve({ items: [1], hasMore: true });
				},
				onLoad: function(r) { addRows(r.items.length); }
			});
			instances.push(p);
			return waitFor(function() { return calls >= 1; }).then(function() {
				return wait(200);
			}).then(function() {
				expect(calls).toBe(1);
				expect(p.getState().infinite).toEqual({ paused: true, reason: 'error', autoLoads: 1 });
				fail = false;
				return p.loadMore();   // "Try again"
			}).then(function() {
				return waitFor(function() { return calls > 3; });
			}).then(function() {
				expect(p.getState().error).toBeNull();
				expect(p.getState().infinite.paused).toBe(false);
			});
		});

		it('a loadMore() while a load is in flight changes nothing, auto-load count included', function() {
			var held = null;
			var p = Pagination.init(pagerEl, {
				pageSize: 1,
				infinite: { root: scroller, rootMargin: '0px', maxAutoLoads: 5 },
				load: function() { return new Promise(function(resolve) { held = resolve; }); }
			});
			instances.push(p);
			return waitFor(function() { return p.getState().loading; }).then(function() {
				expect(p.getState().infinite.autoLoads).toBe(1);
				p.loadMore();
				expect(p.getState().infinite.autoLoads).toBe(1);
				held({ items: [1], hasMore: false });
			});
		});

		it('ignores the sentinel while disabled; enable() picks up from where it is', function() {
			var f = feed(10, 5, { disabled: true });
			return wait(200).then(function() {
				expect(f.calls.n).toBe(0);
				f.p.enable();
				return waitFor(function() { return f.calls.n >= 1; });
			}).then(function() {
				expect(f.calls.n).toBe(1);
			});
		});

		it('reset() starts over and auto-loads again', function() {
			var f = feed(10, 5);
			return waitFor(function() { return f.calls.n >= 1; }).then(function() {
				list.innerHTML = '';          // the host clears its items on reset
				return f.p.reset();
			}).then(function(state) {
				expect(state.page).toBe(1);
				expect(state.infinite.autoLoads).toBe(0);
			});
		});

		it('watches a host-provided sentinel, and leaves it in place on destroy', function() {
			var own = document.createElement('div');
			list.parentNode.insertBefore(own, pagerEl);
			var calls = 0;
			var p = Pagination.init(null, {
				pageSize: 10,
				infinite: { sentinel: own, root: scroller, rootMargin: '0px' },
				load: function() { calls++; return Promise.resolve({ items: new Array(10), hasMore: true }); },
				onLoad: function(r) { addRows(r.items.length); }
			});
			return waitFor(function() { return calls >= 1; }).then(function() {
				expect(calls).toBe(1);
				p.destroy();
				expect(own.parentNode).toBe(scroller);
			});
		});

		it('destroy() removes its own sentinel and stops watching', function() {
			var f = feed(10, 5);
			return waitFor(function() { return f.calls.n >= 1; }).then(function() {
				f.p.destroy();
				expect(pagerEl.querySelector('.tabla-pagination__sentinel')).toBeNull();
				scroller.scrollTop = scroller.scrollHeight;
				return wait(200);
			}).then(function() {
				expect(f.calls.n).toBe(1);
			});
		});

		it('without IntersectionObserver, auto-loading is paused as unsupported', function() {
			var saved = window.IntersectionObserver;
			delete window.IntersectionObserver;
			var p;
			try {
				p = Pagination.init(pagerEl, { infinite: true, load: function() { return Promise.resolve([]); } });
				instances.push(p);
			} finally {
				window.IntersectionObserver = saved;
			}
			expect(p.getState().infinite).toEqual({ paused: true, reason: 'unsupported', autoLoads: 0 });
		});

		it('headless, with no sentinel given, warns and reports no-sentinel', function() {
			var mark = TablaLog.getErrors().length;
			var p = Pagination.init(null, { infinite: true });
			instances.push(p);
			expect(recordsSince(mark, 'tabla:pagination').length).toBe(1);
			expect(p.getState().infinite.reason).toBe('no-sentinel');
			// a manual loadMore() can't resume something that can never work
			p.loadMore();
			expect(p.getState().infinite.paused).toBe(true);
		});

		it('is null in the state when infinite is off', function() {
			var p = Pagination.init(pagerEl, {});
			instances.push(p);
			expect(p.getState().infinite).toBeNull();
			expect(pagerEl.querySelector('.tabla-pagination__sentinel')).toBeNull();
		});
	});
})();
