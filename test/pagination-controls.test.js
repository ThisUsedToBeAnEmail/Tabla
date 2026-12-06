/**
 * Tabla.Pagination Tests: the drawn controls
 *
 * 'pages', 'simple' and 'loadmore' controls, the page-number window, focus staying put, the
 * info line and page-size picker, the Load more / Try again button, the error line, labels,
 * French, and what is announced to screen readers.
 */
(function() {
	'use strict';

	var expect = TablaTest.expect;
	var Pagination = Tabla.Pagination;

	function deferred() {
		var d = {};
		d.promise = new Promise(function(resolve, reject) { d.resolve = resolve; d.reject = reject; });
		return d;
	}

	function warnedSince(mark) {
		return TablaLog.getErrors().slice(mark).some(function(e) { return e.level === 'warning'; });
	}

	describe('Tabla.Pagination - controls', function() {
		// what is recorded is counted: the log starts empty, so nothing another suite
		// recorded counts here
		beforeEach(function() {
			TablaLog.reset();
		});

		afterEach(function() {
			TablaLog.reset();
		});

		var box;
		var instances;

		beforeEach(function() {
			instances = [];
			box = document.createElement('div');
			// roomy and fixed, so which page numbers are drawn doesn't depend on the viewport
			// (the 'fitting the container' tests set their own widths)
			box.style.width = '1000px';
			document.body.appendChild(box);
		});

		afterEach(function() {
			instances.forEach(function(p) { p.destroy(); });
			if (box.parentNode) { box.parentNode.removeChild(box); }
		});

		function make(options) {
			var p = Pagination.init(box, options);
			instances.push(p);
			return p;
		}

		function q(sel) { return box.querySelector(sel); }
		function qa(sel) { return Array.prototype.slice.call(box.querySelectorAll(sel)); }
		// the page numbers as drawn, '…' for a gap
		function drawn() {
			return qa('.tabla-pagination__item--page, .tabla-pagination__ellipsis').map(function(li) {
				return li.classList.contains('tabla-pagination__ellipsis') ? '…' : li.textContent;
			});
		}
		function click(sel) { q(sel).click(); }

		describe('which controls', function() {
			it('draws numbered pages in a labelled <nav> by default', function() {
				make({ pageSize: 10, total: 50 });
				var root = q('.tabla-pagination');
				expect(root.tagName).toBe('NAV');
				expect(root.classList.contains('tabla-pagination--pages')).toBe(true);
				expect(root.getAttribute('aria-label')).toBe('Pagination');
				expect(q('.tabla-pagination__prev').getAttribute('aria-label')).toBe('Previous page');
				expect(q('.tabla-pagination__next').getAttribute('aria-label')).toBe('Next page');
			});

			it('draws nothing headless', function() {
				var p = Pagination.init(null, { pageSize: 10 });
				instances.push(p);
				expect(document.querySelector('.tabla-pagination')).toBeNull();
			});

			it('controls: "none" draws nothing into the container', function() {
				make({ controls: 'none', pageSize: 10, total: 50 });
				expect(q('.tabla-pagination')).toBeNull();
			});

			it('cursor mode defaults to "simple"; asking for "pages" warns and gets "simple"', function() {
				make({ mode: 'cursor' });
				expect(q('.tabla-pagination--simple')).toBeTruthy();
				box.innerHTML = '';
				var mark = TablaLog.getErrors().length;
				make({ mode: 'cursor', controls: 'pages' });
				expect(warnedSince(mark)).toBe(true);
				expect(q('.tabla-pagination--simple')).toBeTruthy();
			});

			it('infinite scroll defaults to a Load more button, before the sentinel', function() {
				make({ infinite: true, load: function() { return new Promise(function() {}); } });
				var root = q('.tabla-pagination');
				expect(root.tagName).toBe('DIV');
				expect(root.classList.contains('tabla-pagination--loadmore')).toBe(true);
				expect(q('.tabla-pagination__more').textContent).toBe('Load more');
				expect(root.nextElementSibling.classList.contains('tabla-pagination__sentinel')).toBe(true);
			});

			it('warns on unknown controls and uses the default', function() {
				var mark = TablaLog.getErrors().length;
				make({ controls: 'fancy', pageSize: 10, total: 50 });
				expect(warnedSince(mark)).toBe(true);
				expect(q('.tabla-pagination--pages')).toBeTruthy();
			});

			it('density and className go on the root', function() {
				make({ pageSize: 10, total: 50, density: 'compact', className: 'my-pager extra' });
				var root = q('.tabla-pagination');
				expect(root.classList.contains('tabla-pagination--compact')).toBe(true);
				expect(root.classList.contains('my-pager')).toBe(true);
				expect(root.classList.contains('extra')).toBe(true);
			});
		});

		describe('page numbers', function() {
			it('draws a window that keeps its width: start, middle, end', function() {
				var p = make({ pageSize: 10, total: 200 });
				expect(drawn()).toEqual(['1', '2', '3', '4', '5', '…', '20']);
				return p.goTo(10).then(function() {
					expect(drawn()).toEqual(['1', '…', '9', '10', '11', '…', '20']);
					return p.goTo(18);
				}).then(function() {
					expect(drawn()).toEqual(['1', '…', '16', '17', '18', '19', '20']);
				});
			});

			it('draws every page when they fit, and never an ellipsis for a single page', function() {
				var p = make({ pageSize: 10, total: 70 });
				expect(drawn()).toEqual(['1', '2', '3', '4', '5', '6', '7']);
				p.destroy();
				p = make({ pageSize: 10, total: 80, page: 4 });
				// 1 2 3 4 5 … 8, not 1 … 3 4 5 … 8 (which would hide only page 2)
				expect(drawn()).toEqual(['1', '2', '3', '4', '5', '…', '8']);
			});

			it('maxButtons widens the window, and is never below 5', function() {
				var p = make({ pageSize: 10, total: 200, page: 10, maxButtons: 9 });
				expect(drawn()).toEqual(['1', '…', '8', '9', '10', '11', '12', '…', '20']);
				p.destroy();
				make({ pageSize: 10, total: 200, page: 10, maxButtons: 2 });
				expect(drawn()).toEqual(['1', '…', '10', '…', '20']);
			});

			it('marks the current page, which cannot be pressed', function() {
				make({ pageSize: 10, total: 50, page: 2 });
				var current = q('[aria-current="page"]');
				expect(current.textContent).toBe('2');
				expect(current.classList.contains('is-current')).toBe(true);
				expect(current.getAttribute('aria-disabled')).toBe('true');
				expect(current.getAttribute('aria-label')).toBe('Page 2');
			});

			it('a page button, prev and next all navigate', function() {
				var p = make({ pageSize: 10, total: 50 });
				q('[data-page="3"]').click();
				expect(p.getState().page).toBe(3);
				click('.tabla-pagination__next');
				expect(p.getState().page).toBe(4);
				click('.tabla-pagination__prev');
				expect(p.getState().page).toBe(3);
			});

			it('first and last buttons with showFirstLast', function() {
				var p = make({ pageSize: 10, total: 50, page: 3, showFirstLast: true });
				expect(q('.tabla-pagination__first').getAttribute('aria-label')).toBe('First page');
				click('.tabla-pagination__last');
				expect(p.getState().page).toBe(5);
				expect(q('.tabla-pagination__last').getAttribute('aria-disabled')).toBe('true');
				click('.tabla-pagination__first');
				expect(p.getState().page).toBe(1);
			});

			it('prev is aria-disabled on page 1 and pressing it does nothing', function() {
				var p = make({ pageSize: 10, total: 50 });
				var prev = q('.tabla-pagination__prev');
				expect(prev.getAttribute('aria-disabled')).toBe('true');
				expect(prev.disabled).toBe(false);
				prev.click();
				expect(p.getState().page).toBe(1);
			});

			it('Next keeps focus when it takes you to the last page', function() {
				make({ pageSize: 10, total: 20 });
				var next = q('.tabla-pagination__next');
				next.focus();
				next.click();
				expect(next.getAttribute('aria-disabled')).toBe('true');
				expect(document.activeElement).toBe(next);
			});

			it('a page button keeps focus across the rebuild', function() {
				make({ pageSize: 10, total: 50 });
				var three = q('[data-page="3"]');
				three.focus();
				three.click();
				expect(document.activeElement.getAttribute('data-page')).toBe('3');
				expect(document.activeElement.getAttribute('aria-current')).toBe('page');
			});

			it('focus on a page number that is no longer drawn moves to the current page', function() {
				var p = make({ pageSize: 10, total: 200 });
				q('[data-page="2"]').focus();
				return p.goTo(10).then(function() {
					expect(document.activeElement.getAttribute('data-page')).toBe('10');
				});
			});

			it('an unknown total shows only the current page', function() {
				var p = make({ pageSize: 10 });
				expect(drawn()).toEqual(['1']);
				return p.next().then(function() {
					expect(drawn()).toEqual(['2']);
					expect(q('.tabla-pagination__next').getAttribute('aria-disabled')).toBeNull();
				});
			});

			it('hides prev/next/numbers when everything fits on one page, but not the info', function() {
				make({ pageSize: 10, total: 5 });
				expect(q('.tabla-pagination__list').hidden).toBe(true);
				expect(q('.tabla-pagination').classList.contains('tabla-pagination--single')).toBe(true);
				expect(q('.tabla-pagination__info').textContent).toBe('Showing 1–5 of 5');
			});

			it('hideSinglePage: false keeps them', function() {
				make({ pageSize: 10, total: 5, hideSinglePage: false });
				expect(q('.tabla-pagination__list').hidden).toBe(false);
			});
		});

		// Widths are measured, not assumed: a layout's natural width is taken in a very wide
		// container first, then the container is set just above or below it - so these hold
		// at any viewport (desktop density, or the 44 px phone targets)
		describe('fitting the container', function() {
			function natural(options) {
				box.style.width = '3000px';
				var p = make(options);
				var w = Math.ceil(q('.tabla-pagination__list').getBoundingClientRect().width);
				p.destroy();
				return w;
			}
			function listFits() {
				var list = q('.tabla-pagination__list');
				return list.scrollWidth <= q('.tabla-pagination').clientWidth;
			}

			it('draws the configured window when there is room', function() {
				var w = natural({ pageSize: 10, total: 200, page: 10 });
				box.style.width = w + 'px';
				make({ pageSize: 10, total: 200, page: 10 });
				expect(drawn()).toEqual(['1', '…', '9', '10', '11', '…', '20']);
			});

			it('narrows the window when the configured one does not fit', function() {
				var w = natural({ pageSize: 10, total: 200, page: 10 });
				box.style.width = (w - 1) + 'px';
				make({ pageSize: 10, total: 200, page: 10 });
				expect(drawn().length).toBeLessThan(7);
				expect(drawn()).toContain('10');
				expect(listFits()).toBe(true);
			});

			it('shows every page when they all fit', function() {
				var w = natural({ pageSize: 10, total: 50, page: 2 });
				box.style.width = w + 'px';
				make({ pageSize: 10, total: 50, page: 2 });
				expect(drawn()).toEqual(['1', '2', '3', '4', '5']);
			});

			it('shows only the current page when not even the smallest window fits', function() {
				var smallest = natural({ pageSize: 10, total: 200, page: 10, maxButtons: 5 });
				box.style.width = (smallest - 1) + 'px';
				make({ pageSize: 10, total: 200, page: 10 });
				expect(drawn()).toEqual(['10']);
				expect(q('.tabla-pagination__prev')).toBeTruthy();
				expect(q('.tabla-pagination__next')).toBeTruthy();
			});

			it('drops first/last before narrowing the window', function() {
				var plain = natural({ pageSize: 10, total: 200, page: 10 });
				var withEnds = natural({ pageSize: 10, total: 200, page: 10, showFirstLast: true });
				expect(withEnds).toBeGreaterThan(plain);
				box.style.width = plain + 'px';
				make({ pageSize: 10, total: 200, page: 10, showFirstLast: true });
				expect(q('.tabla-pagination__first').parentNode.hidden).toBe(true);
				expect(q('.tabla-pagination__last').parentNode.hidden).toBe(true);
				expect(drawn()).toEqual(['1', '…', '9', '10', '11', '…', '20']);
			});

			it('re-fits when the container is resized', function() {
				var smallest = natural({ pageSize: 10, total: 200, page: 10, maxButtons: 5 });
				box.style.width = (smallest - 1) + 'px';
				make({ pageSize: 10, total: 200, page: 10 });
				expect(drawn()).toEqual(['10']);
				box.style.width = '3000px';
				return new Promise(function(resolve) {
					var until = Date.now() + 2000;
					(function poll() {
						if (drawn().length > 1 || Date.now() > until) { resolve(); return; }
						setTimeout(poll, 15);
					})();
				}).then(function() {
					expect(drawn()).toEqual(['1', '…', '9', '10', '11', '…', '20']);
				});
			});

			it('fills a flex container rather than shrinking to its content (a CardGrid pager)', function() {
				box.style.display = 'flex';
				box.style.justifyContent = 'center';
				box.style.width = '800px';
				// built with nothing to page, as a host does before its items arrive
				var p = make({ pageSize: 10, total: 0 });
				p.setTotal(200);
				expect(Math.round(q('.tabla-pagination').getBoundingClientRect().width)).toBe(800);
				expect(drawn()).toEqual(['1', '2', '3', '4', '5', '…', '20']);
			});

			it('never draws wider than its container, and stays one row', function() {
				var full = natural({ pageSize: 10, total: 200, page: 10, showFirstLast: true });
				box.style.width = '3000px';
				var p = make({ pageSize: 10, total: 200, page: 10 });
				var rowHeight = q('.tabla-pagination__list').getBoundingClientRect().height;
				p.destroy();
				[0.5, 0.65, 0.8, 0.95, 1.1].forEach(function(f) {
					var width = Math.round(full * f);
					box.innerHTML = '';
					box.style.width = width + 'px';
					p = make({ pageSize: 10, total: 200, page: 10, showFirstLast: true });
					expect(listFits()).toBe(true);
					expect(q('.tabla-pagination__list').getBoundingClientRect().height).toBeLessThan(rowHeight + 1);
					p.destroy();
				});
			});
		});

		describe('busy and disabled', function() {
			it('is aria-busy with every button aria-disabled while a page loads', function() {
				var d = deferred();
				var p = make({ pageSize: 10, total: 50, load: function() { return d.promise; } });
				var pending = p.next();
				var root = q('.tabla-pagination');
				expect(root.getAttribute('aria-busy')).toBe('true');
				expect(root.classList.contains('is-loading')).toBe(true);
				expect(q('.tabla-pagination__next').getAttribute('aria-disabled')).toBe('true');
				expect(q('[data-page="3"]').getAttribute('aria-disabled')).toBe('true');
				d.resolve({ items: new Array(10) });
				return pending.then(function() {
					expect(root.getAttribute('aria-busy')).toBeNull();
					expect(q('.tabla-pagination__next').getAttribute('aria-disabled')).toBeNull();
				});
			});

			it('disabled: every control unusable; enable() restores them', function() {
				var p = make({ pageSize: 10, total: 50, pageSizes: [10, 20], disabled: true });
				expect(q('.tabla-pagination__next').getAttribute('aria-disabled')).toBe('true');
				expect(q('.tabla-pagination__size-select').disabled).toBe(true);
				p.enable();
				expect(q('.tabla-pagination__next').getAttribute('aria-disabled')).toBeNull();
				expect(q('.tabla-pagination__size-select').disabled).toBe(false);
			});
		});

		describe('simple', function() {
			it('shows "Page X of Y" between prev and next', function() {
				var p = make({ controls: 'simple', pageSize: 10, total: 60 });
				expect(q('.tabla-pagination__current').textContent).toBe('Page 1 of 6');
				expect(qa('.tabla-pagination__page').length).toBe(0);
				return p.next().then(function() {
					expect(q('.tabla-pagination__current').textContent).toBe('Page 2 of 6');
				});
			});

			it('shows "Page X" in cursor mode, counting the pages walked', function() {
				var p = make({ mode: 'cursor', load: function(req) {
					return Promise.resolve({ items: [1], nextCursor: (req.cursor || 0) + 1 });
				} });
				return p.next().then(function() { return p.next(); }).then(function() { return p.next(); }).then(function() {
					expect(q('.tabla-pagination__current').textContent).toBe('Page 3');
					return p.prev();
				}).then(function() {
					expect(q('.tabla-pagination__current').textContent).toBe('Page 2');
				});
			});
		});

		describe('info line', function() {
			it('shows the range and total', function() {
				make({ pageSize: 10, total: 95, page: 2 });
				expect(q('.tabla-pagination__info').textContent).toBe('Showing 11–20 of 95');
			});

			it('with an unknown total, shows what the loaded page holds', function() {
				var p = make({ pageSize: 10, load: function() { return Promise.resolve({ items: new Array(7) }); } });
				expect(q('.tabla-pagination__info').hidden).toBe(true);
				return p.reload().then(function() {
					expect(q('.tabla-pagination__info').textContent).toBe('Showing 1–7');
				});
			});

			it('is hidden for no items, or with showInfo: false', function() {
				make({ pageSize: 10, total: 0 });
				expect(q('.tabla-pagination__info').hidden).toBe(true);
				box.innerHTML = '';
				make({ pageSize: 10, total: 50, showInfo: false });
				expect(q('.tabla-pagination__info').hidden).toBe(true);
			});
		});

		describe('page size', function() {
			it('draws a labelled picker, in order, with "All" and the current size', function() {
				make({ pageSize: 15, total: 500, pageSizes: [50, -1, 10, 25] });
				var select = q('.tabla-pagination__size-select');
				var options = Array.prototype.map.call(select.options, function(o) { return o.textContent; });
				expect(options).toEqual(['10', '15', '25', '50', 'All']);
				expect(select.value).toBe('15');
				expect(TablaTest.A11y.getAccessibleName(select)).toContain('Items per page');
			});

			it('changing it sets the page size, keeping the first item in view', function() {
				var p = make({ pageSize: 10, total: 100, page: 3, pageSizes: [10, 20] });
				var select = q('.tabla-pagination__size-select');
				select.value = '20';
				select.dispatchEvent(new Event('change'));
				expect(p.getState().pageSize).toBe(20);
				expect(p.getState().page).toBe(2);
				expect(q('.tabla-pagination__info').textContent).toBe('Showing 21–40 of 100');
			});

			it('keeps focus while the new size loads, and refuses a change until it has', function() {
				var d = deferred();
				var p = make({ pageSize: 10, total: 100, pageSizes: [10, 20, 50], load: function() { return d.promise; } });
				var select = q('.tabla-pagination__size-select');
				var firstOption = select.options[0];
				select.focus();
				select.value = '20';
				select.dispatchEvent(new Event('change'));
				expect(p.getState().loading).toBe(true);
				expect(document.activeElement).toBe(select);
				expect(select.getAttribute('aria-disabled')).toBe('true');
				// the options are not rebuilt under someone using the picker
				expect(select.options[0]).toBe(firstOption);
				select.value = '50';
				select.dispatchEvent(new Event('change'));
				expect(p.getState().pageSize).toBe(20);
				expect(select.value).toBe('20');
				d.resolve({ items: new Array(20) });
				return Promise.resolve().then(function() { return Promise.resolve(); }).then(function() {
					expect(select.getAttribute('aria-disabled')).toBeNull();
					expect(document.activeElement).toBe(select);
				});
			});

			it('offers no "All" in cursor mode', function() {
				make({ mode: 'cursor', pageSize: 10, pageSizes: [10, -1] });
				var options = Array.prototype.map.call(q('.tabla-pagination__size-select').options, function(o) { return o.value; });
				expect(options).toEqual(['10']);
			});
		});

		describe('Load more / Try again', function() {
			it('loads more, showing Loading… and busy while it does', function() {
				var d = deferred();
				var calls = [];
				var p = make({ controls: 'loadmore', pageSize: 10, total: 30, load: function(req) { calls.push(req); return d.promise; } });
				var more = q('.tabla-pagination__more');
				more.click();
				expect(calls.length).toBe(1);
				expect(calls[0].append).toBe(true);
				expect(more.textContent).toBe('Loading...');
				expect(more.classList.contains('is-loading')).toBe(true);
				expect(more.getAttribute('aria-disabled')).toBe('true');
				more.click();
				expect(calls.length).toBe(1);   // pressing it again while busy does nothing
				d.resolve({ items: new Array(10) });
				return p.isLoading() ? new Promise(function(r) { setTimeout(r, 0); }) : null;
			});

			it('says Try again after a failure, with the error line; pressing it retries', function() {
				var fail = true;
				var p = make({ controls: 'loadmore', pageSize: 10, total: 30, load: function() {
					return fail ? Promise.reject(new Error('offline')) : Promise.resolve({ items: new Array(10) });
				} });
				return p.loadMore().then(function() {
					var more = q('.tabla-pagination__more');
					expect(more.textContent).toBe('Try again');
					expect(more.classList.contains('is-retry')).toBe(true);
					expect(q('.tabla-pagination__status').hidden).toBe(false);
					expect(q('.tabla-pagination__status-text').textContent).toBe('Could not load more items.');
					fail = false;
					more.click();
					return new Promise(function(r) { setTimeout(r, 10); });
				}).then(function() {
					expect(p.getState().loaded).toBe(10);
					expect(q('.tabla-pagination__more').textContent).toBe('Load more');
					expect(q('.tabla-pagination__status').hidden).toBe(true);
				});
			});

			it('at the end: the button goes, "All items loaded" shows and takes its focus', function() {
				var p = make({ controls: 'loadmore', pageSize: 10, load: function() {
					return Promise.resolve({ items: new Array(4), hasMore: false });
				} });
				var more = q('.tabla-pagination__more');
				more.focus();
				return p.loadMore().then(function() {
					var end = q('.tabla-pagination__end');
					expect(more.hidden).toBe(true);
					expect(end.hidden).toBe(false);
					expect(end.textContent).toBe('All items loaded');
					expect(document.activeElement).toBe(end);
				});
			});

			it('shows how many are loaded out of the total', function() {
				var p = make({ controls: 'loadmore', pageSize: 10, total: 50, load: function() {
					return Promise.resolve({ items: new Array(10) });
				} });
				return p.loadMore().then(function() { return p.loadMore(); }).then(function() {
					expect(q('.tabla-pagination__info').textContent).toBe('Showing 1–20 of 50');
				});
			});

			it('an infinite scroll paused by an error offers Try again, which resumes it', function() {
				var fail = true;
				var p = make({ infinite: true, pageSize: 10, load: function() {
					return fail ? Promise.reject(new Error('offline')) : Promise.resolve({ items: new Array(10), hasMore: true });
				} });
				return p.loadMore().then(function() {
					expect(p.getState().infinite.reason).toBe('error');
					expect(q('.tabla-pagination__more').textContent).toBe('Try again');
					fail = false;
					return p.loadMore();
				}).then(function(state) {
					expect(state.infinite.paused).toBe(false);
					expect(q('.tabla-pagination__more').textContent).toBe('Load more');
				});
			});
		});

		describe('a page that fails to load', function() {
			it('shows the error line with Try again, which reloads that page', function() {
				var fail = true;
				var calls = 0;
				var p = make({ pageSize: 10, total: 50, load: function() {
					calls++;
					return fail ? Promise.reject(new Error('boom')) : Promise.resolve({ items: new Array(10) });
				} });
				return p.goTo(3).then(function() {
					expect(q('.tabla-pagination__status').hidden).toBe(false);
					expect(q('.tabla-pagination__status-text').textContent).toBe('Could not load this page.');
					expect(q('.tabla-pagination__retry').textContent).toBe('Try again');
					fail = false;
					click('.tabla-pagination__retry');
					return new Promise(function(r) { setTimeout(r, 10); });
				}).then(function() {
					expect(calls).toBe(2);
					expect(p.getState().page).toBe(3);
					expect(p.getState().error).toBeNull();
					expect(q('.tabla-pagination__status').hidden).toBe(true);
				});
			});
		});

		describe('labels', function() {
			it('replace the default text: strings with placeholders, or functions', function() {
				var p = make({ controls: 'simple', pageSize: 10, total: 30, labels: {
					previous: 'Back',
					pageOf: '{page} / {total}',
					showing: function(params) { return params.start + '..' + params.end; }
				} });
				expect(q('.tabla-pagination__prev').getAttribute('aria-label')).toBe('Back');
				expect(q('.tabla-pagination__current').textContent).toBe('1 / 3');
				expect(q('.tabla-pagination__info').textContent).toBe('1..10');
				return p.next().then(function() {
					expect(q('.tabla-pagination__current').textContent).toBe('2 / 3');
				});
			});
		});

		describe('French', function() {
			afterEach(function() {
				Tabla.locale(null);
			});

			it('every drawn text follows a language change', function() {
				make({ pageSize: 10, total: 50, pageSizes: [10, -1], showFirstLast: true });
				Tabla.locale('fr');
				expect(q('.tabla-pagination').getAttribute('aria-label')).toBe('Pagination');
				expect(q('.tabla-pagination__prev').getAttribute('aria-label')).toBe('Page précédente');
				expect(q('.tabla-pagination__first').getAttribute('aria-label')).toBe('Première page');
				expect(q('.tabla-pagination__info').textContent).toBe('Affichage de 1 à 10 sur 50');
				expect(q('.tabla-pagination__size-text').textContent).toBe('Éléments par page');
				expect(q('.tabla-pagination__size-select').options[1].textContent).toBe('Tous');
			});

			it('Load more, Try again and the end, in French', function() {
				var fail = true;
				var p = make({ controls: 'loadmore', pageSize: 10, load: function() {
					return fail ? Promise.reject(new Error('x')) : Promise.resolve({ items: [1], hasMore: false });
				} });
				Tabla.locale('fr');
				expect(q('.tabla-pagination__more').textContent).toBe('Charger plus');
				return p.loadMore().then(function() {
					expect(q('.tabla-pagination__more').textContent).toBe('Réessayer');
					expect(q('.tabla-pagination__status-text').textContent).toBe('Impossible de charger plus d’éléments.');
					fail = false;
					return p.loadMore();
				}).then(function() {
					expect(q('.tabla-pagination__end').textContent).toBe('Tous les éléments sont chargés');
				});
			});
		});

		describe('announcements', function() {
			it('announces the page reached', function() {
				var spy = TablaTest.spyOn(Tabla.Announce, 'polite');
				var p = make({ pageSize: 10, total: 50 });
				return p.next().then(function() {
					expect(spy).toHaveBeenCalledWith('Page 2 of 5');
				});
			});

			it('announces a page that loaded, once, after it loaded', function() {
				var spy = TablaTest.spyOn(Tabla.Announce, 'polite');
				var d = deferred();
				var p = make({ pageSize: 10, total: 50, load: function() { return d.promise; } });
				var pending = p.next();
				expect(spy._calls.length).toBe(0);
				d.resolve({ items: new Array(10) });
				return pending.then(function() {
					expect(spy._calls).toEqual([['Page 2 of 5']]);
				});
			});

			it('says nothing for a reload', function() {
				var spy = TablaTest.spyOn(Tabla.Announce, 'polite');
				var p = make({ pageSize: 10, total: 50, load: function() { return Promise.resolve([]); } });
				return p.reload().then(function() {
					expect(spy._calls.length).toBe(0);
				});
			});

			it('announces more items loaded (not the first batch), and the end', function() {
				var spy = TablaTest.spyOn(Tabla.Announce, 'polite');
				var n = 0;
				var p = make({ controls: 'loadmore', pageSize: 10, load: function() {
					n++;
					return Promise.resolve({ items: new Array(n < 3 ? 10 : 4), hasMore: n < 3 });
				} });
				return p.loadMore().then(function() {
					expect(spy._calls.length).toBe(0);
					return p.loadMore();
				}).then(function() {
					expect(spy._calls[0]).toEqual(['10 more items loaded']);
					return p.loadMore();
				}).then(function() {
					expect(spy._calls[1]).toEqual(['4 more items loaded. All items loaded']);
				});
			});

			it('announces a failure assertively', function() {
				var spy = TablaTest.spyOn(Tabla.Announce, 'assertive');
				var p = make({ pageSize: 10, total: 50, load: function() { return Promise.reject(new Error('x')); } });
				return p.next().then(function() {
					expect(spy).toHaveBeenCalledWith('Could not load this page.');
				});
			});

			it('is off headless unless asked for, and announce: false silences controls', function() {
				var spy = TablaTest.spyOn(Tabla.Announce, 'polite');
				var headless = Pagination.init(null, { pageSize: 10, total: 50 });
				instances.push(headless);
				var quiet = make({ pageSize: 10, total: 50, announce: false });
				return headless.next().then(function() { return quiet.next(); }).then(function() {
					expect(spy._calls.length).toBe(0);
					var loud = Pagination.init(null, { pageSize: 10, total: 50, announce: true });
					instances.push(loud);
					return loud.next();
				}).then(function() {
					expect(spy._calls.length).toBe(1);
				});
			});
		});

		describe('show, hide, destroy', function() {
			it('hide()/show() the controls', function() {
				var p = make({ pageSize: 10, total: 50 });
				var root = q('.tabla-pagination');
				p.hide();
				expect(root.style.display).toBe('none');
				expect(root.getAttribute('aria-hidden')).toBe('true');
				p.show();
				expect(root.style.display).toBe('');
				expect(root.getAttribute('aria-hidden')).toBe('false');
			});

			it('destroy() removes the controls, leaves the container, and stops following the language', function() {
				var p = make({ pageSize: 10, total: 50 });
				p.destroy();
				expect(q('.tabla-pagination')).toBeNull();
				expect(box.parentNode).toBe(document.body);
				Tabla.locale('fr');
				Tabla.locale(null);
				expect(box.children.length).toBe(0);
			});
		});
	});
})();
