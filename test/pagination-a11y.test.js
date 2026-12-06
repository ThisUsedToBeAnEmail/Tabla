/**
 * Accessibility Tests: Tabla.Pagination
 *
 * WCAG 2.1 AA for the drawn controls: a labelled navigation landmark, a name for every
 * control, one current page, nothing dropped from the tab order at the ends or while
 * loading, decorative glyphs hidden, a labelled page-size picker, and - for infinite
 * scroll - a way to load more from the keyboard alone (2.1.1).
 */
TablaTest.describe('Tabla.Pagination accessibility', function() {
	var expect = TablaTest.expect;
	var A11y = TablaTest.A11y;
	var Pagination = window.Tabla && window.Tabla.Pagination;

	if (!Pagination) {
		TablaTest.it('Pagination not available', function() { expect(true).toBe(true); });
		return;
	}

	var fixture;
	var instance;

	TablaTest.beforeEach(function() {
		// roomy and fixed, so the drawn page numbers don't depend on the viewport
		fixture = TablaTest.fixture('<div id="pagination-a11y" style="width: 1000px"></div>');
	});

	TablaTest.afterEach(function() {
		if (instance) { instance.destroy(); instance = null; }
		fixture.cleanup();
	});

	function host() { return document.getElementById('pagination-a11y'); }
	function all(sel) { return Array.prototype.slice.call(host().querySelectorAll(sel)); }

	TablaTest.describe('numbered pages', function() {
		TablaTest.beforeEach(function() {
			instance = Pagination.init(host(), { pageSize: 10, total: 200, page: 10, showFirstLast: true, pageSizes: [10, 20, -1] });
		});

		TablaTest.it('is a navigation landmark with a name', function() {
			var nav = host().querySelector('nav.tabla-pagination');
			expect(nav).toBeTruthy();
			expect(nav).toHaveAccessibleName('Pagination');
		});

		TablaTest.it('passes the shared audit (roles, form labels, tab order)', function() {
			var audit = A11y.audit(host());
			expect(audit.aria.length).toBe(0);
			expect(audit.labels.length).toBe(0);
			expect(audit.focusOrder.length).toBe(0);
		});

		TablaTest.it('gives every button a name that says where it goes', function() {
			all('button').forEach(function(btn) {
				expect(btn).toHaveAccessibleName();
			});
			expect(host().querySelector('[data-page="9"]')).toHaveAccessibleName('Page 9');
			expect(host().querySelector('.tabla-pagination__last')).toHaveAccessibleName('Last page');
		});

		TablaTest.it('marks exactly one page current', function() {
			var current = all('[aria-current]');
			expect(current.length).toBe(1);
			expect(current[0].getAttribute('aria-current')).toBe('page');
			expect(current[0].textContent).toBe('10');
		});

		TablaTest.it('hides the arrows and ellipses from assistive technology', function() {
			all('.tabla-pagination__btn > span').forEach(function(span) {
				expect(span.getAttribute('aria-hidden')).toBe('true');
			});
			var gaps = all('.tabla-pagination__ellipsis');
			expect(gaps.length).toBe(2);
			gaps.forEach(function(gap) { expect(gap.getAttribute('aria-hidden')).toBe('true'); });
		});

		TablaTest.it('uses native buttons, all keyboard accessible, none with a positive tabindex', function() {
			all('[data-action]').forEach(function(el) {
				expect(el.tagName).toBe('BUTTON');
				expect(el.getAttribute('type')).toBe('button');
				expect(el).toBeKeyboardAccessible();
			});
		});

		TablaTest.it('labels the page-size picker', function() {
			expect(host().querySelector('select')).toHaveAccessibleName();
		});
	});

	TablaTest.describe('at the ends and while loading', function() {
		TablaTest.it('keeps an unusable button in the tab order, marked aria-disabled', function() {
			instance = Pagination.init(host(), { pageSize: 10, total: 50 });
			var prev = host().querySelector('.tabla-pagination__prev');
			expect(prev.getAttribute('aria-disabled')).toBe('true');
			expect(A11y.isInTabOrder(prev)).toBe(true);
		});

		TablaTest.it('stays in the tab order, and says it is busy, while a page loads', function() {
			instance = Pagination.init(host(), { pageSize: 10, total: 50, load: function() { return new Promise(function() {}); } });
			instance.next();
			expect(host().querySelector('.tabla-pagination').getAttribute('aria-busy')).toBe('true');
			all('.tabla-pagination__btn').forEach(function(btn) {
				expect(btn.getAttribute('aria-disabled')).toBe('true');
				expect(A11y.isInTabOrder(btn)).toBe(true);
			});
		});
	});

	TablaTest.describe('load more and infinite scroll', function() {
		TablaTest.it('infinite scroll always has a named, focusable Load more button (WCAG 2.1.1)', function() {
			instance = Pagination.init(host(), { infinite: true, pageSize: 10, load: function() { return new Promise(function() {}); } });
			var more = host().querySelector('.tabla-pagination__more');
			expect(more.tagName).toBe('BUTTON');
			expect(more).toHaveAccessibleName();
			expect(A11y.isInTabOrder(more)).toBe(true);
		});

		TablaTest.it('the sentinel is hidden from assistive technology and not focusable', function() {
			instance = Pagination.init(host(), { infinite: true, pageSize: 10, load: function() { return new Promise(function() {}); } });
			var sentinel = host().querySelector('.tabla-pagination__sentinel');
			expect(sentinel.getAttribute('aria-hidden')).toBe('true');
			expect(A11y.getFocusableElements(host()).indexOf(sentinel)).toBe(-1);
		});

		TablaTest.it('after a failure the button says Try again, and stays usable', function() {
			instance = Pagination.init(host(), { controls: 'loadmore', pageSize: 10, load: function() { return Promise.reject(new Error('x')); } });
			return instance.loadMore().then(function() {
				var more = host().querySelector('.tabla-pagination__more');
				expect(more).toHaveAccessibleName();
				expect(more.textContent).toBe('Try again');
				expect(more.getAttribute('aria-disabled')).toBeNull();
			});
		});
	});
});
