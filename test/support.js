/**
 * What the test files share: a record of every warning and error Tabla reports,
 * and a fetch that answers /api/ requests from a table the tests fill.
 */
(function(window) {
	'use strict';

	// =========================================================================
	// TablaLog: what was warned or reported, in order
	// =========================================================================

	var records = [];

	function sourceOf(message) {
		return /^\[Tabla\.Pagination/.test(message) ? 'tabla:pagination' : 'tabla:table';
	}

	function keep(record) {
		records.push({
			level: record.level,
			source: sourceOf(record.message),
			message: record.message,
			args: record.args
		});
	}

	window.Tabla.on('tabla:warning', keep);
	window.Tabla.on('tabla:error', keep);

	window.TablaLog = {
		getErrors: function() {
			return records;
		},
		reset: function() {
			records = [];
		}
	};

	// =========================================================================
	// TABLA_TEST_MOCKS: /api/ requests answered here, everything else passed on
	// =========================================================================

	var originalFetch = window.fetch;

	function defaults() {
		return {
			'/api/user': { data: { id: 1, name: 'Test User' }, success: true }
		};
	}

	var mockResponses = defaults();

	window.fetch = function(url) {
		var urlStr = typeof url === 'string' ? url : (url && url.url ? url.url : String(url));

		if (urlStr.indexOf('/api/') === -1) {
			return originalFetch.apply(this, arguments);
		}

		var mockKey = Object.keys(mockResponses).filter(function(key) {
			return urlStr.indexOf(key) !== -1;
		}).sort(function(a, b) { return b.length - a.length; })[0];

		var body = mockKey ? mockResponses[mockKey] : { data: [], success: true };

		return Promise.resolve(new Response(JSON.stringify(body), {
			status: 200,
			headers: { 'Content-Type': 'application/json' }
		}));
	};

	window.TABLA_TEST_MOCKS = {
		addResponse: function(url, response) {
			mockResponses[url] = response;
		},
		clearResponses: function() {
			mockResponses = defaults();
		},
		getOriginalFetch: function() {
			return originalFetch;
		}
	};

})(window);
